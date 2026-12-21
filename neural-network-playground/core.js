/*
 * Neural Network Playground From Scratch — core logic.
 *
 * A small multilayer perceptron (MLP) for 2D binary classification, written
 * from scratch: seeded RNG, weight initialisation, forward pass, hand-derived
 * backpropagation, mini-batch SGD with momentum, and seeded synthetic dataset
 * generators (moons / circles / XOR / spiral). No libraries, no network.
 *
 * UMD: exposes `window.NNCore` in the browser and `module.exports` in Node,
 * so the page and the Node test suite run the identical code.
 */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.NNCore = api;
  }
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  /* ------------------------------------------------------------------ RNG */

  // mulberry32: tiny, fast, seedable PRNG. Same seed -> same stream, which is
  // what makes every dataset, weight init, shuffle and metric reproducible.
  function mulberry32(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Standard-normal sample via Box–Muller, driven by the seeded RNG.
  function gaussian(rng) {
    var u = 0;
    var v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function shuffleInPlace(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  /* ------------------------------------------------------------ activations */

  // Each activation provides f(z) and f'(z), the derivative with respect to
  // the pre-activation z (what backprop needs). ReLU's derivative at z = 0 is
  // defined as 0 here (a subgradient choice; it almost never matters).
  var ACTIVATIONS = {
    tanh: {
      label: 'tanh',
      f: function (z) { return Math.tanh(z); },
      df: function (z) { var t = Math.tanh(z); return 1 - t * t; }
    },
    relu: {
      label: 'ReLU',
      f: function (z) { return z > 0 ? z : 0; },
      df: function (z) { return z > 0 ? 1 : 0; }
    },
    sigmoid: {
      label: 'sigmoid',
      f: function (z) { return 1 / (1 + Math.exp(-z)); },
      df: function (z) { var s = 1 / (1 + Math.exp(-z)); return s * (1 - s); }
    }
  };

  function sigmoid(z) {
    return 1 / (1 + Math.exp(-z));
  }

  /* --------------------------------------------------------------- datasets */
  /*
   * All datasets are SYNTHETIC and generated in code from a seed — there is
   * no real-world data anywhere in this project. Each point is
   * { x: [x1, x2], y: 0 | 1 } with coordinates roughly in [-1.2, 1.2].
   * `noise` is the standard deviation of Gaussian jitter added to each point.
   */

  function makePoint(x1, x2, y, rng, noise) {
    return {
      x: [x1 + gaussian(rng) * noise, x2 + gaussian(rng) * noise],
      y: y
    };
  }

  // Two interleaving semicircles (the classic "moons").
  function genMoons(n, noise, rng) {
    var points = [];
    var half = Math.floor(n / 2);
    var i, theta;
    for (i = 0; i < half; i++) {
      theta = Math.PI * rng();
      points.push(makePoint(Math.cos(theta) - 0.5, Math.sin(theta) - 0.25, 0, rng, noise));
    }
    for (i = half; i < n; i++) {
      theta = Math.PI * rng();
      points.push(makePoint(0.5 - Math.cos(theta), 0.75 - Math.sin(theta) - 0.25, 1, rng, noise));
    }
    return shuffleInPlace(points, rng);
  }

  // A disc of class 1 inside a ring of class 0 (not linearly separable).
  function genCircles(n, noise, rng) {
    var points = [];
    var half = Math.floor(n / 2);
    var i, theta, r;
    for (i = 0; i < half; i++) {
      theta = 2 * Math.PI * rng();
      r = 1.0;
      points.push(makePoint(r * Math.cos(theta), r * Math.sin(theta), 0, rng, noise));
    }
    for (i = half; i < n; i++) {
      theta = 2 * Math.PI * rng();
      r = 0.45 * Math.sqrt(rng()); // sqrt => uniform over the disc's area
      points.push(makePoint(r * Math.cos(theta), r * Math.sin(theta), 1, rng, noise));
    }
    return shuffleInPlace(points, rng);
  }

  // XOR: label is 1 exactly when the signs of x1 and x2 differ. Points are
  // kept a small margin away from the axes so the boundary is learnable
  // rather than pure label noise at x = 0 / y = 0.
  function genXor(n, noise, rng) {
    var points = [];
    var margin = 0.08;
    while (points.length < n) {
      var x1 = rng() * 2 - 1;
      var x2 = rng() * 2 - 1;
      if (Math.abs(x1) < margin || Math.abs(x2) < margin) continue;
      var y = (x1 > 0) !== (x2 > 0) ? 1 : 0;
      points.push(makePoint(x1, x2, y, rng, noise * 0.3));
    }
    return points;
  }

  // Two interleaved spiral arms — the hardest of the four for a small MLP.
  function genSpiral(n, noise, rng) {
    var points = [];
    var half = Math.floor(n / 2);
    var turns = 1.5;
    var i, t, theta, r;
    for (i = 0; i < half; i++) {
      t = rng();
      theta = t * turns * 2 * Math.PI;
      r = 0.08 + 0.92 * t;
      points.push(makePoint(r * Math.sin(theta), r * Math.cos(theta), 0, rng, noise));
    }
    for (i = half; i < n; i++) {
      t = rng();
      theta = Math.PI + t * turns * 2 * Math.PI;
      r = 0.08 + 0.92 * t;
      points.push(makePoint(r * Math.sin(theta), r * Math.cos(theta), 1, rng, noise));
    }
    return shuffleInPlace(points, rng);
  }

  var DATASET_GENERATORS = {
    moons: genMoons,
    circles: genCircles,
    xor: genXor,
    spiral: genSpiral
  };

  function generateDataset(name, options) {
    var opts = options || {};
    var gen = DATASET_GENERATORS[name];
    if (!gen) throw new Error('Unknown dataset: ' + name);
    var n = opts.n != null ? opts.n : 400;
    var noise = opts.noise != null ? opts.noise : 0.08;
    var rng = mulberry32(opts.seed != null ? opts.seed : 42);
    return gen(n, noise, rng);
  }

  // Stratified train/test split: shuffle within each class (seeded), then
  // take the same fraction from each, so both splits keep the class balance.
  function trainTestSplit(points, testRatio, seed) {
    var ratio = testRatio != null ? testRatio : 0.25;
    var rng = mulberry32(seed != null ? seed : 42);
    var byClass = { 0: [], 1: [] };
    points.forEach(function (p) { byClass[p.y].push(p); });
    var train = [];
    var test = [];
    [0, 1].forEach(function (label) {
      var shuffled = shuffleInPlace(byClass[label].slice(), rng);
      var nTest = Math.round(shuffled.length * ratio);
      test = test.concat(shuffled.slice(0, nTest));
      train = train.concat(shuffled.slice(nTest));
    });
    return {
      train: shuffleInPlace(train, rng),
      test: shuffleInPlace(test, rng)
    };
  }

  /* -------------------------------------------------------------------- MLP */
  /*
   * Architecture: 2 inputs -> hidden layer(s) -> 1 sigmoid output, read as
   * P(y = 1). Loss is either binary cross-entropy (BCE, the default) or mean
   * squared error (MSE), averaged over the batch:
   *
   *   BCE: L = -mean[ y·ln p + (1-y)·ln(1-p) ],   dL/dz_out = (p - y) / N
   *   MSE: L =  mean[ (p - y)^2 ],                dL/dz_out = 2(p - y)·p(1-p) / N
   *
   * (the clean BCE gradient is exactly why BCE + sigmoid is the standard
   * pairing). Hidden-layer deltas follow the chain rule by hand:
   *   delta_l = (W_{l+1}^T · delta_{l+1}) ⊙ f'(z_l)
   *   dL/dW_l = delta_l · a_{l-1}^T,   dL/db_l = delta_l
   *
   * Optimiser: mini-batch SGD with classical momentum,
   *   v <- momentum·v - lr·grad,   w <- w + v.
   *
   * Weight init is seeded: He-uniform for ReLU, Xavier/Glorot-uniform
   * otherwise; biases start at 0.
   */
  function MLP(config) {
    var cfg = config || {};
    var hidden = cfg.hiddenLayers && cfg.hiddenLayers.length
      ? cfg.hiddenLayers.slice()
      : [8];
    this.layerSizes = [2].concat(hidden, [1]);
    this.activationName = cfg.activation || 'tanh';
    if (!ACTIVATIONS[this.activationName]) {
      throw new Error('Unknown activation: ' + this.activationName);
    }
    this.activation = ACTIVATIONS[this.activationName];
    this.lossType = cfg.lossType || 'bce';
    if (this.lossType !== 'bce' && this.lossType !== 'mse') {
      throw new Error('Unknown lossType: ' + this.lossType);
    }
    this.learningRate = cfg.learningRate != null ? cfg.learningRate : 0.1;
    this.momentum = cfg.momentum != null ? cfg.momentum : 0.9;
    this.batchSize = cfg.batchSize != null ? cfg.batchSize : 32;
    this.epoch = 0;
    this.rng = mulberry32(cfg.seed != null ? cfg.seed : 42);

    this.weights = [];   // weights[l][i][j]: layer l, unit i, input j
    this.biases = [];    // biases[l][i]
    this.velW = [];      // momentum velocities, same shapes
    this.velB = [];
    for (var l = 0; l < this.layerSizes.length - 1; l++) {
      var fanIn = this.layerSizes[l];
      var fanOut = this.layerSizes[l + 1];
      var isOutput = l === this.layerSizes.length - 2;
      var limit;
      if (!isOutput && this.activationName === 'relu') {
        limit = Math.sqrt(6 / fanIn); // He-uniform
      } else {
        limit = Math.sqrt(6 / (fanIn + fanOut)); // Xavier/Glorot-uniform
      }
      var W = [];
      var vW = [];
      for (var i = 0; i < fanOut; i++) {
        var row = [];
        var vRow = [];
        for (var j = 0; j < fanIn; j++) {
          row.push((this.rng() * 2 - 1) * limit);
          vRow.push(0);
        }
        W.push(row);
        vW.push(vRow);
      }
      this.weights.push(W);
      this.velW.push(vW);
      this.biases.push(new Array(fanOut).fill(0));
      this.velB.push(new Array(fanOut).fill(0));
    }
  }

  // Forward pass. Returns every layer's pre-activations (zs) and activations
  // (acts, with acts[0] = input) because backprop needs both, plus p = P(y=1).
  MLP.prototype.forward = function (x) {
    var acts = [x.slice()];
    var zs = [];
    var a = x;
    for (var l = 0; l < this.weights.length; l++) {
      var isOutput = l === this.weights.length - 1;
      var z = [];
      var next = [];
      for (var i = 0; i < this.weights[l].length; i++) {
        var sum = this.biases[l][i];
        for (var j = 0; j < a.length; j++) sum += this.weights[l][i][j] * a[j];
        z.push(sum);
        next.push(isOutput ? sigmoid(sum) : this.activation.f(sum));
      }
      zs.push(z);
      acts.push(next);
      a = next;
    }
    return { zs: zs, acts: acts, p: a[0] };
  };

  MLP.prototype.predictProba = function (x) {
    return this.forward(x).p;
  };

  MLP.prototype.predict = function (x) {
    return this.predictProba(x) >= 0.5 ? 1 : 0;
  };

  MLP.prototype.lossOf = function (p, y) {
    if (this.lossType === 'mse') {
      var d = p - y;
      return d * d;
    }
    var eps = 1e-12;
    var pc = Math.min(1 - eps, Math.max(eps, p));
    return -(y * Math.log(pc) + (1 - y) * Math.log(1 - pc));
  };

  // Mean loss and accuracy over a dataset.
  MLP.prototype.evaluate = function (points) {
    if (!points.length) return { loss: 0, accuracy: 0, n: 0 };
    var totalLoss = 0;
    var correct = 0;
    for (var i = 0; i < points.length; i++) {
      var p = this.predictProba(points[i].x);
      totalLoss += this.lossOf(p, points[i].y);
      if ((p >= 0.5 ? 1 : 0) === points[i].y) correct++;
    }
    return {
      loss: totalLoss / points.length,
      accuracy: correct / points.length,
      n: points.length
    };
  };

  /*
   * Analytic gradients of the mean loss over `points`, by hand-derived
   * backpropagation. Returns { gradW, gradB } shaped exactly like the
   * parameters. This is the function the gradient-check test verifies
   * against central finite differences.
   */
  MLP.prototype.computeGradients = function (points) {
    var L = this.weights.length;
    var gradW = this.weights.map(function (W) {
      return W.map(function (row) { return row.map(function () { return 0; }); });
    });
    var gradB = this.biases.map(function (b) {
      return b.map(function () { return 0; });
    });
    var n = points.length;
    if (n === 0) return { gradW: gradW, gradB: gradB };

    for (var s = 0; s < n; s++) {
      var point = points[s];
      var fw = this.forward(point.x);
      var p = fw.p;

      // Output delta: dL/dz for the single sigmoid output unit.
      var delta;
      if (this.lossType === 'mse') {
        delta = [2 * (p - point.y) * p * (1 - p) / n];
      } else {
        delta = [(p - point.y) / n];
      }

      for (var l = L - 1; l >= 0; l--) {
        var prevAct = fw.acts[l];
        for (var i = 0; i < delta.length; i++) {
          gradB[l][i] += delta[i];
          for (var j = 0; j < prevAct.length; j++) {
            gradW[l][i][j] += delta[i] * prevAct[j];
          }
        }
        if (l > 0) {
          // Propagate to the previous (hidden) layer through W_l^T and f'.
          var prevDelta = [];
          for (var k = 0; k < prevAct.length; k++) {
            var sum = 0;
            for (var m = 0; m < delta.length; m++) {
              sum += this.weights[l][m][k] * delta[m];
            }
            prevDelta.push(sum * this.activation.df(fw.zs[l - 1][k]));
          }
          delta = prevDelta;
        }
      }
    }
    return { gradW: gradW, gradB: gradB };
  };

  // One SGD-with-momentum update from precomputed gradients.
  MLP.prototype.applyGradients = function (grads) {
    var lr = this.learningRate;
    var mu = this.momentum;
    for (var l = 0; l < this.weights.length; l++) {
      for (var i = 0; i < this.weights[l].length; i++) {
        this.velB[l][i] = mu * this.velB[l][i] - lr * grads.gradB[l][i];
        this.biases[l][i] += this.velB[l][i];
        for (var j = 0; j < this.weights[l][i].length; j++) {
          this.velW[l][i][j] = mu * this.velW[l][i][j] - lr * grads.gradW[l][i][j];
          this.weights[l][i][j] += this.velW[l][i][j];
        }
      }
    }
  };

  // One epoch = one shuffled pass over the training set in mini-batches.
  // The shuffle uses the network's own seeded RNG stream, so a whole training
  // run is deterministic given the seed and config.
  MLP.prototype.trainEpoch = function (trainPoints) {
    var order = trainPoints.slice();
    shuffleInPlace(order, this.rng);
    var batchSize = Math.max(1, Math.min(this.batchSize, order.length));
    for (var start = 0; start < order.length; start += batchSize) {
      var batch = order.slice(start, start + batchSize);
      this.applyGradients(this.computeGradients(batch));
    }
    this.epoch++;
  };

  MLP.prototype.train = function (trainPoints, epochs) {
    for (var e = 0; e < epochs; e++) this.trainEpoch(trainPoints);
    return this;
  };

  MLP.prototype.parameterCount = function () {
    var total = 0;
    for (var l = 0; l < this.weights.length; l++) {
      for (var i = 0; i < this.weights[l].length; i++) {
        total += this.weights[l][i].length + 1; // weights + bias
      }
    }
    return total;
  };

  /* --------------------------------------------------------- gradient check */

  /*
   * Verifies backprop the honest way: for every parameter, compare the
   * analytic gradient against a central finite difference
   *   (L(w + eps) - L(w - eps)) / (2·eps)
   * of the mean loss. Returns the worst relative error
   *   |analytic - numeric| / (|analytic| + |numeric| + 1e-8)
   * across all parameters, plus the parameter count. Parameters are restored
   * exactly after each perturbation.
   */
  function gradientCheck(net, points, epsilon) {
    var eps = epsilon != null ? epsilon : 1e-5;
    var analytic = net.computeGradients(points);
    var maxRelError = 0;
    var checked = 0;

    function check(get, set, analyticValue) {
      var original = get();
      set(original + eps);
      var lossPlus = net.evaluate(points).loss;
      set(original - eps);
      var lossMinus = net.evaluate(points).loss;
      set(original);
      var numeric = (lossPlus - lossMinus) / (2 * eps);
      var rel = Math.abs(analyticValue - numeric) /
        (Math.abs(analyticValue) + Math.abs(numeric) + 1e-8);
      if (rel > maxRelError) maxRelError = rel;
      checked++;
    }

    net.weights.forEach(function (W, l) {
      W.forEach(function (row, i) {
        row.forEach(function (_, j) {
          check(
            function () { return net.weights[l][i][j]; },
            function (v) { net.weights[l][i][j] = v; },
            analytic.gradW[l][i][j]
          );
        });
      });
    });
    net.biases.forEach(function (b, l) {
      b.forEach(function (_, i) {
        check(
          function () { return net.biases[l][i]; },
          function (v) { net.biases[l][i] = v; },
          analytic.gradB[l][i]
        );
      });
    });

    return { maxRelError: maxRelError, parametersChecked: checked, epsilon: eps };
  }

  /* ------------------------------------------------------------- evaluation */

  /*
   * Trains a FRESH seeded network on one dataset with the given config and
   * reports measured final train/test loss + accuracy. Used by the page's
   * evaluation panel, the README metrics, and the tests — same code path, so
   * the numbers cannot drift apart.
   */
  function evaluateDataset(name, datasetConfig, netConfig, epochs) {
    var points = generateDataset(name, datasetConfig);
    var split = trainTestSplit(
      points,
      datasetConfig.testRatio,
      datasetConfig.seed
    );
    var net = new MLP(netConfig);
    var initial = {
      train: net.evaluate(split.train),
      test: net.evaluate(split.test)
    };
    net.train(split.train, epochs);
    return {
      dataset: name,
      n: points.length,
      nTrain: split.train.length,
      nTest: split.test.length,
      epochs: epochs,
      parameters: net.parameterCount(),
      initial: initial,
      final: {
        train: net.evaluate(split.train),
        test: net.evaluate(split.test)
      }
    };
  }

  return {
    mulberry32: mulberry32,
    gaussian: gaussian,
    shuffleInPlace: shuffleInPlace,
    ACTIVATIONS: ACTIVATIONS,
    sigmoid: sigmoid,
    generateDataset: generateDataset,
    trainTestSplit: trainTestSplit,
    MLP: MLP,
    gradientCheck: gradientCheck,
    evaluateDataset: evaluateDataset,
    DATASET_NAMES: Object.keys(DATASET_GENERATORS)
  };
});
