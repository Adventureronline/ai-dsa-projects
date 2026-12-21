/*
 * Pathfinding Visualizer — shared configuration.
 *
 * This file holds the stated, fixed configuration that the page
 * defaults, the comparison panel, the README metrics and the tests
 * all share, so every reported number traces back to exactly these
 * grid dimensions, seeds and probabilities.
 *
 * UMD: `window.PathData` in the browser, `module.exports` in Node.
 */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.PathData = api;
  }
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  /* Editor grid: 25 cols × 17 rows. Odd dimensions are deliberate —
   * recursive division's parity construction (walls on even lines,
   * gaps on odd lines) needs them, and start/goal sit on odd
   * coordinates so generated mazes are guaranteed solvable. */
  var GRID = {
    rows: 17,
    cols: 25,
    start: { r: 7, c: 3 },
    goal: { r: 7, c: 21 }
  };

  /* The page opens on this maze so the first thing a visitor sees
   * is a real search space, not an empty board. */
  var DEFAULT_MAZE = { seed: 42, loopProbability: 0.10, weightProbability: 0.10 };

  /* Terrain generation defaults for the editor controls. */
  var GENERATION = {
    randomWallProbability: 0.28,
    randomWeightProbability: 0.12,
    mazeLoopProbability: 0.10,
    mazeWeightProbability: 0.12
  };

  /* Seeded benchmark for the comparison panel + README metrics:
   * 10 recursive-division mazes on the fixed 25×17 grid with the
   * fixed start/goal above. Seeds 1–5 are unweighted (every step
   * costs 1, so BFS must be optimal there); seeds 6–10 sprinkle
   * weighted terrain (cost 5) on 15% of open cells, where BFS and
   * Greedy are expected to overshoot sometimes. Recursive division
   * guarantees all 10 are solvable. */
  var BENCHMARK = {
    rows: GRID.rows,
    cols: GRID.cols,
    start: GRID.start,
    goal: GRID.goal,
    mazes: [
      { seed: 1, loopProbability: 0.10, weightProbability: 0 },
      { seed: 2, loopProbability: 0.10, weightProbability: 0 },
      { seed: 3, loopProbability: 0.10, weightProbability: 0 },
      { seed: 4, loopProbability: 0.10, weightProbability: 0 },
      { seed: 5, loopProbability: 0.10, weightProbability: 0 },
      { seed: 6, loopProbability: 0.10, weightProbability: 0.15 },
      { seed: 7, loopProbability: 0.10, weightProbability: 0.15 },
      { seed: 8, loopProbability: 0.10, weightProbability: 0.15 },
      { seed: 9, loopProbability: 0.10, weightProbability: 0.15 },
      { seed: 10, loopProbability: 0.10, weightProbability: 0.15 }
    ]
  };

  return {
    GRID: GRID,
    DEFAULT_MAZE: DEFAULT_MAZE,
    GENERATION: GENERATION,
    BENCHMARK: BENCHMARK
  };
});
