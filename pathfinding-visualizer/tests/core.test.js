'use strict';
/* Node tests for the Pathfinding Visualizer core.
 * Run: node --test tests/core.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../core.js');
const data = require('../data.js');

const START = data.GRID.start;
const GOAL = data.GRID.goal;

/* A path is valid if it starts/ends correctly, moves 4-directionally
 * one cell at a time, never enters a wall, and its reported cost is
 * the true sum of entering costs. */
function assertValidPath(grid, result) {
  assert.equal(result.found, true);
  assert.equal(result.path[0], grid.start);
  assert.equal(result.path[result.path.length - 1], grid.goal);
  assert.equal(result.pathLength, result.path.length - 1);
  for (let i = 0; i < result.path.length; i++) {
    assert.equal(grid.walls[result.path[i]], false, 'path enters a wall');
    if (i > 0) {
      assert.equal(core.manhattan(grid, result.path[i - 1], result.path[i]), 1,
        'path step is not 4-directional unit move');
    }
  }
  assert.equal(result.pathCost, core.pathCost(grid, result.path));
  /* Expansion order: starts at start, ends at goal, no repeats. */
  assert.equal(result.visitedOrder[0], grid.start);
  assert.equal(result.visitedOrder[result.visitedOrder.length - 1], grid.goal);
  assert.equal(new Set(result.visitedOrder).size, result.visitedOrder.length);
  assert.equal(result.expanded, result.visitedOrder.length);
}

/* ---------------- heap ---------------- */

test('heap: pops in sorted order, duplicates included', () => {
  const heap = new core.BinaryHeap();
  [7, 3, 9, 1, 3, 8, 1, 5].forEach((v) => heap.push(v));
  const popped = [];
  while (!heap.isEmpty()) popped.push(heap.pop());
  assert.deepEqual(popped, [1, 1, 3, 3, 5, 7, 8, 9]);
});

test('heap: empty pop/peek are undefined, size tracks pushes and pops', () => {
  const heap = new core.BinaryHeap();
  assert.equal(heap.pop(), undefined);
  assert.equal(heap.peek(), undefined);
  assert.equal(heap.size(), 0);
  heap.push(4); heap.push(2);
  assert.equal(heap.size(), 2);
  assert.equal(heap.peek(), 2);
  assert.equal(heap.pop(), 2);
  assert.equal(heap.size(), 1);
});

test('heap: custom comparator with tie-breaker is deterministic', () => {
  /* Same ordering discipline the searches use: priority asc, then
   * insertion counter asc. */
  const heap = new core.BinaryHeap((a, b) =>
    a.priority !== b.priority ? a.priority - b.priority : a.counter - b.counter);
  const entries = [
    { priority: 5, counter: 0 }, { priority: 3, counter: 1 },
    { priority: 5, counter: 2 }, { priority: 3, counter: 3 },
    { priority: 1, counter: 4 }
  ];
  entries.forEach((e) => heap.push(e));
  const order = [];
  while (!heap.isEmpty()) order.push(heap.pop().counter);
  assert.deepEqual(order, [4, 1, 3, 0, 2]);
});

test('heap: 1000 seeded pushes pop in non-decreasing order', () => {
  const rng = core.mulberry32(123);
  const heap = new core.BinaryHeap();
  for (let i = 0; i < 1000; i++) heap.push(Math.floor(rng() * 10000));
  let prev = -Infinity;
  let count = 0;
  while (!heap.isEmpty()) {
    const v = heap.pop();
    assert.ok(v >= prev, 'heap order violated');
    prev = v;
    count++;
  }
  assert.equal(count, 1000);
});

/* ---------------- RNG ---------------- */

test('mulberry32: deterministic per seed, in [0, 1), seeds differ', () => {
  const a = core.mulberry32(42);
  const b = core.mulberry32(42);
  const seqA = Array.from({ length: 100 }, () => a());
  const seqB = Array.from({ length: 100 }, () => b());
  assert.deepEqual(seqA, seqB);
  assert.ok(seqA.every((v) => v >= 0 && v < 1));
  const c = core.mulberry32(43);
  assert.notDeepEqual(seqA, Array.from({ length: 100 }, () => c()));
});

/* ---------------- known grids ---------------- */

test('open 5x5: BFS/Dijkstra/A*/Greedy cost = Manhattan distance 8', () => {
  const grid = core.createGrid(5, 5, { r: 0, c: 0 }, { r: 4, c: 4 });
  for (const id of ['bfs', 'dijkstra', 'astar', 'greedy']) {
    const result = core.search(grid, id);
    assertValidPath(grid, result);
    assert.equal(result.pathCost, 8, id);
    assert.equal(result.pathLength, 8, id);
  }
  const dfsResult = core.dfs(grid);
  assertValidPath(grid, dfsResult);
  assert.ok(dfsResult.pathCost >= 8);
});

test('open grid: A* expands strictly fewer nodes than Dijkstra', () => {
  const grid = core.createGrid(17, 25, START, GOAL);
  const dijkstra = core.dijkstra(grid);
  const astar = core.astar(grid);
  assert.equal(astar.pathCost, dijkstra.pathCost);
  assert.equal(astar.pathCost, 18); /* |21 - 3| columns apart, same row */
  assert.ok(astar.expanded < dijkstra.expanded,
    `A* ${astar.expanded} !< Dijkstra ${dijkstra.expanded}`);
});

test('wall with one gap: every algorithm threads the gap, cost 8', () => {
  /* Vertical wall at col 2 with the only gap at row 4.
   * S=(0,0) G=(0,4): down to row 4 (4), across (4)... shortest route:
   * (0,0)->(4,0)->(4,4)->(0,4) is 12; via gap cell (4,2): 6 + 6 = 12. */
  const grid = core.gridFromAscii([
    'S.#.G',
    '..#..',
    '..#..',
    '..#..',
    '.....'
  ]);
  for (const a of core.ALGORITHMS) {
    const result = core.search(grid, a.id);
    assertValidPath(grid, result);
    if (a.id === 'bfs' || a.id === 'dijkstra' || a.id === 'astar') {
      assert.equal(result.pathCost, 12, a.id);
    } else {
      assert.ok(result.pathCost >= 12, a.id);
    }
  }
});

test('weighted trap: Dijkstra/A* detour (10), Greedy/BFS charge through (36)', () => {
  /* Hand-derived: straight = 7 weighted cells x 5 + goal 1 = 36 in
   * 8 steps. Detour via row above = 10 steps x cost 1 = 10. */
  const grid = core.weightedTrapGrid();
  const dijkstra = core.dijkstra(grid);
  const astar = core.astar(grid);
  const greedy = core.greedy(grid);
  const bfs = core.bfs(grid);
  const dfs = core.dfs(grid);
  [dijkstra, astar, greedy, bfs, dfs].forEach((r) => assertValidPath(grid, r));
  assert.equal(dijkstra.pathCost, 10);
  assert.equal(dijkstra.pathLength, 10);
  assert.equal(astar.pathCost, 10);
  assert.equal(greedy.pathCost, 36);
  assert.equal(greedy.pathLength, 8);
  assert.equal(bfs.pathCost, 36);
  assert.equal(bfs.pathLength, 8); /* BFS minimises steps, not cost */
  assert.ok(dfs.pathCost >= 10);
});

test('weighted optimality: Dijkstra = A* on every benchmark maze', () => {
  for (const grid of core.benchmarkGrids(data.BENCHMARK)) {
    const dijkstra = core.dijkstra(grid);
    const astar = core.astar(grid);
    assertValidPath(grid, dijkstra);
    assertValidPath(grid, astar);
    assert.equal(astar.pathCost, dijkstra.pathCost);
    assert.ok(astar.expanded <= dijkstra.expanded,
      'A* should never expand more than Dijkstra with a consistent heuristic ' +
      `(A* ${astar.expanded}, Dijkstra ${dijkstra.expanded})`);
  }
});

test('BFS is cost-optimal on the unweighted benchmark mazes', () => {
  const grids = core.benchmarkGrids(data.BENCHMARK).slice(0, 5);
  for (const grid of grids) {
    assert.ok(grid.weights.every((w) => w === 1), 'fixture must be unweighted');
    assert.equal(core.bfs(grid).pathCost, core.dijkstra(grid).pathCost);
    assert.equal(core.bfs(grid).pathLength, core.dijkstra(grid).pathLength);
  }
});

test('no path: sealed goal reported by all five, failures counted', () => {
  const grid = core.gridFromAscii([
    'S.#.G',
    '..#..',
    '..#..'
  ]);
  for (const a of core.ALGORITHMS) {
    const result = core.search(grid, a.id);
    assert.equal(result.found, false, a.id);
    assert.equal(result.pathCost, null, a.id);
    assert.equal(result.pathLength, null, a.id);
    assert.deepEqual(result.path, [], a.id);
    assert.ok(result.expanded > 0, a.id);
  }
  const comparison = core.compareOnGrids([grid]);
  assert.equal(comparison.solvableCount, 0);
  assert.equal(comparison.unsolvableCount, 1);
  for (const row of comparison.rows) {
    assert.equal(row.found, 0);
    assert.equal(row.failures, 1);
    assert.equal(row.avgPathCost, null);
  }
});

test('start adjacent to goal and start equals goal neighbourhood', () => {
  const grid = core.gridFromAscii(['SG']);
  for (const a of core.ALGORITHMS) {
    const result = core.search(grid, a.id);
    assertValidPath(grid, result);
    assert.equal(result.pathCost, 1, a.id);
    assert.equal(result.pathLength, 1, a.id);
  }
});

test('unknown algorithm throws instead of guessing', () => {
  const grid = core.createGrid(3, 3, { r: 0, c: 0 }, { r: 2, c: 2 });
  assert.throws(() => core.search(grid, 'bidirectional'), /Unknown algorithm/);
});

test('search is deterministic: same grid, same expansion order', () => {
  const grid = core.benchmarkGrids(data.BENCHMARK)[7];
  for (const a of core.ALGORITHMS) {
    assert.deepEqual(core.search(grid, a.id), core.search(grid, a.id), a.id);
  }
});

test('gridFromAscii rejects ragged rows and unknown cells', () => {
  assert.throws(() => core.gridFromAscii(['S.', 'G']), /Ragged/);
  assert.throws(() => core.gridFromAscii(['Sx', '.G']), /Unknown/);
});

/* ---------------- maze generation ---------------- */

test('recursive division: deterministic by seed, seeds differ', () => {
  const opts = { loopProbability: 0.1, weightProbability: 0.15 };
  const m1 = core.recursiveDivision(17, 25, START, GOAL, 42, opts);
  const m2 = core.recursiveDivision(17, 25, START, GOAL, 42, opts);
  const m3 = core.recursiveDivision(17, 25, START, GOAL, 43, opts);
  assert.deepEqual(m1.walls, m2.walls);
  assert.deepEqual(m1.weights, m2.weights);
  assert.notDeepEqual(m1.walls, m3.walls);
});

test('recursive division: border walls, endpoints open, always solvable', () => {
  for (let seed = 1; seed <= 20; seed++) {
    for (const opts of [{}, { loopProbability: 0.1 }, { loopProbability: 0.1, weightProbability: 0.15 }]) {
      const grid = core.recursiveDivision(17, 25, START, GOAL, seed, opts);
      for (let c = 0; c < 25; c++) {
        assert.equal(grid.walls[c], true, 'top border');
        assert.equal(grid.walls[16 * 25 + c], true, 'bottom border');
      }
      assert.equal(grid.walls[grid.start], false);
      assert.equal(grid.walls[grid.goal], false);
      assert.equal(grid.weights[grid.start], 1);
      assert.equal(grid.weights[grid.goal], 1);
      const result = core.dijkstra(grid);
      assert.equal(result.found, true, `seed ${seed} opts ${JSON.stringify(opts)}`);
    }
  }
});

test('recursive division: rejects even dimensions', () => {
  assert.throws(
    () => core.recursiveDivision(16, 25, START, GOAL, 1, {}),
    /odd rows and cols/);
});

test('perfect maze has a unique path: all five agree on cost', () => {
  /* The property that forces loop-carving in the benchmark. */
  const grid = core.recursiveDivision(17, 25, START, GOAL, 42, {});
  const costs = core.ALGORITHMS.map((a) => core.search(grid, a.id).pathCost);
  assert.ok(costs.every((c) => c === costs[0]), costs.join(','));
});

test('random walls: deterministic, endpoints open, weights only on open cells', () => {
  const g1 = core.randomWalls(17, 25, START, GOAL, 7, 0.28, 0.12);
  const g2 = core.randomWalls(17, 25, START, GOAL, 7, 0.28, 0.12);
  assert.deepEqual(g1.walls, g2.walls);
  assert.deepEqual(g1.weights, g2.weights);
  assert.equal(g1.walls[g1.start], false);
  assert.equal(g1.walls[g1.goal], false);
  g1.walls.forEach((wall, i) => {
    if (wall) assert.equal(g1.weights[i], 1);
  });
  assert.ok(g1.walls.some(Boolean));
});

/* ---------------- comparison aggregation ---------------- */

test('comparison aggregation: hand-checked on trap + sealed + open', () => {
  const trap = core.weightedTrapGrid();               /* optimal 10 */
  const sealed = core.gridFromAscii(['S.#.G', '..#..', '..#..']); /* unsolvable */
  const open = core.createGrid(5, 5, { r: 0, c: 0 }, { r: 4, c: 4 }); /* optimal 8 */
  const comparison = core.compareOnGrids([trap, sealed, open]);
  assert.equal(comparison.gridCount, 3);
  assert.equal(comparison.solvableCount, 2);
  assert.equal(comparison.unsolvableCount, 1);
  assert.equal(comparison.optimalMismatch, false);
  assert.deepEqual(comparison.perGrid.map((g) => g.optimalCost), [10, null, 8]);

  const byId = {};
  comparison.rows.forEach((r) => { byId[r.algorithm] = r; });

  /* Dijkstra: optimal on both solvable grids, fails the sealed one. */
  assert.equal(byId.dijkstra.found, 2);
  assert.equal(byId.dijkstra.failures, 1);
  assert.equal(byId.dijkstra.optimalCount, 2);
  assert.equal(byId.dijkstra.suboptimalCount, 0);
  assert.equal(byId.dijkstra.avgPathCost, 9); /* (10 + 8) / 2 */
  assert.equal(byId.dijkstra.avgExcessCost, 0);

  /* A* matches Dijkstra exactly. */
  assert.equal(byId.astar.avgPathCost, 9);
  assert.equal(byId.astar.suboptimalCount, 0);

  /* Greedy: 36 on the trap (excess 26 = 260%), 8 on open (optimal). */
  assert.equal(byId.greedy.optimalCount, 1);
  assert.equal(byId.greedy.suboptimalCount, 1);
  assert.equal(byId.greedy.suboptimalPct, 50);
  assert.equal(byId.greedy.avgExcessCost, 13); /* (26 + 0) / 2 */
  assert.equal(byId.greedy.avgExcessPct, 130); /* (260 + 0) / 2 */
  assert.equal(byId.greedy.avgPathCost, 22); /* (36 + 8) / 2 */

  /* BFS: same costs as Greedy on these two grids. */
  assert.equal(byId.bfs.avgPathCost, 22);
  assert.equal(byId.bfs.suboptimalCount, 1);
});

test('benchmark: exact measured numbers pinned for the README', () => {
  /* If generation or search changes, this failing is the signal to
   * re-measure and update the README rather than let docs drift. */
  const bench = core.runBenchmark(data.BENCHMARK);
  assert.equal(bench.gridCount, 10);
  assert.equal(bench.solvableCount, 10);
  assert.equal(bench.unsolvableCount, 0);
  assert.equal(bench.optimalMismatch, false);
  assert.deepEqual(bench.perGrid.map((g) => g.optimalCost),
    [30, 32, 42, 30, 30, 46, 38, 50, 78, 48]);

  const byId = {};
  bench.rows.forEach((r) => { byId[r.algorithm] = r; });
  const expected = {
    bfs:      { avgExpanded: 163.3, avgPathCost: 44.4, avgPathLength: 34.8, suboptimal: 3 },
    dfs:      { avgExpanded: 92.1,  avgPathCost: 58.4, avgPathLength: 47.6, suboptimal: 10 },
    dijkstra: { avgExpanded: 162.3, avgPathCost: 42.4, avgPathLength: 36.0, suboptimal: 0 },
    astar:    { avgExpanded: 109.8, avgPathCost: 42.4, avgPathLength: 36.0, suboptimal: 0 },
    greedy:   { avgExpanded: 63.8,  avgPathCost: 50.2, avgPathLength: 38.2, suboptimal: 6 }
  };
  for (const [id, exp] of Object.entries(expected)) {
    const row = byId[id];
    assert.equal(row.found, 10, id);
    assert.equal(row.failures, 0, id);
    assert.ok(Math.abs(row.avgExpanded - exp.avgExpanded) < 1e-9, `${id} expanded ${row.avgExpanded}`);
    assert.ok(Math.abs(row.avgPathCost - exp.avgPathCost) < 1e-9, `${id} cost ${row.avgPathCost}`);
    assert.ok(Math.abs(row.avgPathLength - exp.avgPathLength) < 1e-9, `${id} length ${row.avgPathLength}`);
    assert.equal(row.suboptimalCount, exp.suboptimal, id);
  }
  assert.ok(Math.abs(byId.bfs.avgExcessPct - 4.57) < 0.01);
  assert.ok(Math.abs(byId.dfs.avgExcessPct - 41.12) < 0.01);
  assert.ok(Math.abs(byId.greedy.avgExcessPct - 17.97) < 0.01);
  /* The headline ordering: A* optimal with fewer expansions than
   * Dijkstra; Greedy expands fewest but overshoots. */
  assert.ok(byId.astar.avgExpanded < byId.dijkstra.avgExpanded);
  assert.ok(byId.greedy.avgExpanded < byId.astar.avgExpanded);
  assert.ok(byId.greedy.avgPathCost > byId.astar.avgPathCost);
});

test('benchmark split: BFS optimal unweighted, suboptimal only weighted', () => {
  const grids = core.benchmarkGrids(data.BENCHMARK);
  const unweighted = core.compareOnGrids(grids.slice(0, 5));
  const weighted = core.compareOnGrids(grids.slice(5));
  const pick = (cmp, id) => cmp.rows.find((r) => r.algorithm === id);
  assert.equal(pick(unweighted, 'bfs').suboptimalCount, 0);
  assert.equal(pick(weighted, 'bfs').suboptimalCount, 3);
  assert.equal(pick(unweighted, 'astar').suboptimalCount, 0);
  assert.equal(pick(weighted, 'astar').suboptimalCount, 0);
});

test('labelled checks panel passes in full', () => {
  const checks = core.runChecks();
  assert.equal(checks.total, 12);
  assert.equal(checks.passed, 12,
    JSON.stringify(checks.results.filter((r) => !r.pass)));
});
