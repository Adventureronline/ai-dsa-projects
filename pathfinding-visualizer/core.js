/*
 * Pathfinding Visualizer — core logic.
 * UMD module: works in the browser (window.PathCore) and in Node
 * (module.exports), so the exact code the page runs is the code the
 * tests exercise. No dependencies, no network calls, no API keys.
 *
 * Five grid-search algorithms implemented from scratch:
 *   BFS, DFS, Dijkstra (binary heap from scratch), A* (Manhattan
 *   heuristic), and Greedy Best-First Search. Movement is
 *   4-directional (up / right / down / left, in that fixed order, so
 *   every run is deterministic). Entering a normal cell costs 1;
 *   entering a weighted-terrain cell costs WEIGHT_COST (5). The cost
 *   of a path is the sum of the costs of the cells entered — the
 *   start cell is never charged, the goal cell is charged its cost
 *   (the goal is never weighted in the UI, so normally 1).
 *
 * Optimality, stated precisely:
 *   - Dijkstra is optimal for these non-negative costs.
 *   - A* is optimal because the Manhattan heuristic is ADMISSIBLE
 *     here: with 4-directional movement every step changes the
 *     Manhattan distance by exactly 1, and the cheapest possible
 *     step costs 1 (the minimum entering cost), so h(n) never
 *     overestimates the true remaining cost. It is also consistent
 *     (|h(a) - h(b)| <= 1 <= cost(a, b) for neighbours a, b), so a
 *     node never needs re-opening once expanded.
 *   - BFS minimises the number of STEPS, so it is cost-optimal only
 *     when every cell costs 1 (unweighted grid). On weighted terrain
 *     its path can cost strictly more than optimal — measured, not
 *     hidden, in the comparison panel.
 *   - Greedy Best-First (priority = h only) and DFS make no
 *     optimality guarantee at all; the comparison measures how often
 *     and by how much they overshoot on seeded mazes.
 *
 * "Nodes expanded" means nodes removed from the frontier and
 * processed (the start and, when found, the goal included). The
 * visitedOrder array records exactly that expansion order, which is
 * what the page animates.
 *
 * Maze generation: recursive division on an odd-sized grid with
 * walls only on even rows/columns and gaps only on odd ones (the
 * classic parity construction), which guarantees the maze is
 * solvable between any two cells with odd coordinates. Random-wall
 * grids carry no such guarantee and may be unsolvable — searches
 * then report found: false honestly.
 */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    global.PathCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var WEIGHT_COST = 5;
  var MIN_STEP_COST = 1;
  /* Fixed neighbour order: up, right, down, left. Determinism of
   * every algorithm (and of DFS's particular wandering path) rests
   * on this never changing. */
  var DIRS = [[-1, 0], [0, 1], [1, 0], [0, -1]];

  var ALGORITHMS = [
    { id: 'bfs', label: 'BFS', full: 'Breadth-First Search' },
    { id: 'dfs', label: 'DFS', full: 'Depth-First Search' },
    { id: 'dijkstra', label: 'Dijkstra', full: "Dijkstra's Algorithm" },
    { id: 'astar', label: 'A*', full: 'A* Search (Manhattan heuristic)' },
    { id: 'greedy', label: 'Greedy', full: 'Greedy Best-First Search' }
  ];

  /* ---------------- Seeded RNG (mulberry32, from scratch) ---------------- */
  function mulberry32(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------------- Binary heap (from scratch) ----------------
   * Min-heap ordered by the supplied comparator (negative = a first).
   * Ties are the caller's responsibility: the search algorithms pass
   * an insertion counter as the final tie-breaker, which makes pop
   * order fully deterministic. No decrease-key: Dijkstra/A* use lazy
   * deletion (push a better entry, skip stale entries when popped),
   * the standard approach when decrease-key is not available. */
  function BinaryHeap(compare) {
    this._items = [];
    this._compare = compare || function (a, b) { return a - b; };
  }
  BinaryHeap.prototype.size = function () { return this._items.length; };
  BinaryHeap.prototype.isEmpty = function () { return this._items.length === 0; };
  BinaryHeap.prototype.peek = function () {
    return this._items.length ? this._items[0] : undefined;
  };
  BinaryHeap.prototype.push = function (item) {
    var items = this._items;
    items.push(item);
    var i = items.length - 1;
    while (i > 0) {
      var parent = (i - 1) >> 1;
      if (this._compare(items[i], items[parent]) < 0) {
        var tmp = items[i]; items[i] = items[parent]; items[parent] = tmp;
        i = parent;
      } else break;
    }
  };
  BinaryHeap.prototype.pop = function () {
    var items = this._items;
    if (!items.length) return undefined;
    var top = items[0];
    var last = items.pop();
    if (items.length) {
      items[0] = last;
      var i = 0;
      for (;;) {
        var left = 2 * i + 1, right = left + 1, smallest = i;
        if (left < items.length && this._compare(items[left], items[smallest]) < 0) smallest = left;
        if (right < items.length && this._compare(items[right], items[smallest]) < 0) smallest = right;
        if (smallest === i) break;
        var tmp = items[i]; items[i] = items[smallest]; items[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  /* ---------------- Grid model ----------------
   * grid = { rows, cols, walls: boolean[], weights: number[],
   *          start: index, goal: index }
   * Flat arrays, index = row * cols + col. weights[i] is the cost of
   * ENTERING cell i (1 normally, WEIGHT_COST on weighted terrain). */
  function idx(grid, r, c) { return r * grid.cols + c; }
  function rowOf(grid, i) { return Math.floor(i / grid.cols); }
  function colOf(grid, i) { return i % grid.cols; }

  function createGrid(rows, cols, start, goal) {
    var n = rows * cols;
    var walls = new Array(n).fill(false);
    var weights = new Array(n).fill(1);
    return {
      rows: rows, cols: cols, walls: walls, weights: weights,
      start: start.r * cols + start.c,
      goal: goal.r * cols + goal.c
    };
  }

  function cloneGrid(grid) {
    return {
      rows: grid.rows, cols: grid.cols,
      walls: grid.walls.slice(), weights: grid.weights.slice(),
      start: grid.start, goal: grid.goal
    };
  }

  /* Build a grid from ASCII rows for tests / presets:
   *   '#' wall   '.' empty (cost 1)   '5' weighted (cost 5)
   *   'S' start  'G' goal            (both cost 1)          */
  function gridFromAscii(lines) {
    var rows = lines.length;
    var cols = lines[0].length;
    var grid = createGrid(rows, cols, { r: 0, c: 0 }, { r: rows - 1, c: cols - 1 });
    for (var r = 0; r < rows; r++) {
      if (lines[r].length !== cols) throw new Error('Ragged ASCII grid row ' + r);
      for (var c = 0; c < cols; c++) {
        var ch = lines[r][c];
        var i = idx(grid, r, c);
        if (ch === '#') grid.walls[i] = true;
        else if (ch === '5') grid.weights[i] = WEIGHT_COST;
        else if (ch === 'S') grid.start = i;
        else if (ch === 'G') grid.goal = i;
        else if (ch !== '.') throw new Error('Unknown ASCII grid cell: ' + ch);
      }
    }
    grid.walls[grid.start] = false;
    grid.walls[grid.goal] = false;
    return grid;
  }

  function neighbours(grid, i) {
    var r = rowOf(grid, i), c = colOf(grid, i);
    var out = [];
    for (var d = 0; d < DIRS.length; d++) {
      var nr = r + DIRS[d][0], nc = c + DIRS[d][1];
      if (nr < 0 || nr >= grid.rows || nc < 0 || nc >= grid.cols) continue;
      var ni = nr * grid.cols + nc;
      if (!grid.walls[ni]) out.push(ni);
    }
    return out;
  }

  function manhattan(grid, a, b) {
    return Math.abs(rowOf(grid, a) - rowOf(grid, b)) +
           Math.abs(colOf(grid, a) - colOf(grid, b));
  }

  /* True weighted cost of a path (sum of entering costs, start free). */
  function pathCost(grid, path) {
    var cost = 0;
    for (var i = 1; i < path.length; i++) cost += grid.weights[path[i]];
    return cost;
  }

  function reconstruct(parent, goal) {
    var path = [];
    var cur = goal;
    while (cur !== -1 && cur !== undefined) {
      path.push(cur);
      cur = parent[cur];
    }
    path.reverse();
    return path;
  }

  function makeResult(grid, algorithm, found, visitedOrder, path) {
    return {
      algorithm: algorithm,
      found: found,
      visitedOrder: visitedOrder,
      expanded: visitedOrder.length,
      path: found ? path : [],
      pathLength: found ? path.length - 1 : null, /* steps */
      pathCells: found ? path.length : null,
      pathCost: found ? pathCost(grid, path) : null
    };
  }

  /* ---------------- The five searches ---------------- */

  /* BFS: FIFO queue (array + head pointer, O(1) dequeue). Marks cells
   * seen on enqueue so each cell is queued once. Ignores weights —
   * minimises steps, hence cost-optimal only on unweighted grids. */
  function bfs(grid) {
    var n = grid.rows * grid.cols;
    var seen = new Array(n).fill(false);
    var parent = new Array(n).fill(-1);
    var visitedOrder = [];
    var queue = [grid.start];
    var head = 0;
    seen[grid.start] = true;
    var found = false;
    while (head < queue.length) {
      var cur = queue[head++];
      visitedOrder.push(cur);
      if (cur === grid.goal) { found = true; break; }
      var ns = neighbours(grid, cur);
      for (var k = 0; k < ns.length; k++) {
        if (!seen[ns[k]]) {
          seen[ns[k]] = true;
          parent[ns[k]] = cur;
          queue.push(ns[k]);
        }
      }
    }
    return makeResult(grid, 'bfs', found, visitedOrder,
      found ? reconstruct(parent, grid.goal) : []);
  }

  /* DFS: explicit stack (no recursion-depth risk). Neighbours are
   * pushed in reverse order so the first neighbour in DIRS order is
   * explored first, mirroring recursive DFS. Marks seen on push;
   * the parent is whoever discovered the cell first. No optimality
   * guarantee of any kind — it finds A path, often a long one. */
  function dfs(grid) {
    var n = grid.rows * grid.cols;
    var seen = new Array(n).fill(false);
    var parent = new Array(n).fill(-1);
    var visitedOrder = [];
    var stack = [grid.start];
    seen[grid.start] = true;
    var found = false;
    while (stack.length) {
      var cur = stack.pop();
      visitedOrder.push(cur);
      if (cur === grid.goal) { found = true; break; }
      var ns = neighbours(grid, cur);
      for (var k = ns.length - 1; k >= 0; k--) {
        if (!seen[ns[k]]) {
          seen[ns[k]] = true;
          parent[ns[k]] = cur;
          stack.push(ns[k]);
        }
      }
    }
    return makeResult(grid, 'dfs', found, visitedOrder,
      found ? reconstruct(parent, grid.goal) : []);
  }

  /* Shared best-first engine for Dijkstra / A* / Greedy. The three
   * differ ONLY in the priority function:
   *   Dijkstra: priority = g        (cost so far)
   *   A*:       priority = g + h    (cost so far + heuristic)
   *   Greedy:   priority = h        (heuristic only)
   * g is always tracked so the reported path cost is the true
   * weighted cost even for Greedy. Lazy deletion: an entry whose g
   * no longer matches the best known g is stale and skipped.
   * For Greedy, a cell keeps its FIRST parent (discovery order):
   * re-parenting on a lower g would turn it into a variant of A*
   * and hide exactly the suboptimality this project measures. */
  function bestFirst(grid, algorithm) {
    var n = grid.rows * grid.cols;
    var gScore = new Array(n).fill(Infinity);
    var parent = new Array(n).fill(-1);
    var closed = new Array(n).fill(false);
    var visitedOrder = [];
    var counter = 0;

    function priority(node, g) {
      if (algorithm === 'dijkstra') return g;
      var h = manhattan(grid, node, grid.goal) * MIN_STEP_COST;
      if (algorithm === 'astar') return g + h;
      return h; /* greedy */
    }

    var heap = new BinaryHeap(function (a, b) {
      if (a.priority !== b.priority) return a.priority - b.priority;
      /* Tie-break: prefer larger g (deeper node, closer to goal) for
       * A*, then insertion order. Deterministic either way. */
      if (a.g !== b.g) return b.g - a.g;
      return a.counter - b.counter;
    });

    gScore[grid.start] = 0;
    heap.push({ node: grid.start, g: 0, priority: priority(grid.start, 0), counter: counter++ });
    var found = false;

    while (!heap.isEmpty()) {
      var entry = heap.pop();
      var cur = entry.node;
      if (closed[cur]) continue;
      if (entry.g !== gScore[cur]) continue; /* stale lazy-deletion entry */
      closed[cur] = true;
      visitedOrder.push(cur);
      if (cur === grid.goal) { found = true; break; }
      var ns = neighbours(grid, cur);
      for (var k = 0; k < ns.length; k++) {
        var ni = ns[k];
        if (closed[ni]) continue;
        var tentativeG = gScore[cur] + grid.weights[ni];
        var improves = algorithm === 'greedy'
          ? gScore[ni] === Infinity /* first discovery wins */
          : tentativeG < gScore[ni];
        if (improves) {
          gScore[ni] = tentativeG;
          parent[ni] = cur;
          heap.push({
            node: ni, g: tentativeG,
            priority: priority(ni, tentativeG), counter: counter++
          });
        }
      }
    }
    return makeResult(grid, algorithm, found, visitedOrder,
      found ? reconstruct(parent, grid.goal) : []);
  }

  function dijkstra(grid) { return bestFirst(grid, 'dijkstra'); }
  function astar(grid) { return bestFirst(grid, 'astar'); }
  function greedy(grid) { return bestFirst(grid, 'greedy'); }

  var SEARCH = { bfs: bfs, dfs: dfs, dijkstra: dijkstra, astar: astar, greedy: greedy };

  function search(grid, algorithm) {
    var fn = SEARCH[algorithm];
    if (!fn) throw new Error('Unknown algorithm: ' + algorithm);
    return fn(grid);
  }

  /* ---------------- Maze / terrain generation ---------------- */

  /* Recursive division. Requires odd rows/cols for the parity
   * guarantee (walls on even lines, gaps on odd lines); start and
   * goal should sit on odd coordinates. Border cells become walls.
   * options: { loopProbability, weightProbability } — carve loops
   * (remove that fraction of interior walls, seeded) and/or sprinkle
   * weighted terrain on open cells. One RNG stream drives division,
   * then loop-carving, then weights, so a seed + options pair fully
   * determines the grid. */
  function recursiveDivision(rows, cols, start, goal, seed, options) {
    options = options || {};
    if (rows % 2 === 0 || cols % 2 === 0) {
      throw new Error('Recursive division needs odd rows and cols, got ' + rows + 'x' + cols);
    }
    var grid = createGrid(rows, cols, start, goal);
    var rng = mulberry32(seed);
    var r, c;
    for (c = 0; c < cols; c++) { grid.walls[idx(grid, 0, c)] = true; grid.walls[idx(grid, rows - 1, c)] = true; }
    for (r = 0; r < rows; r++) { grid.walls[idx(grid, r, 0)] = true; grid.walls[idx(grid, r, cols - 1)] = true; }

    function divide(r1, r2, c1, c2) {
      var height = r2 - r1 + 1;
      var width = c2 - c1 + 1;
      if (height < 3 && width < 3) return;
      var vertical;
      if (width > height) vertical = true;
      else if (height > width) vertical = false;
      else vertical = rng() < 0.5;
      if (vertical && width >= 3) {
        /* Wall column: even, strictly inside (c1, c2). */
        var choices = [];
        for (var wc = c1 + 1; wc <= c2 - 1; wc += 2) choices.push(wc);
        var wallCol = choices[Math.floor(rng() * choices.length)];
        /* Gap row: odd, within [r1, r2]. */
        var gapChoices = [];
        for (var gr = r1; gr <= r2; gr += 2) gapChoices.push(gr);
        var gapRow = gapChoices[Math.floor(rng() * gapChoices.length)];
        for (var rr = r1; rr <= r2; rr++) {
          if (rr !== gapRow) grid.walls[idx(grid, rr, wallCol)] = true;
        }
        divide(r1, r2, c1, wallCol - 1);
        divide(r1, r2, wallCol + 1, c2);
      } else if (!vertical && height >= 3) {
        var rowChoices = [];
        for (var wr = r1 + 1; wr <= r2 - 1; wr += 2) rowChoices.push(wr);
        var wallRow = rowChoices[Math.floor(rng() * rowChoices.length)];
        var gapColChoices = [];
        for (var gc = c1; gc <= c2; gc += 2) gapColChoices.push(gc);
        var gapCol = gapColChoices[Math.floor(rng() * gapColChoices.length)];
        for (var cc = c1; cc <= c2; cc++) {
          if (cc !== gapCol) grid.walls[idx(grid, wallRow, cc)] = true;
        }
        divide(r1, wallRow - 1, c1, c2);
        divide(wallRow + 1, r2, c1, c2);
      }
    }
    divide(1, rows - 2, 1, cols - 2);

    grid.walls[grid.start] = false;
    grid.walls[grid.goal] = false;
    if (options.loopProbability && options.loopProbability > 0) {
      for (r = 1; r < rows - 1; r++) {
        for (c = 1; c < cols - 1; c++) {
          var li = idx(grid, r, c);
          if (grid.walls[li] && rng() < options.loopProbability) {
            grid.walls[li] = false;
          }
        }
      }
    }
    if (options.weightProbability && options.weightProbability > 0) {
      sprinkleWeights(grid, rng, options.weightProbability);
    }
    return grid;
  }

  /* Seeded weighted terrain on open cells (never start/goal). */
  function sprinkleWeights(grid, rng, probability) {
    for (var i = 0; i < grid.walls.length; i++) {
      if (grid.walls[i] || i === grid.start || i === grid.goal) continue;
      if (rng() < probability) grid.weights[i] = WEIGHT_COST;
    }
  }

  /* Random walls (and optionally weights). NO solvability guarantee:
   * the goal may be sealed off, and searches will report that. */
  function randomWalls(rows, cols, start, goal, seed, wallProbability, weightProbability) {
    var grid = createGrid(rows, cols, start, goal);
    var rng = mulberry32(seed);
    for (var i = 0; i < grid.walls.length; i++) {
      if (i === grid.start || i === grid.goal) continue;
      if (rng() < wallProbability) grid.walls[i] = true;
    }
    if (weightProbability && weightProbability > 0) {
      sprinkleWeights(grid, rng, weightProbability);
    }
    return grid;
  }

  /* ---------------- Comparison ----------------
   * Runs all five algorithms on each grid. The optimal cost per grid
   * is Dijkstra's, cross-checked against A*: if the two ever
   * disagree, optimalMismatch is set (it would mean a bug — the
   * tests assert it never happens on the benchmark). Averages:
   * expanded over ALL runs; path cost/length over FOUND runs only;
   * excess over found runs on solvable grids. Failures (no path
   * found) are counted, never silently dropped. */
  function compareOnGrids(grids) {
    var perAlgorithm = {};
    ALGORITHMS.forEach(function (a) {
      perAlgorithm[a.id] = {
        algorithm: a.id, label: a.label, runs: 0, found: 0, failures: 0,
        expandedTotal: 0, costTotal: 0, lengthTotal: 0,
        optimalCount: 0, suboptimalCount: 0,
        excessTotal: 0, excessPctTotal: 0
      };
    });
    var solvable = 0;
    var optimalMismatch = false;
    var perGrid = [];

    grids.forEach(function (grid, gi) {
      var results = {};
      ALGORITHMS.forEach(function (a) { results[a.id] = search(grid, a.id); });
      var optimal = results.dijkstra.found ? results.dijkstra.pathCost : null;
      if (results.astar.found !== results.dijkstra.found ||
          (optimal !== null && results.astar.pathCost !== optimal)) {
        optimalMismatch = true;
      }
      if (optimal !== null) solvable++;
      perGrid.push({ gridIndex: gi, optimalCost: optimal, results: results });

      ALGORITHMS.forEach(function (a) {
        var res = results[a.id];
        var agg = perAlgorithm[a.id];
        agg.runs++;
        agg.expandedTotal += res.expanded;
        if (res.found) {
          agg.found++;
          agg.costTotal += res.pathCost;
          agg.lengthTotal += res.pathLength;
          if (optimal !== null) {
            var excess = res.pathCost - optimal;
            agg.excessTotal += excess;
            agg.excessPctTotal += optimal > 0 ? (excess / optimal) * 100 : 0;
            if (excess === 0) agg.optimalCount++;
            else agg.suboptimalCount++;
          }
        } else {
          agg.failures++;
        }
      });
    });

    var rows = ALGORITHMS.map(function (a) {
      var agg = perAlgorithm[a.id];
      var judged = agg.optimalCount + agg.suboptimalCount;
      return {
        algorithm: agg.algorithm,
        label: agg.label,
        runs: agg.runs,
        found: agg.found,
        failures: agg.failures,
        avgExpanded: agg.runs ? agg.expandedTotal / agg.runs : 0,
        avgPathCost: agg.found ? agg.costTotal / agg.found : null,
        avgPathLength: agg.found ? agg.lengthTotal / agg.found : null,
        optimalCount: agg.optimalCount,
        suboptimalCount: agg.suboptimalCount,
        suboptimalPct: judged ? (agg.suboptimalCount / judged) * 100 : 0,
        avgExcessCost: judged ? agg.excessTotal / judged : 0,
        avgExcessPct: judged ? agg.excessPctTotal / judged : 0
      };
    });

    return {
      rows: rows,
      gridCount: grids.length,
      solvableCount: solvable,
      unsolvableCount: grids.length - solvable,
      optimalMismatch: optimalMismatch,
      perGrid: perGrid
    };
  }

  /* Build the seeded benchmark grids from a config (see data.js):
   * { rows, cols, start, goal,
   *   mazes: [{seed, loopProbability, weightProbability}] } */
  function benchmarkGrids(config) {
    return config.mazes.map(function (m) {
      return recursiveDivision(
        config.rows, config.cols, config.start, config.goal, m.seed, {
          loopProbability: m.loopProbability || 0,
          weightProbability: m.weightProbability || 0
        });
    });
  }

  function runBenchmark(config) {
    return compareOnGrids(benchmarkGrids(config));
  }

  /* The constructed "weighted trap": a straight corridor of cost-5
   * cells between start and goal, with cost-1 detours above/below.
   * Greedy and BFS charge straight through (cost 36); the optimal
   * detour costs 10. Hand-derived in the tests. */
  function weightedTrapGrid() {
    return gridFromAscii([
      '.........',
      '.........',
      'S5555555G',
      '.........',
      '.........'
    ]);
  }

  /* Labelled checks with hand-derived expectations, run live on the
   * page. Failures are listed, not hidden. */
  function runChecks() {
    var results = [];
    function check(id, label, expected, actual) {
      results.push({
        id: id, label: label,
        expected: String(expected), actual: String(actual),
        pass: String(expected) === String(actual)
      });
    }

    /* Open 5x5, start (0,0) goal (4,4): Manhattan distance 8, so the
     * optimal cost/length is exactly 8 for BFS, Dijkstra and A*. */
    var open = createGrid(5, 5, { r: 0, c: 0 }, { r: 4, c: 4 });
    check('open-bfs', 'Open 5×5: BFS path cost = Manhattan distance',
      '8', bfs(open).pathCost);
    check('open-dijkstra', 'Open 5×5: Dijkstra path cost',
      '8', dijkstra(open).pathCost);
    check('open-astar', 'Open 5×5: A* path cost',
      '8', astar(open).pathCost);
    check('open-astar-expands-less',
      'Open 5×5: A* expands fewer nodes than Dijkstra',
      'yes', astar(open).expanded < dijkstra(open).expanded ? 'yes' : 'no');

    /* Weighted trap (see above): optimal detour = 10 steps × cost 1.
     * Straight through = 7×5 + 1 = 36 in 8 steps. */
    var trap = weightedTrapGrid();
    check('trap-dijkstra', 'Weighted trap: Dijkstra detours, cost',
      '10', dijkstra(trap).pathCost);
    check('trap-astar', 'Weighted trap: A* matches Dijkstra, cost',
      '10', astar(trap).pathCost);
    check('trap-greedy', 'Weighted trap: Greedy charges through, cost',
      '36', greedy(trap).pathCost);
    check('trap-bfs', 'Weighted trap: BFS minimises steps (8), cost',
      '36', bfs(trap).pathCost);

    /* Sealed goal: a full wall column means no path for anyone. */
    var sealed = gridFromAscii([
      'S.#.G',
      '..#..',
      '..#..'
    ]);
    check('sealed', 'Sealed goal: all five report no path',
      '0 found',
      ALGORITHMS.filter(function (a) { return search(sealed, a.id).found; }).length + ' found');

    /* Heap sanity: pops come out in sorted order. */
    var heap = new BinaryHeap();
    [7, 3, 9, 1, 3, 8].forEach(function (v) { heap.push(v); });
    var popped = [];
    while (!heap.isEmpty()) popped.push(heap.pop());
    check('heap-order', 'Binary heap pops in sorted order',
      '1,3,3,7,8,9', popped.join(','));

    /* Recursive division: same seed, same maze; and solvable. */
    var m1 = recursiveDivision(17, 25, { r: 7, c: 3 }, { r: 7, c: 21 }, 42, {});
    var m2 = recursiveDivision(17, 25, { r: 7, c: 3 }, { r: 7, c: 21 }, 42, {});
    check('maze-deterministic', 'Recursive division: seed 42 twice = identical maze',
      'identical',
      m1.walls.join(',') === m2.walls.join(',') ? 'identical' : 'DIFFERS');
    check('maze-solvable', 'Recursive division seed 42: Dijkstra finds a path',
      'found', dijkstra(m1).found ? 'found' : 'NOT FOUND');

    return {
      results: results,
      passed: results.filter(function (r) { return r.pass; }).length,
      total: results.length
    };
  }

  return {
    WEIGHT_COST: WEIGHT_COST,
    MIN_STEP_COST: MIN_STEP_COST,
    ALGORITHMS: ALGORITHMS,
    mulberry32: mulberry32,
    BinaryHeap: BinaryHeap,
    createGrid: createGrid,
    cloneGrid: cloneGrid,
    gridFromAscii: gridFromAscii,
    idx: idx,
    rowOf: rowOf,
    colOf: colOf,
    neighbours: neighbours,
    manhattan: manhattan,
    pathCost: pathCost,
    search: search,
    bfs: bfs,
    dfs: dfs,
    dijkstra: dijkstra,
    astar: astar,
    greedy: greedy,
    recursiveDivision: recursiveDivision,
    randomWalls: randomWalls,
    sprinkleWeights: sprinkleWeights,
    compareOnGrids: compareOnGrids,
    benchmarkGrids: benchmarkGrids,
    runBenchmark: runBenchmark,
    weightedTrapGrid: weightedTrapGrid,
    runChecks: runChecks
  };
});
