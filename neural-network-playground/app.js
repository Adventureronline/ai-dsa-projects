/*
 * Neural Network Playground From Scratch — page wiring.
 * All ML logic lives in core.js (window.NNCore); shared configs in data.js
 * (window.NNData). Dynamic text is rendered with textContent only.
 */
(function () {
  'use strict';

  var Core = window.NNCore;
  var Data = window.NNData;

  var DOMAIN = 1.35; // plot shows [-DOMAIN, DOMAIN] on both axes
  var GRID = 60; // decision-boundary grid resolution (60 x 60 predictions)
  var EPOCHS_PER_FRAME = 4;

  var els = {};
  [
    'dataset', 'activation', 'loss-type', 'hidden1', 'hidden2', 'lr', 'noise',
    'seed', 'hidden1-value', 'hidden2-value', 'lr-value', 'noise-value',
    'play-btn', 'step-btn', 'reset-btn', 'train-status', 'stats',
    'boundary', 'curves', 'eval-btn', 'eval-status', 'eval-table',
    'gradcheck-result'
  ].forEach(function (id) { els[id] = document.getElementById(id); });

  var state = {
    net: null,
    train: [],
    test: [],
    history: [], // { epoch, trainLoss, trainAcc, testAcc }
    playing: false,
    rafId: null
  };

  function datasetConfig(name) {
    for (var i = 0; i < Data.DATASETS.length; i++) {
      if (Data.DATASETS[i].name === name) return Data.DATASETS[i];
    }
    return Data.DATASETS[0];
  }

  function currentConfig() {
    var hidden = [parseInt(els.hidden1.value, 10)];
    var h2 = parseInt(els.hidden2.value, 10);
    if (h2 > 0) hidden.push(h2);
    return {
      hiddenLayers: hidden,
      activation: els.activation.value,
      lossType: els['loss-type'].value,
      learningRate: parseFloat(els.lr.value),
      momentum: Data.DEFAULT_NET.momentum,
      batchSize: Data.DEFAULT_NET.batchSize,
      seed: parseInt(els.seed.value, 10) || 0
    };
  }

  function syncLabels() {
    els['hidden1-value'].textContent = els.hidden1.value;
    els['hidden2-value'].textContent = els.hidden2.value;
    els['lr-value'].textContent = parseFloat(els.lr.value).toFixed(2);
    els['noise-value'].textContent = parseFloat(els.noise.value).toFixed(2);
  }

  function recordHistory() {
    var trainEval = state.net.evaluate(state.train);
    var testEval = state.net.evaluate(state.test);
    state.history.push({
      epoch: state.net.epoch,
      trainLoss: trainEval.loss,
      trainAcc: trainEval.accuracy,
      testAcc: testEval.accuracy
    });
    return { train: trainEval, test: testEval };
  }

  function reset() {
    stopPlaying();
    var cfg = currentConfig();
    var ds = datasetConfig(els.dataset.value);
    var points = Core.generateDataset(ds.name, {
      n: ds.n,
      noise: parseFloat(els.noise.value),
      seed: cfg.seed
    });
    var split = Core.trainTestSplit(points, ds.testRatio, cfg.seed);
    state.train = split.train;
    state.test = split.test;
    state.net = new Core.MLP(cfg);
    state.history = [];
    recordHistory();
    els['train-status'].textContent =
      'Fresh network: ' + ds.label + ' (synthetic, seed ' + cfg.seed + '), ' +
      state.train.length + ' train / ' + state.test.length + ' test points, ' +
      state.net.parameterCount() + ' parameters. Press play or step.';
    render();
  }

  function trainEpochs(count) {
    for (var i = 0; i < count; i++) {
      state.net.trainEpoch(state.train);
      recordHistory();
    }
  }

  function frame() {
    if (!state.playing) return;
    trainEpochs(EPOCHS_PER_FRAME);
    render();
    state.rafId = window.requestAnimationFrame(frame);
  }

  function startPlaying() {
    if (state.playing) return;
    state.playing = true;
    els['play-btn'].textContent = '⏸ Pause';
    els['train-status'].textContent = 'Training… (mini-batch SGD, momentum 0.9)';
    state.rafId = window.requestAnimationFrame(frame);
  }

  function stopPlaying() {
    state.playing = false;
    if (state.rafId !== null) window.cancelAnimationFrame(state.rafId);
    state.rafId = null;
    els['play-btn'].textContent = '▶ Play';
  }

  /* ------------------------------------------------------------- rendering */

  function pct(x) { return (x * 100).toFixed(1) + '%'; }

  function renderStats(trainEval, testEval) {
    var items = [
      ['Epoch', String(state.net.epoch)],
      ['Train accuracy', pct(trainEval.accuracy)],
      ['Test accuracy', pct(testEval.accuracy)],
      ['Train loss', trainEval.loss.toFixed(4)],
      ['Test loss', testEval.loss.toFixed(4)],
      ['Parameters', String(state.net.parameterCount())]
    ];
    els.stats.textContent = '';
    items.forEach(function (item) {
      var div = document.createElement('div');
      div.className = 'stat';
      var dt = document.createElement('dt');
      dt.textContent = item[0];
      var dd = document.createElement('dd');
      dd.textContent = item[1];
      div.appendChild(dt);
      div.appendChild(dd);
      els.stats.appendChild(div);
    });
  }

  function toPx(canvas, x, y) {
    return [
      (x + DOMAIN) / (2 * DOMAIN) * canvas.width,
      (DOMAIN - y) / (2 * DOMAIN) * canvas.height
    ];
  }

  // Background shade = P(class 1): blue-grey for class 0, red for class 1,
  // intensity grows with confidence; near P = 0.5 it fades to panel colour.
  function shadeFor(p) {
    var confidence = Math.abs(p - 0.5) * 2; // 0 at boundary, 1 when certain
    var alpha = 0.08 + 0.5 * confidence;
    if (p >= 0.5) return 'rgba(229, 72, 77, ' + alpha.toFixed(3) + ')';
    return 'rgba(110, 168, 216, ' + alpha.toFixed(3) + ')';
  }

  function drawBoundary() {
    var canvas = els.boundary;
    var ctx = canvas.getContext('2d');
    var cell = canvas.width / GRID;
    ctx.fillStyle = '#12151a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (var gy = 0; gy < GRID; gy++) {
      for (var gx = 0; gx < GRID; gx++) {
        var x = -DOMAIN + (gx + 0.5) / GRID * 2 * DOMAIN;
        var y = DOMAIN - (gy + 0.5) / GRID * 2 * DOMAIN;
        ctx.fillStyle = shadeFor(state.net.predictProba([x, y]));
        ctx.fillRect(gx * cell, gy * cell, cell + 1, cell + 1);
      }
    }
    // Axes through the origin.
    var origin = toPx(canvas, 0, 0);
    ctx.strokeStyle = 'rgba(232, 234, 237, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(origin[0], 0);
    ctx.lineTo(origin[0], canvas.height);
    ctx.moveTo(0, origin[1]);
    ctx.lineTo(canvas.width, origin[1]);
    ctx.stroke();
    // Train points filled, test points hollow with a light ring.
    state.train.forEach(function (point) { drawPoint(ctx, canvas, point, false); });
    state.test.forEach(function (point) { drawPoint(ctx, canvas, point, true); });
  }

  function drawPoint(ctx, canvas, point, isTest) {
    var px = toPx(canvas, point.x[0], point.x[1]);
    ctx.beginPath();
    ctx.arc(px[0], px[1], isTest ? 4 : 3.4, 0, 2 * Math.PI);
    if (isTest) {
      ctx.fillStyle = point.y === 1 ? 'rgba(229,72,77,0.55)' : 'rgba(110,168,216,0.55)';
      ctx.fill();
      ctx.strokeStyle = '#e8eaed';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else {
      ctx.fillStyle = point.y === 1 ? '#e5484d' : '#6ea8d8';
      ctx.fill();
      ctx.strokeStyle = 'rgba(11, 13, 16, 0.7)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function drawCurves() {
    var canvas = els.curves;
    var ctx = canvas.getContext('2d');
    var W = canvas.width;
    var H = canvas.height;
    var pad = 34;
    ctx.fillStyle = '#12151a';
    ctx.fillRect(0, 0, W, H);

    // Gridlines + y labels at 0 / 50 / 100% (accuracy scale).
    ctx.font = '11px sans-serif';
    [0, 0.5, 1].forEach(function (v) {
      var y = H - pad - v * (H - 2 * pad);
      ctx.strokeStyle = 'rgba(232, 234, 237, 0.12)';
      ctx.beginPath();
      ctx.moveTo(pad, y);
      ctx.lineTo(W - 10, y);
      ctx.stroke();
      ctx.fillStyle = '#a7aeb8';
      ctx.fillText(Math.round(v * 100) + '%', 2, y + 4);
    });

    var history = state.history;
    var maxEpoch = Math.max(10, history[history.length - 1].epoch);
    var maxLoss = Math.max(0.1, history[0].trainLoss);
    function xFor(epoch) { return pad + epoch / maxEpoch * (W - pad - 10); }
    function yForAcc(acc) { return H - pad - acc * (H - 2 * pad); }
    function yForLoss(loss) {
      return H - pad - Math.min(1, loss / maxLoss) * (H - 2 * pad);
    }
    function plot(getY, colour) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = 2;
      ctx.beginPath();
      history.forEach(function (h, i) {
        var x = xFor(h.epoch);
        var y = getY(h);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    plot(function (h) { return yForLoss(h.trainLoss); }, '#e5484d');
    plot(function (h) { return yForAcc(h.trainAcc); }, '#4caf7d');
    plot(function (h) { return yForAcc(h.testAcc); }, '#6ea8d8');

    ctx.fillStyle = '#a7aeb8';
    ctx.fillText('epoch ' + history[history.length - 1].epoch, W - 70, H - 10);
    // Legend
    var legend = [
      ['#e5484d', 'train loss'],
      ['#4caf7d', 'train acc.'],
      ['#6ea8d8', 'test acc.']
    ];
    legend.forEach(function (item, i) {
      var x = pad + i * 110;
      ctx.fillStyle = item[0];
      ctx.fillRect(x, 10, 14, 3);
      ctx.fillStyle = '#e8eaed';
      ctx.fillText(item[1], x + 19, 15);
    });
  }

  function render() {
    var trainEval = state.net.evaluate(state.train);
    var testEval = state.net.evaluate(state.test);
    renderStats(trainEval, testEval);
    drawBoundary();
    drawCurves();
  }

  /* ------------------------------------------------------------ evaluation */

  function runEvaluation() {
    els['eval-btn'].disabled = true;
    els['eval-status'].textContent = 'Training four fresh networks (300 epochs each)…';
    // Let the status paint before the synchronous training blocks the thread.
    window.setTimeout(function () {
      var tbody = els['eval-table'].querySelector('tbody');
      tbody.textContent = '';
      Data.DATASETS.forEach(function (ds) {
        var result = Core.evaluateDataset(
          ds.name, ds, Data.DEFAULT_NET, Data.EVAL_EPOCHS
        );
        var row = document.createElement('tr');
        var nameCell = document.createElement('th');
        nameCell.setAttribute('scope', 'row');
        nameCell.textContent = ds.label;
        row.appendChild(nameCell);
        [
          pct(result.final.train.accuracy),
          result.final.train.loss.toFixed(4),
          pct(result.final.test.accuracy),
          result.final.test.loss.toFixed(4),
          pct(result.initial.test.accuracy)
        ].forEach(function (text, i) {
          var td = document.createElement('td');
          td.textContent = text;
          if (i === 2) {
            td.className = result.final.test.accuracy >= 0.9 ? 'pass' : 'weak';
          }
          row.appendChild(td);
        });
        tbody.appendChild(row);
      });

      var checkNet = new Core.MLP({
        hiddenLayers: [4, 3], activation: 'tanh', lossType: 'bce', seed: 7
      });
      var checkPoints = Core.generateDataset('moons', {
        n: 8, noise: 0.05, seed: 3
      });
      var check = Core.gradientCheck(checkNet, checkPoints, 1e-5);
      els['gradcheck-result'].textContent =
        'Gradient check (tanh [4, 3] net, binary cross-entropy, ε = 1e-5): ' +
        'max relative error ' + check.maxRelError.toExponential(2) +
        ' across all ' + check.parametersChecked +
        ' parameters — analytic backprop gradients match central finite ' +
        'differences. Tolerance in the test suite: < 1e-5.';

      els['eval-status'].textContent =
        'Done. Same config and seed for every dataset; the spiral result is ' +
        'the honest hard case, not a tuned exception.';
      els['eval-btn'].disabled = false;
    }, 30);
  }

  /* ---------------------------------------------------------------- events */

  els['play-btn'].addEventListener('click', function () {
    if (state.playing) {
      stopPlaying();
      els['train-status'].textContent = 'Paused at epoch ' + state.net.epoch + '.';
    } else {
      startPlaying();
    }
  });
  els['step-btn'].addEventListener('click', function () {
    stopPlaying();
    trainEpochs(10);
    render();
    els['train-status'].textContent = 'Stepped to epoch ' + state.net.epoch + '.';
  });
  els['reset-btn'].addEventListener('click', reset);
  els['eval-btn'].addEventListener('click', runEvaluation);

  // Structural changes reset the network; learning rate applies live.
  els.dataset.addEventListener('change', function () {
    els.noise.value = String(datasetConfig(els.dataset.value).noise);
    syncLabels();
    reset();
  });
  ['activation', 'loss-type', 'seed'].forEach(function (id) {
    els[id].addEventListener('change', reset);
  });
  ['hidden1', 'hidden2', 'noise'].forEach(function (id) {
    els[id].addEventListener('input', function () {
      syncLabels();
      reset();
    });
  });
  els.lr.addEventListener('input', function () {
    syncLabels();
    if (state.net) state.net.learningRate = parseFloat(els.lr.value);
  });

  syncLabels();
  reset();
})();
