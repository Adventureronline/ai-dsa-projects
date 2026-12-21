/*
 * Neural Network Playground From Scratch — dataset & experiment configs.
 *
 * The generators themselves live in core.js; this file holds the stated,
 * fixed configuration that the page defaults, the evaluation panel, the
 * README metrics and the tests all share, so every reported number traces
 * back to exactly these seeds and hyperparameters.
 *
 * UMD: `window.NNData` in the browser, `module.exports` in Node.
 */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.NNData = api;
  }
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  // All four datasets are synthetic, generated in core.js from these seeds.
  // `noise` = std-dev of Gaussian jitter per point.
  var DATASETS = [
    {
      name: 'moons',
      label: 'Moons',
      description: 'Two interleaving semicircles.',
      n: 400, noise: 0.15, seed: 42, testRatio: 0.25
    },
    {
      name: 'circles',
      label: 'Circles',
      description: 'A disc of class 1 inside a ring of class 0.',
      n: 400, noise: 0.12, seed: 42, testRatio: 0.25
    },
    {
      name: 'xor',
      label: 'XOR',
      description: 'Label 1 exactly when the signs of x and y differ.',
      n: 400, noise: 0.15, seed: 42, testRatio: 0.25
    },
    {
      name: 'spiral',
      label: 'Spiral',
      description: 'Two interleaved spiral arms — the hardest of the four.',
      n: 400, noise: 0.08, seed: 42, testRatio: 0.25
    }
  ];

  // Default network + training configuration (page defaults and the
  // evaluation panel both use this verbatim).
  var DEFAULT_NET = {
    hiddenLayers: [8, 8],
    activation: 'tanh',
    lossType: 'bce', // binary cross-entropy
    learningRate: 0.1,
    momentum: 0.9,
    batchSize: 32,
    seed: 42
  };

  // Fixed budget for the evaluation panel / README metrics.
  var EVAL_EPOCHS = 300;

  return {
    DATASETS: DATASETS,
    DEFAULT_NET: DEFAULT_NET,
    EVAL_EPOCHS: EVAL_EPOCHS
  };
});
