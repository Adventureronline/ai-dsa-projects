/*
 * Pathfinding Visualizer — page wiring.
 * All search/maze logic lives in core.js (window.PathCore); shared
 * config in data.js (window.PathData). Dynamic text is rendered with
 * textContent / createElement only — no HTML string injection.
 *
 * The search itself is computed instantly by core.js; the animation
 * replays the recorded expansion order (visitedOrder) and then the
 * final path, which the page labels honestly.
 */
(function () {
  'use strict';

  var Core = window.PathCore;
  var Data = window.PathData;

  var els = {};
  [
    'grid', 'algorithm-select', 'speed-slider', 'speed-value',
    'run-btn', 'pause-btn', 'step-btn', 'instant-btn', 'clear-path-btn',
    'grid-status', 'run-stats', 'maze-type', 'seed-input',
    'generate-btn', 'trap-btn', 'reset-btn',
    'compare-current-btn', 'current-table', 'current-note',
    'benchmark-btn', 'benchmark-table', 'benchmark-note',
    'checks-summary', 'checks-table'
  ].forEach(function (id) { els[id] = document.getElementById(id); });

  var ALGO_LABEL = {};
  Core.ALGORITHMS.forEach(function (a) { ALGO_LABEL[a.id] = a.full; });

  /* Cells revealed per animation tick, indexed by speed 1..10. */
  var SPEED_BATCH = [1, 2, 3, 5, 8, 12, 20, 35, 60, 120];

  var state = {
    grid: null,
    cells: [],
    tool: 'wall',
    dragging: false,
    result: null,       /* last computed search result */
    optimalCost: null,  /* Dijkstra cost on the same grid */
    visitedShown: 0,
    pathShown: 0,
    timer: null,
    playing: false
  };

  /* ---------- small DOM helpers (textContent only) ---------- */
  function el(tag, text) {
    var node = document.createElement(tag);
    if (text != null) node.textContent = text;
    return node;
  }
  function fmt(n, digits) {
    if (n == null || !isFinite(n)) return '—';
    return n.toFixed(digits == null ? 0 : digits);
  }
  function setStatus(text) { els['grid-status'].textContent = text; }

  /* ---------- grid rendering ---------- */
  function buildCells() {
    var grid = state.grid;
    els.grid.textContent = '';
    els.grid.style.gridTemplateColumns = 'repeat(' + grid.cols + ', 1fr)';
    state.cells = [];
    for (var i = 0; i < grid.rows * grid.cols; i++) {
      var cell = el('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.dataset.index = String(i);
      cell.setAttribute('role', 'gridcell');
      els.grid.appendChild(cell);
      state.cells.push(cell);
      paintCell(i);
    }
  }

  function paintCell(i) {
    var grid = state.grid;
    var cell = state.cells[i];
    var classes = ['cell'];
    var label = '';
    if (grid.walls[i]) classes.push('wall');
    else if (grid.weights[i] === Core.WEIGHT_COST) { classes.push('weight'); label = '5'; }
    if (state.visitedSet && state.visitedSet.has(i)) classes.push('visited');
    if (state.pathSet && state.pathSet.has(i)) classes.push('path');
    if (i === grid.start) { classes.push('start'); label = 'S'; }
    if (i === grid.goal) { classes.push('goal'); label = 'G'; }
    cell.className = classes.join(' ');
    cell.textContent = label;
    var r = Core.rowOf(grid, i), c = Core.colOf(grid, i);
    var kind = grid.walls[i] ? 'wall'
      : i === grid.start ? 'start'
      : i === grid.goal ? 'goal'
      : grid.weights[i] === Core.WEIGHT_COST ? 'weighted terrain, cost 5'
      : 'empty, cost 1';
    cell.setAttribute('aria-label', 'Row ' + (r + 1) + ', column ' + (c + 1) + ': ' + kind);
  }

  function paintAll() {
    for (var i = 0; i < state.cells.length; i++) paintCell(i);
  }

  function clearOverlay() {
    stopAnimation();
    state.result = null;
    state.optimalCost = null;
    state.visitedShown = 0;
    state.pathShown = 0;
    state.visitedSet = new Set();
    state.pathSet = new Set();
    paintAll();
  }

  function setGrid(grid, description) {
    state.grid = grid;
    state.visitedSet = new Set();
    state.pathSet = new Set();
    state.result = null;
    state.optimalCost = null;
    state.visitedShown = 0;
    state.pathShown = 0;
    stopAnimation();
    buildCells();
    els['run-stats'].textContent = '';
    setStatus(description);
    runCurrentComparison();
  }

  /* ---------- editing ---------- */
  function applyTool(i) {
    var grid = state.grid;
    if (i == null || i < 0 || i >= grid.rows * grid.cols) return;
    var changed = false;
    if (state.tool === 'start') {
      if (i === grid.goal || i === grid.start) return;
      var oldStart = grid.start;
      grid.start = i;
      grid.walls[i] = false;
      grid.weights[i] = 1;
      paintCell(oldStart);
      changed = true;
    } else if (state.tool === 'goal') {
      if (i === grid.start || i === grid.goal) return;
      var oldGoal = grid.goal;
      grid.goal = i;
      grid.walls[i] = false;
      grid.weights[i] = 1;
      paintCell(oldGoal);
      changed = true;
    } else if (i === grid.start || i === grid.goal) {
      return; /* endpoints cannot be walled / weighted / erased */
    } else if (state.tool === 'wall') {
      if (!grid.walls[i]) { grid.walls[i] = true; grid.weights[i] = 1; changed = true; }
    } else if (state.tool === 'weight') {
      if (grid.walls[i] || grid.weights[i] !== Core.WEIGHT_COST) {
        grid.walls[i] = false;
        grid.weights[i] = Core.WEIGHT_COST;
        changed = true;
      }
    } else if (state.tool === 'erase') {
      if (grid.walls[i] || grid.weights[i] !== 1) {
        grid.walls[i] = false;
        grid.weights[i] = 1;
        changed = true;
      }
    }
    if (changed) {
      if (state.result) clearOverlay();
      paintCell(i);
      setStatus('Grid edited. Press Run, Step, or Instant — or re-run the ' +
        'all-five comparison below.');
    }
  }

  function cellIndexFromEvent(event) {
    var target = document.elementFromPoint(event.clientX, event.clientY);
    if (!target || !target.classList || !target.classList.contains('cell')) return null;
    return parseInt(target.dataset.index, 10);
  }

  els.grid.addEventListener('pointerdown', function (event) {
    event.preventDefault();
    state.dragging = true;
    applyTool(cellIndexFromEvent(event));
  });
  els.grid.addEventListener('pointermove', function (event) {
    if (!state.dragging) return;
    event.preventDefault();
    applyTool(cellIndexFromEvent(event));
  });
  window.addEventListener('pointerup', function () { state.dragging = false; });

  document.querySelectorAll('.tool-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.tool = btn.dataset.tool;
      document.querySelectorAll('.tool-btn').forEach(function (b) {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
    });
  });

  /* ---------- search + animation ---------- */
  function computeResult() {
    var algorithm = els['algorithm-select'].value;
    state.result = Core.search(state.grid, algorithm);
    var dijkstra = Core.dijkstra(state.grid);
    state.optimalCost = dijkstra.found ? dijkstra.pathCost : null;
    state.visitedShown = 0;
    state.pathShown = 0;
    state.visitedSet = new Set();
    state.pathSet = new Set();
    paintAll();
    return state.result;
  }

  function animationDone() {
    return state.result &&
      state.visitedShown >= state.result.visitedOrder.length &&
      state.pathShown >= state.result.path.length;
  }

  /* Reveal the next n cells: expansion order first, then the path. */
  function advance(n) {
    var result = state.result;
    if (!result) return;
    var remaining = n;
    while (remaining > 0 && state.visitedShown < result.visitedOrder.length) {
      var vi = result.visitedOrder[state.visitedShown++];
      state.visitedSet.add(vi);
      paintCell(vi);
      remaining--;
    }
    while (remaining > 0 && state.pathShown < result.path.length) {
      var pi = result.path[state.pathShown++];
      state.pathSet.add(pi);
      paintCell(pi);
      remaining--;
    }
    if (animationDone()) {
      stopAnimation();
      showRunStats();
    } else {
      setStatus(ALGO_LABEL[result.algorithm] + ': expanded ' +
        state.visitedShown + ' / ' + result.expanded + ' nodes…');
    }
  }

  function startAnimation() {
    stopAnimation();
    state.playing = true;
    els['pause-btn'].disabled = false;
    els['pause-btn'].textContent = 'Pause';
    state.timer = window.setInterval(function () {
      var speed = parseInt(els['speed-slider'].value, 10) || 6;
      advance(SPEED_BATCH[speed - 1]);
    }, 30);
  }

  function stopAnimation() {
    if (state.timer) window.clearInterval(state.timer);
    state.timer = null;
    state.playing = false;
    els['pause-btn'].disabled = true;
    els['pause-btn'].textContent = 'Pause';
  }

  function showRunStats() {
    var result = state.result;
    var stats = els['run-stats'];
    stats.textContent = '';
    var excess = result.found && state.optimalCost != null
      ? result.pathCost - state.optimalCost : null;
    var items = [
      ['Algorithm', ALGO_LABEL[result.algorithm]],
      ['Result', result.found ? 'Path found' : 'No path'],
      ['Nodes expanded', String(result.expanded)],
      ['Path steps', result.found ? String(result.pathLength) : '—'],
      ['Path cost', result.found ? String(result.pathCost) : '—'],
      ['Optimal cost (Dijkstra)', state.optimalCost == null ? 'no path exists' : String(state.optimalCost)],
      ['Excess vs optimal', excess == null ? '—'
        : excess === 0 ? '0 (optimal)'
        : '+' + excess + ' (' + fmt((excess / state.optimalCost) * 100, 1) + '% over)']
    ];
    items.forEach(function (pair) {
      var box = el('div');
      box.className = 'stat';
      box.appendChild(el('dt', pair[0]));
      box.appendChild(el('dd', pair[1]));
      stats.appendChild(box);
    });
    setStatus(result.found
      ? ALGO_LABEL[result.algorithm] + ' found a path: ' + result.pathLength +
        ' steps, cost ' + result.pathCost + ', after expanding ' +
        result.expanded + ' nodes.' +
        (excess === 0 ? ' That is optimal.' :
          ' Optimal is ' + state.optimalCost + ' — this path costs ' + excess + ' more.')
      : ALGO_LABEL[result.algorithm] + ' expanded ' + result.expanded +
        ' nodes and found no path — the goal is sealed off.');
  }

  els['run-btn'].addEventListener('click', function () {
    computeResult();
    els['run-stats'].textContent = '';
    startAnimation();
  });
  els['pause-btn'].addEventListener('click', function () {
    if (state.playing) {
      stopAnimation();
      els['pause-btn'].disabled = false;
      els['pause-btn'].textContent = 'Resume';
      setStatus('Paused at ' + state.visitedShown + ' / ' +
        (state.result ? state.result.expanded : 0) + ' expanded nodes.');
    } else if (state.result && !animationDone()) {
      startAnimation();
    }
  });
  els['step-btn'].addEventListener('click', function () {
    stopAnimation();
    if (!state.result || animationDone()) {
      computeResult();
      els['run-stats'].textContent = '';
    }
    advance(10);
  });
  els['instant-btn'].addEventListener('click', function () {
    stopAnimation();
    computeResult();
    advance(Infinity);
  });
  els['clear-path-btn'].addEventListener('click', function () {
    clearOverlay();
    els['run-stats'].textContent = '';
    setStatus('Overlay cleared. The grid itself is unchanged.');
  });
  els['speed-slider'].addEventListener('input', function () {
    els['speed-value'].textContent = els['speed-slider'].value;
  });
  els['algorithm-select'].addEventListener('change', function () {
    if (state.result) clearOverlay();
    setStatus(ALGO_LABEL[els['algorithm-select'].value] + ' selected. Press Run.');
  });

  /* ---------- generation ---------- */
  function currentSeed() {
    var seed = parseInt(els['seed-input'].value, 10);
    return isNaN(seed) ? 42 : seed;
  }

  function generate() {
    var type = els['maze-type'].value;
    var seed = currentSeed();
    var g = Data.GRID;
    var gen = Data.GENERATION;
    if (type === 'division-loops') {
      setGrid(
        Core.recursiveDivision(g.rows, g.cols, g.start, g.goal, seed, {
          loopProbability: gen.mazeLoopProbability,
          weightProbability: gen.mazeWeightProbability
        }),
        'Recursive-division maze with loops + weighted terrain, seed ' + seed +
        '. Guaranteed solvable. Press Run.');
    } else if (type === 'division-perfect') {
      setGrid(
        Core.recursiveDivision(g.rows, g.cols, g.start, g.goal, seed, {}),
        'Perfect recursive-division maze, seed ' + seed +
        ' — exactly one path exists, so all five algorithms return it. ' +
        'Compare their expanded counts instead. Press Run.');
    } else if (type === 'random-walls') {
      setGrid(
        Core.randomWalls(g.rows, g.cols, g.start, g.goal, seed,
          gen.randomWallProbability, 0),
        'Random walls (28%), seed ' + seed +
        '. Not guaranteed solvable — if the goal is sealed, the search says so.');
    } else if (type === 'random-weighted') {
      setGrid(
        Core.randomWalls(g.rows, g.cols, g.start, g.goal, seed,
          gen.randomWallProbability, gen.randomWeightProbability),
        'Random walls + weighted terrain, seed ' + seed +
        '. Not guaranteed solvable.');
    } else {
      setGrid(
        Core.createGrid(g.rows, g.cols, g.start, g.goal),
        'Empty grid. Draw walls and weighted terrain, then press Run.');
    }
  }

  els['generate-btn'].addEventListener('click', generate);
  els['trap-btn'].addEventListener('click', function () {
    setGrid(Core.weightedTrapGrid(),
      'Weighted trap loaded: straight through the cost-5 corridor costs 36; ' +
      'the cost-1 detour costs 10. Try Greedy, then A*.');
  });
  els['reset-btn'].addEventListener('click', function () {
    els['maze-type'].value = 'division-loops';
    els['seed-input'].value = String(Data.DEFAULT_MAZE.seed);
    setGrid(defaultGrid(), defaultDescription());
  });

  function defaultGrid() {
    var g = Data.GRID;
    return Core.recursiveDivision(g.rows, g.cols, g.start, g.goal,
      Data.DEFAULT_MAZE.seed, {
        loopProbability: Data.DEFAULT_MAZE.loopProbability,
        weightProbability: Data.DEFAULT_MAZE.weightProbability
      });
  }
  function defaultDescription() {
    return 'Default maze: recursive division + loops + weighted terrain, seed ' +
      Data.DEFAULT_MAZE.seed + '. Pick an algorithm and press Run, or edit the grid.';
  }

  /* ---------- comparison tables ---------- */
  function fillTable(table, rowsCells) {
    var tbody = table.querySelector('tbody');
    tbody.textContent = '';
    rowsCells.forEach(function (cells) {
      var tr = el('tr');
      cells.forEach(function (text, idx) {
        var td = el(idx === 0 ? 'th' : 'td', text);
        if (idx === 0) td.setAttribute('scope', 'row');
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  function runCurrentComparison() {
    var comparison = Core.compareOnGrids([state.grid]);
    var optimal = comparison.perGrid[0].optimalCost;
    fillTable(els['current-table'], comparison.rows.map(function (row) {
      return [
        row.label,
        row.found ? 'yes' : 'no path',
        fmt(row.avgExpanded),
        row.found ? fmt(row.avgPathLength) : '—',
        row.found ? fmt(row.avgPathCost) : '—',
        !row.found || optimal == null ? '—'
          : row.avgExcessCost === 0 ? '0 (optimal)'
          : '+' + fmt(row.avgExcessCost) + ' (' + fmt(row.avgExcessPct, 1) + '% over)'
      ];
    }));
    els['current-note'].textContent = comparison.optimalMismatch
      ? 'WARNING: Dijkstra and A* disagree on the optimal cost — that is a bug.'
      : optimal == null
        ? 'No path exists on the current grid; all five correctly report failure.'
        : 'Optimal cost on the current grid: ' + optimal +
          ' (Dijkstra, cross-checked — A* agrees).';
  }

  els['compare-current-btn'].addEventListener('click', runCurrentComparison);

  function runBenchmark() {
    var bench = Core.runBenchmark(Data.BENCHMARK);
    fillTable(els['benchmark-table'], bench.rows.map(function (row) {
      return [
        row.label,
        row.found + ' / ' + row.runs +
          (row.failures ? ' (' + row.failures + ' failed)' : ''),
        fmt(row.avgExpanded, 1),
        fmt(row.avgPathCost, 1),
        fmt(row.avgPathLength, 1),
        row.suboptimalCount + ' / ' + (row.optimalCount + row.suboptimalCount) +
          ' (' + fmt(row.suboptimalPct, 0) + '%)',
        row.avgExcessCost === 0 ? '0'
          : '+' + fmt(row.avgExcessCost, 1) + ' (' + fmt(row.avgExcessPct, 1) + '% avg)'
      ];
    }));
    var optimals = bench.perGrid.map(function (g) { return g.optimalCost; }).join(', ');
    els['benchmark-note'].textContent =
      bench.solvableCount + ' / ' + bench.gridCount + ' mazes solvable' +
      (bench.unsolvableCount ? ', ' + bench.unsolvableCount + ' unsolvable (counted as failures)' : '') +
      '. Optimal cost per maze (seeds 1–10): ' + optimals + '. ' +
      (bench.optimalMismatch
        ? 'WARNING: Dijkstra and A* disagree somewhere — that is a bug.'
        : 'Dijkstra and A* agree on the optimal cost on every maze.');
  }

  els['benchmark-btn'].addEventListener('click', runBenchmark);

  /* ---------- labelled checks ---------- */
  function runChecks() {
    var checks = Core.runChecks();
    els['checks-summary'].textContent =
      checks.passed + ' / ' + checks.total + ' checks pass.';
    var tbody = els['checks-table'].querySelector('tbody');
    tbody.textContent = '';
    checks.results.forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', r.label));
      tr.appendChild(el('td', r.expected));
      tr.appendChild(el('td', r.actual));
      var verdict = el('td', r.pass ? 'Pass' : 'FAIL');
      verdict.className = r.pass ? 'pass' : 'fail';
      tr.appendChild(verdict);
      tbody.appendChild(tr);
    });
  }

  /* ---------- init ---------- */
  els['speed-value'].textContent = els['speed-slider'].value;
  setGrid(defaultGrid(), defaultDescription());
  runBenchmark();
  runChecks();
})();
