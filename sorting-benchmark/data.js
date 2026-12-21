/*
 * Sorting Algorithm Benchmark — shared configuration.
 *
 * This file holds the stated, fixed configuration that the page
 * defaults, the benchmark/growth panels, the README metrics and the
 * tests all share, so every reported number traces back to exactly
 * these sizes, seeds and repeat counts.
 *
 * UMD: `window.SortData` in the browser, `module.exports` in Node.
 */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.SortData = api;
  }
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  /* Visualizer defaults: small enough that every bar is visible and
   * step replay stays watchable (insertion on reverse n=120 records
   * ~14k steps; the speed control batches them). */
  var VISUALIZER = {
    algorithm: 'quicksort',
    distribution: 'random',
    n: 60,
    minN: 10,
    maxN: 120,
    seed: 42,
    speed: 4 /* index into the page's steps-per-tick table, 1..8 */
  };

  /* Benchmark panel: all algorithms × all distributions at each
   * selected size. n=5000 is offered (insertion sort included, not
   * capped away — its ~6.2M comparisons on random input are the
   * point), with the page warning that the largest size takes a
   * second or so because insertion sort is quadratic there.
   * Timing per cell is the median of `repeats` runs. */
  var BENCHMARK = {
    sizes: [100, 500, 1000, 5000],
    defaultSizes: [1000],
    repeats: 5,
    repeatOptions: [3, 5, 9],
    seed: 42
  };

  /* Complexity verification: comparisons at baseN vs 2*baseN.
   * Default base 1000 is where the ratios settle near theory for
   * seed 42 (all 25 algorithm×distribution rows within tolerance);
   * smaller bases are offered precisely so visitors can watch the
   * noisy rows (quicksort/insertion on nearly-sorted) deviate. */
  var GROWTH = {
    baseOptions: [250, 500, 1000],
    defaultBase: 1000,
    seed: 42
  };

  /* Headline configuration quoted in the README and pinned in the
   * tests: exact counters at n=1000, seed 42, every distribution. */
  var HEADLINE = { n: 1000, seed: 42 };

  return {
    VISUALIZER: VISUALIZER,
    BENCHMARK: BENCHMARK,
    GROWTH: GROWTH,
    HEADLINE: HEADLINE
  };
});
