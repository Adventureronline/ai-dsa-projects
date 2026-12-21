'use strict';
/*
 * Node test suite for the Neural Network Playground core.
 * Run from the project folder:  node --test tests/core.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const Core = require('../core.js');
const Data = require('../data.js');

const { MLP, mulberry32, generateDataset, trainTestSplit, gradientCheck } = Core;

/* ------------------------------------------------------------------- RNG */

test('mulberry32 is deterministic for a fixed seed', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const seqA = Array.from({ length: 10 }, () => a());
  const seqB = Array.from({ length: 10 }, () => b());
  assert.deepEqual(seqA, seqB);
});

test('mulberry32 differs across seeds and stays in [0, 1)', () => {
  const a = mulberry32(1);
  const b = mulberry32(2);
  assert.notEqual(a(), b());
  const rng = mulberry32(123);
  for (let i = 0; i < 1000; i++) {
    const v = rng();
    assert.ok(v >= 0 && v < 1, `value ${v} out of range`);
  }
});

test('gaussian samples have roughly zero mean and unit variance', () => {
  const rng = mulberry32(99);
  const n = 20000;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = Core.gaussian(rng);
    sum += v;
    sumSq += v * v;
  }
  const mean = sum / n;
  const variance = sumSq / n - mean * mean;
  assert.ok(Math.abs(mean) < 0.05, `mean ${mean}`);
  assert.ok(Math.abs(variance - 1) < 0.1, `variance ${variance}`);
});

/* --------------------------------------------------------------- datasets */

test('every dataset generator returns n labelled 2D points', () => {
  for (const name of Core.DATASET_NAMES) {
    const points = generateDataset(name, { n: 200, noise: 0.1, seed: 5 });
    assert.equal(points.length, 200, name);
    for (const p of points) {
      assert.equal(p.x.length, 2);
      assert.ok(Number.isFinite(p.x[0]) && Number.isFinite(p.x[1]));
      assert.ok(p.y === 0 || p.y === 1);
    }
  }
});

test('datasets are class-balanced (within one point)', () => {
  for (const name of ['moons', 'circles', 'spiral']) {
    const points = generateDataset(name, { n: 400, noise: 0.1, seed: 42 });
    const ones = points.filter((p) => p.y === 1).length;
    assert.equal(ones, 200, `${name}: ${ones} ones`);
  }
  // XOR labels come from quadrants, so balance is statistical, not exact.
  const xor = generateDataset('xor', { n: 400, noise: 0.1, seed: 42 });
  const xorOnes = xor.filter((p) => p.y === 1).length;
  assert.ok(xorOnes > 160 && xorOnes < 240, `xor ones ${xorOnes}`);
});

test('dataset generation is reproducible from the seed', () => {
  const a = generateDataset('spiral', { n: 50, noise: 0.08, seed: 7 });
  const b = generateDataset('spiral', { n: 50, noise: 0.08, seed: 7 });
  const c = generateDataset('spiral', { n: 50, noise: 0.08, seed: 8 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('unknown dataset name throws', () => {
  assert.throws(() => generateDataset('blobs', {}), /Unknown dataset/);
});

test('train/test split is stratified, disjoint and complete', () => {
  const points = generateDataset('moons', { n: 400, noise: 0.15, seed: 42 });
  const { train, test: heldOut } = trainTestSplit(points, 0.25, 42);
  assert.equal(train.length, 300);
  assert.equal(heldOut.length, 100);
  assert.equal(train.filter((p) => p.y === 1).length, 150);
  assert.equal(heldOut.filter((p) => p.y === 1).length, 50);
  const trainSet = new Set(train);
  for (const p of heldOut) assert.ok(!trainSet.has(p), 'point in both splits');
});

/* ------------------------------------------------------------- activations */

test('activation functions hit their known values', () => {
  const { tanh, relu, sigmoid } = Core.ACTIVATIONS;
  assert.equal(tanh.f(0), 0);
  assert.ok(Math.abs(tanh.f(10) - 1) < 1e-6);
  assert.equal(relu.f(-3), 0);
  assert.equal(relu.f(2.5), 2.5);
  assert.equal(sigmoid.f(0), 0.5);
  assert.ok(Math.abs(sigmoid.f(20) - 1) < 1e-6);
});

test('activation derivatives match finite differences', () => {
  const eps = 1e-6;
  for (const name of ['tanh', 'relu', 'sigmoid']) {
    const act = Core.ACTIVATIONS[name];
    for (const z of [-2, -0.7, 0.3, 1.5]) { // away from the ReLU kink at 0
      const numeric = (act.f(z + eps) - act.f(z - eps)) / (2 * eps);
      assert.ok(
        Math.abs(act.df(z) - numeric) < 1e-6,
        `${name} df(${z}) = ${act.df(z)}, numeric ${numeric}`
      );
    }
  }
  assert.equal(Core.ACTIVATIONS.relu.df(0), 0); // documented subgradient choice
});

/* -------------------------------------------------------------------- MLP */

test('weight shapes follow the configured architecture', () => {
  const net = new MLP({ hiddenLayers: [8, 8], seed: 42 });
  assert.deepEqual(net.layerSizes, [2, 8, 8, 1]);
  assert.deepEqual(net.weights.map((W) => [W.length, W[0].length]),
    [[8, 2], [8, 8], [1, 8]]);
  assert.deepEqual(net.biases.map((b) => b.length), [8, 8, 1]);
  assert.equal(net.parameterCount(), 105);

  const single = new MLP({ hiddenLayers: [4], seed: 42 });
  assert.deepEqual(single.layerSizes, [2, 4, 1]);
  assert.equal(single.parameterCount(), 17);
});

test('weight init is seeded and reproducible', () => {
  const a = new MLP({ hiddenLayers: [6, 6], seed: 11 });
  const b = new MLP({ hiddenLayers: [6, 6], seed: 11 });
  const c = new MLP({ hiddenLayers: [6, 6], seed: 12 });
  assert.deepEqual(a.weights, b.weights);
  assert.notDeepEqual(a.weights, c.weights);
});

test('forward pass output is a probability in (0, 1)', () => {
  for (const activation of ['tanh', 'relu', 'sigmoid']) {
    const net = new MLP({ hiddenLayers: [8, 8], activation, seed: 42 });
    for (const x of [[0, 0], [1, -1], [-1.2, 1.2], [5, 5]]) {
      const p = net.predictProba(x);
      assert.ok(p > 0 && p < 1, `${activation} p=${p} for ${x}`);
      assert.equal(net.predict(x), p >= 0.5 ? 1 : 0);
    }
  }
});

test('unknown activation or loss type throws', () => {
  assert.throws(() => new MLP({ activation: 'swish' }), /Unknown activation/);
  assert.throws(() => new MLP({ lossType: 'hinge' }), /Unknown lossType/);
});

test('BCE and MSE losses match their definitions', () => {
  const bce = new MLP({ lossType: 'bce', seed: 1 });
  assert.ok(Math.abs(bce.lossOf(0.5, 1) - Math.LN2) < 1e-12);
  assert.ok(bce.lossOf(0.99, 1) < bce.lossOf(0.5, 1));
  const mse = new MLP({ lossType: 'mse', seed: 1 });
  assert.equal(mse.lossOf(0.5, 1), 0.25);
  assert.equal(mse.lossOf(1, 1), 0);
});

/* ----------------------------------------------------------- gradient check */
/*
 * The core correctness test: analytic backprop gradients vs central finite
 * differences (eps = 1e-5). Tolerance: max relative error < 1e-5, where
 * rel = |analytic - numeric| / (|analytic| + |numeric| + 1e-8).
 * Measured values are ~1e-9, three-plus orders inside the tolerance.
 */

test('gradient check: tanh + BCE, two hidden layers', () => {
  const net = new MLP({ hiddenLayers: [4, 3], activation: 'tanh', lossType: 'bce', seed: 7 });
  const points = generateDataset('moons', { n: 8, noise: 0.05, seed: 3 });
  const result = gradientCheck(net, points, 1e-5);
  assert.equal(result.parametersChecked, 31);
  assert.ok(result.maxRelError < 1e-5, `max rel error ${result.maxRelError}`);
});

test('gradient check: tanh + MSE', () => {
  const net = new MLP({ hiddenLayers: [4, 3], activation: 'tanh', lossType: 'mse', seed: 7 });
  const points = generateDataset('moons', { n: 8, noise: 0.05, seed: 3 });
  const result = gradientCheck(net, points, 1e-5);
  assert.ok(result.maxRelError < 1e-5, `max rel error ${result.maxRelError}`);
});

test('gradient check: sigmoid hidden units + BCE', () => {
  const net = new MLP({ hiddenLayers: [5], activation: 'sigmoid', lossType: 'bce', seed: 7 });
  const points = generateDataset('circles', { n: 8, noise: 0.05, seed: 3 });
  const result = gradientCheck(net, points, 1e-5);
  assert.ok(result.maxRelError < 1e-5, `max rel error ${result.maxRelError}`);
});

test('gradient check: ReLU (biases nudged off the z=0 kink)', () => {
  // With zero biases a fully-dead ReLU layer sits exactly on the kink at
  // z = 0, where the function is not differentiable and finite differences
  // legitimately disagree with any subgradient. Nudging biases to 0.1 moves
  // the check to a differentiable point, which is what we want to verify.
  const net = new MLP({ hiddenLayers: [4, 3], activation: 'relu', lossType: 'bce', seed: 7 });
  net.biases.forEach((b) => b.forEach((_, i) => { b[i] = 0.1; }));
  const points = generateDataset('moons', { n: 8, noise: 0.05, seed: 3 });
  const result = gradientCheck(net, points, 1e-5);
  assert.ok(result.maxRelError < 1e-5, `max rel error ${result.maxRelError}`);
});

test('gradient check leaves parameters exactly unchanged', () => {
  const net = new MLP({ hiddenLayers: [4, 3], seed: 7 });
  const before = JSON.stringify({ w: net.weights, b: net.biases });
  gradientCheck(net, generateDataset('xor', { n: 6, seed: 2 }), 1e-5);
  assert.equal(JSON.stringify({ w: net.weights, b: net.biases }), before);
});

/* ---------------------------------------------------------------- training */

function trainOn(name, epochs, netOverrides) {
  const ds = Data.DATASETS.find((d) => d.name === name);
  const points = generateDataset(name, ds);
  const split = trainTestSplit(points, ds.testRatio, ds.seed);
  const net = new MLP(Object.assign({}, Data.DEFAULT_NET, netOverrides || {}));
  const initial = net.evaluate(split.train);
  net.train(split.train, epochs);
  return { net, split, initial, final: net.evaluate(split.train) };
}

test('training reduces loss substantially on XOR', () => {
  const { initial, final } = trainOn('xor', 200);
  assert.ok(final.loss < initial.loss * 0.2,
    `loss ${initial.loss} -> ${final.loss}`);
  assert.ok(final.accuracy > 0.95, `train accuracy ${final.accuracy}`);
});

test('training reduces loss substantially on moons', () => {
  const { initial, final } = trainOn('moons', 200);
  assert.ok(final.loss < initial.loss * 0.5,
    `loss ${initial.loss} -> ${final.loss}`);
});

test('moons test accuracy clears 90% with the default config and seed', () => {
  const ds = Data.DATASETS.find((d) => d.name === 'moons');
  const result = Core.evaluateDataset('moons', ds, Data.DEFAULT_NET, Data.EVAL_EPOCHS);
  assert.ok(result.final.test.accuracy >= 0.9,
    `test accuracy ${result.final.test.accuracy}`);
});

test('evaluation config: moons/circles/XOR strong, spiral honestly hardest', () => {
  const results = {};
  for (const ds of Data.DATASETS) {
    results[ds.name] = Core.evaluateDataset(
      ds.name, ds, Data.DEFAULT_NET, Data.EVAL_EPOCHS
    );
  }
  assert.ok(results.moons.final.test.accuracy >= 0.9);
  assert.ok(results.circles.final.test.accuracy >= 0.9);
  assert.ok(results.xor.final.test.accuracy >= 0.95);
  // Spiral is the hard case at this budget: better than chance, worse than
  // the other three. Asserted as an ordering, not a fudged exact number.
  assert.ok(results.spiral.final.test.accuracy > 0.6);
  assert.ok(results.spiral.final.test.accuracy <
    results.moons.final.test.accuracy);
  for (const name of Object.keys(results)) {
    // Stratified 75/25 split of 400; XOR's class counts are statistical,
    // so its split is 299/101 rather than exactly 300/100.
    assert.equal(results[name].nTrain + results[name].nTest, 400);
    assert.ok(Math.abs(results[name].nTest - 100) <= 2);
    assert.equal(results[name].parameters, 105);
  }
});

test('a whole training run is deterministic given the seed', () => {
  const a = trainOn('circles', 50);
  const b = trainOn('circles', 50);
  assert.deepEqual(a.net.weights, b.net.weights);
  assert.equal(a.net.epoch, 50);
});

test('MSE loss also trains (loss decreases on circles)', () => {
  const { initial, final } = trainOn('circles', 200, { lossType: 'mse' });
  assert.ok(final.loss < initial.loss, `loss ${initial.loss} -> ${final.loss}`);
  assert.ok(final.accuracy > 0.9, `train accuracy ${final.accuracy}`);
});

test('ReLU network trains on moons', () => {
  const { initial, final } = trainOn('moons', 200, { activation: 'relu' });
  assert.ok(final.loss < initial.loss, `loss ${initial.loss} -> ${final.loss}`);
  assert.ok(final.accuracy > 0.85, `train accuracy ${final.accuracy}`);
});

test('a 1-unit hidden layer cannot solve XOR (capacity limit is real)', () => {
  const { final } = trainOn('xor', 300, { hiddenLayers: [1] });
  assert.ok(final.accuracy < 0.85,
    `1-unit XOR train accuracy ${final.accuracy} should stay poor`);
});
