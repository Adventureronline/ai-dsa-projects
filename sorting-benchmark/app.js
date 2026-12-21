/*
 * Sorting Algorithm Benchmark — page wiring.
 * All sorting/generation/benchmark logic lives in core.js
 * (window.SortCore); shared config in data.js (window.SortData).
 * Dynamic text is rendered with textContent / createElement only —
 * no HTML string injection. Bars and the chart are canvas.
 *
 * The sort itself is computed instantly by core.js with step
 * recording; the animation replays those recorded steps, which the
 * page labels honestly. Live counters count replayed steps and land
 * exactly on the sort's totals.
 */
(function () {
  'use strict';

  var Core = window.SortCore;
  var Data = window.SortData;

  var els = {};
  [
    'algorithm-select', 'distribution-select', 'seed-input',
    'size-slider', 'size-value', 'speed-slider', 'speed-value',
    'viz-canvas', 'play-btn', 'pause-btn', 'step-btn', 'instant-btn',
    'reset-btn', 'shuffle-btn', 'viz-status', 'viz-stats',
    'repeats-select', 'benchmark-btn', 'benchmark-status',
    'benchmark-table', 'benchmark-chart', 'benchmark-note',
    'growth-base', 'growth-btn', 'growth-summary', 'growth-table',
    'checks-summary', 'checks-table'
  ].forEach(function (id) { els[id] = document.getElementById(id); });

  var ALGO_LABEL = {};
  Core.ALGORITHMS.forEach(function (a) { ALGO_LABEL[a.id] = a.label; });
  var DIST_LABEL = {};
  Core.DISTRIBUTIONS.forEach(function (d) { DIST_LABEL[d.id] = d.label; });

  /* Steps replayed per animation tick, indexed by speed 1..8. */
  var SPEED_BATCH = [1, 2, 5, 10, 25, 60, 150, 400];

  function el(tag, text) {
    var node = document.createElement(tag);
    if (text != null) node.textContent = text;
    return node;
  }
  function fmtInt(n) {
    return n == null || !isFinite(n) ? '—' : Math.round(n).toLocaleString('en-US');
  }
  function fmtMs(n) {
    if (n == null || !isFinite(n)) return '—';
    return n < 0.01 ? '<0.01' : n.toFixed(2);
  }
  function seedValue() {
    var v = parseInt(els['seed-input'].value, 10);
    return isFinite(v) ? v : Data.VISUALIZER.seed;
  }

  /* Size a canvas backing store to its CSS box (DPR-aware) and
   * return {ctx, width, height} in CSS pixels. */
  function fitCanvas(canvas, cssHeight) {
    var dpr = window.devicePixelRatio || 1;
    var width = canvas.clientWidth || 920;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    canvas.style.height = cssHeight + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, width: width, height: cssHeight };
  }

  /* ---------------- Visualizer ---------------- */
  var viz = {
    input: [],
    display: [],
    steps: [],
    pos: 0,
    comparisons: 0,
    swaps: 0,
    writes: 0,
    highlight: null, /* {i, j, type} of last replayed step */
    timer: null,
    playing: false,
    totals: null
  };

  function vizConfig() {
    return {
      algorithm: els['algorithm-select'].value,
      distribution: els['distribution-select'].value,
      n: parseInt(els['size-slider'].value, 10),
      seed: seedValue()
    };
  }

  function resetViz() {
    stopViz();
    var cfg = vizConfig();
    viz.input = Core.generate(cfg.distribution, cfg.n, cfg.seed);
    var result = Core.sort(cfg.algorithm, viz.input, { recordSteps: true });
    viz.display = viz.input.slice();
    viz.steps = result.steps;
    viz.totals = result;
    viz.pos = 0;
    viz.comparisons = 0;
    viz.swaps = 0;
    viz.writes = 0;
    viz.highlight = null;
    els['size-value'].textContent = String(cfg.n);
    setVizStatus(ALGO_LABEL[cfg.algorithm] + ' on ' + DIST_LABEL[cfg.distribution] +
      ', n=' + cfg.n + ', seed ' + cfg.seed + ': ' + fmtInt(viz.steps.length) +
      ' recorded steps. Press Play.');
    drawViz();
    renderVizStats();
    updateVizButtons();
  }

  function setVizStatus(text) { els['viz-status'].textContent = text; }

  function drawViz() {
    var fitted = fitCanvas(els['viz-canvas'], 340);
    var ctx = fitted.ctx, width = fitted.width, height = fitted.height;
    var a = viz.display;
    var n = a.length;
    ctx.clearRect(0, 0, width, height);
    if (!n) return;
    var max = Math.max.apply(null, a.concat([1]));
    var pad = 10;
    var barArea = width - pad * 2;
    var barW = barArea / n;
    var finished = viz.pos >= viz.steps.length;
    for (var i = 0; i < n; i++) {
      var h = Math.max(2, (a[i] / max) * (height - 30));
      var x = pad + i * barW;
      var color = '#5b6472';
      if (finished) color = '#4caf7d';
      else if (viz.highlight && (i === viz.highlight.i || i === viz.highlight.j)) {
        color = viz.highlight.type === 'compare' ? '#e8a13a' : '#e5484d';
      }
      ctx.fillStyle = color;
      ctx.fillRect(x, height - 10 - h, Math.max(1, barW - 1), h);
    }
  }

  function renderVizStats() {
    var dl = els['viz-stats'];
    dl.textContent = '';
    var rows = [
      ['Comparisons', fmtInt(viz.comparisons) + ' / ' + fmtInt(viz.totals.comparisons)],
      ['Swaps', fmtInt(viz.swaps) + ' / ' + fmtInt(viz.totals.swaps)],
      ['Writes', fmtInt(viz.writes) + ' / ' + fmtInt(viz.totals.writes)],
      ['Steps replayed', fmtInt(viz.pos) + ' / ' + fmtInt(viz.steps.length)]
    ];
    rows.forEach(function (row) {
      var div = el('div');
      div.className = 'stat';
      div.appendChild(el('dt', row[0]));
      div.appendChild(el('dd', row[1]));
      dl.appendChild(div);
    });
  }

  function advanceViz(count) {
    var end = Math.min(viz.steps.length, viz.pos + count);
    while (viz.pos < end) {
      var step = viz.steps[viz.pos];
      if (step.type === 'compare') {
        viz.comparisons++;
      } else if (step.type === 'swap') {
        var tmp = viz.display[step.i];
        viz.display[step.i] = viz.display[step.j];
        viz.display[step.j] = tmp;
        viz.swaps++;
        viz.writes += 2;
      } else if (step.type === 'write') {
        viz.display[step.i] = step.value;
        viz.writes++;
      }
      viz.highlight = step;
      viz.pos++;
    }
    if (viz.pos >= viz.steps.length) {
      stopViz();
      var cfg = vizConfig();
      setVizStatus('Sorted. ' + ALGO_LABEL[cfg.algorithm] + ' on ' +
        DIST_LABEL[cfg.distribution] + ' (n=' + cfg.n + ', seed ' + cfg.seed +
        '): ' + fmtInt(viz.totals.comparisons) + ' comparisons, ' +
        fmtInt(viz.totals.swaps) + ' swaps, ' + fmtInt(viz.totals.writes) +
        ' writes — exact counters, same on every machine.');
    }
    drawViz();
    renderVizStats();
    updateVizButtons();
  }

  function updateVizButtons() {
    var done = viz.pos >= viz.steps.length;
    els['play-btn'].disabled = viz.playing || done;
    els['play-btn'].textContent = viz.pos > 0 && !done ? '▶ Resume' : '▶ Play';
    els['pause-btn'].disabled = !viz.playing;
    els['step-btn'].disabled = viz.playing || done;
    els['instant-btn'].disabled = done;
  }

  function stopViz() {
    if (viz.timer != null) {
      clearInterval(viz.timer);
      viz.timer = null;
    }
    viz.playing = false;
  }

  els['play-btn'].addEventListener('click', function () {
    if (viz.playing || viz.pos >= viz.steps.length) return;
    viz.playing = true;
    updateVizButtons();
    viz.timer = setInterval(function () {
      var speed = parseInt(els['speed-slider'].value, 10);
      advanceViz(SPEED_BATCH[speed - 1] || 10);
    }, 16);
  });
  els['pause-btn'].addEventListener('click', function () {
    stopViz();
    updateVizButtons();
  });
  els['step-btn'].addEventListener('click', function () { advanceViz(10); });
  els['instant-btn'].addEventListener('click', function () {
    stopViz();
    advanceViz(viz.steps.length);
  });
  els['reset-btn'].addEventListener('click', resetViz);
  els['shuffle-btn'].addEventListener('click', function () {
    els['seed-input'].value = String(seedValue() + 1);
    resetViz();
  });
  ['algorithm-select', 'distribution-select', 'seed-input'].forEach(function (id) {
    els[id].addEventListener('change', resetViz);
  });
  els['size-slider'].addEventListener('input', resetViz);
  els['speed-slider'].addEventListener('input', function () {
    els['speed-value'].textContent = els['speed-slider'].value;
  });

  /* ---------------- Benchmark ---------------- */
  var DIST_COLORS = {
    random: '#5b6472',
    sorted: '#4caf7d',
    reverse: '#e5484d',
    nearly: '#e8a13a',
    duplicates: '#7a9cc6'
  };
  var lastBenchmarkRows = [];

  function selectedSizes() {
    var boxes = document.querySelectorAll('.bench-size');
    var sizes = [];
    boxes.forEach(function (box) {
      if (box.checked) sizes.push(parseInt(box.value, 10));
    });
    return sizes.sort(function (a, b) { return a - b; });
  }

  function appendBenchmarkRow(tbody, row) {
    var tr = el('tr');
    tr.appendChild(el('td', fmtInt(row.n)));
    var distCell = el('td', DIST_LABEL[row.distribution]);
    distCell.style.textAlign = 'left';
    tr.appendChild(distCell);
    var algoCell = el('th', ALGO_LABEL[row.algorithm]);
    algoCell.setAttribute('scope', 'row');
    tr.appendChild(algoCell);
    tr.appendChild(el('td', fmtInt(row.comparisons)));
    tr.appendChild(el('td', fmtInt(row.swaps)));
    tr.appendChild(el('td', fmtInt(row.writes)));
    tr.appendChild(el('td', fmtMs(row.medianMs)));
    tbody.appendChild(tr);
  }

  function drawBenchmarkChart(rows) {
    var fitted = fitCanvas(els['benchmark-chart'], 340);
    var ctx = fitted.ctx, width = fitted.width, height = fitted.height;
    ctx.clearRect(0, 0, width, height);
    if (!rows.length) return;
    var maxN = Math.max.apply(null, rows.map(function (r) { return r.n; }));
    var subset = rows.filter(function (r) { return r.n === maxN; });
    var maxComp = Math.max.apply(null, subset.map(function (r) { return r.comparisons; }));
    var minPow = 2;
    var maxPow = Math.max(minPow + 1, Math.ceil(Math.log10(maxComp)));
    var padL = 64, padR = 10, padT = 28, padB = 44;
    var plotW = width - padL - padR;
    var plotH = height - padT - padB;
    function yFor(comp) {
      var t = (Math.log10(Math.max(comp, 1)) - minPow) / (maxPow - minPow);
      return padT + plotH - Math.max(0, Math.min(1, t)) * plotH;
    }
    ctx.font = '12px -apple-system, "Segoe UI", Roboto, sans-serif';
    /* Gridlines at powers of ten, labelled with actual counts. */
    for (var p = minPow; p <= maxPow; p++) {
      var y = yFor(Math.pow(10, p));
      ctx.strokeStyle = '#262c35';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillStyle = '#a7aeb8';
      ctx.textAlign = 'right';
      ctx.fillText(fmtInt(Math.pow(10, p)), padL - 8, y + 4);
    }
    /* Legend (distribution colours) across the top. */
    var legendX = padL;
    Core.DISTRIBUTIONS.forEach(function (dist) {
      ctx.fillStyle = DIST_COLORS[dist.id];
      ctx.fillRect(legendX, 8, 12, 12);
      ctx.fillStyle = '#e8eaed';
      ctx.textAlign = 'left';
      ctx.fillText(dist.label, legendX + 16, 18);
      legendX += 16 + ctx.measureText(dist.label).width + 18;
    });
    /* Grouped bars: one group per algorithm, one bar per distribution. */
    var groupW = plotW / Core.ALGORITHMS.length;
    var barW = (groupW * 0.78) / Core.DISTRIBUTIONS.length;
    Core.ALGORITHMS.forEach(function (algo, gi) {
      var groupX = padL + gi * groupW + groupW * 0.11;
      Core.DISTRIBUTIONS.forEach(function (dist, di) {
        var row = subset.filter(function (r) {
          return r.algorithm === algo.id && r.distribution === dist.id;
        })[0];
        if (!row) return;
        var y = yFor(row.comparisons);
        ctx.fillStyle = DIST_COLORS[dist.id];
        ctx.fillRect(groupX + di * barW, y,
          Math.max(1, barW - 1), padT + plotH - y);
      });
      ctx.fillStyle = '#e8eaed';
      ctx.textAlign = 'center';
      ctx.fillText(algo.label, padL + gi * groupW + groupW / 2, height - 24);
    });
    ctx.fillStyle = '#a7aeb8';
    ctx.textAlign = 'center';
    ctx.fillText('Comparisons at n=' + fmtInt(maxN) + ' (log scale)',
      padL + plotW / 2, height - 6);
  }

  var benchmarkRunning = false;
  els['benchmark-btn'].addEventListener('click', function () {
    if (benchmarkRunning) return;
    var sizes = selectedSizes();
    if (!sizes.length) {
      els['benchmark-status'].textContent = 'Select at least one size first.';
      return;
    }
    var repeats = parseInt(els['repeats-select'].value, 10);
    var seed = seedValue();
    var tbody = els['benchmark-table'].querySelector('tbody');
    tbody.textContent = '';
    lastBenchmarkRows = [];
    benchmarkRunning = true;
    els['benchmark-btn'].disabled = true;
    var total = sizes.length * Core.DISTRIBUTIONS.length * Core.ALGORITHMS.length;
    var done = 0;
    /* Chunked with setTimeout so the page stays responsive and rows
     * appear as they are measured (insertion at n=5000 is the slow
     * part, and it should look like work, not a freeze). */
    var queue = [];
    sizes.forEach(function (n) {
      Core.DISTRIBUTIONS.forEach(function (dist) {
        Core.ALGORITHMS.forEach(function (algo) {
          queue.push({ n: n, distribution: dist.id, algorithm: algo.id });
        });
      });
    });
    function next() {
      if (!queue.length) {
        benchmarkRunning = false;
        els['benchmark-btn'].disabled = false;
        els['benchmark-status'].textContent =
          'Done: ' + total + ' cells, seed ' + seed + ', timing = median of ' +
          repeats + ' runs (indicative). Counters are exact.';
        els['benchmark-note'].textContent =
          'Reading it: counters reproduce exactly on any machine with seed ' +
          seed + '; median ms will differ on yours. If insertion sort at ' +
          'n=5,000 looks slow, that is the quadratic term, not a bug.';
        drawBenchmarkChart(lastBenchmarkRows);
        return;
      }
      var cell = queue.shift();
      var row = Core.benchmarkCell(cell.algorithm, cell.distribution,
        cell.n, seed, repeats);
      lastBenchmarkRows.push(row);
      appendBenchmarkRow(tbody, row);
      done++;
      els['benchmark-status'].textContent =
        'Running… ' + done + ' / ' + total + ' cells (' +
        ALGO_LABEL[cell.algorithm] + ', ' + DIST_LABEL[cell.distribution] +
        ', n=' + fmtInt(cell.n) + ')';
      setTimeout(next, 0);
    }
    next();
  });

  /* ---------------- Complexity verification ---------------- */
  function runGrowth() {
    var baseN = parseInt(els['growth-base'].value, 10);
    var seed = seedValue();
    var rows = Core.growthAnalysis(baseN, seed);
    var tbody = els['growth-table'].querySelector('tbody');
    tbody.textContent = '';
    var matches = 0;
    rows.forEach(function (row) {
      if (row.verdict === 'matches') matches++;
      var tr = el('tr');
      var algoCell = el('th', ALGO_LABEL[row.algorithm]);
      algoCell.setAttribute('scope', 'row');
      tr.appendChild(algoCell);
      var distCell = el('td', DIST_LABEL[row.distribution]);
      distCell.style.textAlign = 'left';
      tr.appendChild(distCell);
      tr.appendChild(el('td', fmtInt(row.comparisonsN)));
      tr.appendChild(el('td', fmtInt(row.comparisons2N)));
      tr.appendChild(el('td', row.ratio.toFixed(3)));
      tr.appendChild(el('td', row.expectedClassLabel));
      tr.appendChild(el('td', row.expectedRatio.toFixed(3)));
      var verdict = el('td', row.verdict === 'matches'
        ? '✓ matches (' + (row.deviation >= 0 ? '+' : '') +
          (row.deviation * 100).toFixed(1) + '%)'
        : '⚠ ' + row.verdict + ' (' + (row.deviation >= 0 ? '+' : '') +
          (row.deviation * 100).toFixed(1) + '%)');
      verdict.className = row.verdict === 'matches'
        ? 'verdict-match' : 'verdict-deviate';
      verdict.style.textAlign = 'left';
      tr.appendChild(verdict);
      tbody.appendChild(tr);
    });
    els['growth-summary'].textContent =
      matches + ' / ' + rows.length + ' rows match theory within ±' +
      Math.round(Core.RATIO_TOLERANCE * 100) + '% (base n=' + fmtInt(baseN) +
      ' → ' + fmtInt(2 * baseN) + ', seed ' + seed + ').' +
      (matches < rows.length
        ? ' Deviating rows are flagged in the table — finite-n noise and ' +
          'small constants, shown rather than rounded away.'
        : ' Try base 250 or a different seed to see the noisy rows deviate.');
  }
  els['growth-btn'].addEventListener('click', runGrowth);
  els['growth-base'].addEventListener('change', runGrowth);

  /* ---------------- Labelled checks ---------------- */
  function runChecks() {
    var checks = Core.runChecks();
    var tbody = els['checks-table'].querySelector('tbody');
    tbody.textContent = '';
    checks.results.forEach(function (r) {
      var tr = el('tr');
      var label = el('th', r.label);
      label.setAttribute('scope', 'row');
      tr.appendChild(label);
      var expected = el('td', r.expected);
      expected.style.textAlign = 'left';
      tr.appendChild(expected);
      var measured = el('td', r.measured);
      measured.style.textAlign = 'left';
      tr.appendChild(measured);
      var result = el('td', r.pass ? '✓ pass' : '✗ FAIL');
      result.className = r.pass ? 'pass' : 'fail';
      result.style.textAlign = 'left';
      tr.appendChild(result);
      tbody.appendChild(tr);
    });
    els['checks-summary'].textContent =
      checks.passed + ' / ' + checks.total + ' labelled checks pass.';
  }

  /* ---------------- Init ---------------- */
  els['algorithm-select'].value = Data.VISUALIZER.algorithm;
  els['distribution-select'].value = Data.VISUALIZER.distribution;
  els['size-slider'].value = String(Data.VISUALIZER.n);
  els['speed-slider'].value = String(Data.VISUALIZER.speed);
  els['speed-value'].textContent = String(Data.VISUALIZER.speed);
  els['seed-input'].value = String(Data.VISUALIZER.seed);
  els['repeats-select'].value = String(Data.BENCHMARK.repeats);
  els['growth-base'].value = String(Data.GROWTH.defaultBase);
  resetViz();
  runGrowth();
  runChecks();
  drawBenchmarkChart([]);
  window.addEventListener('resize', function () {
    drawViz();
    if (lastBenchmarkRows.length) drawBenchmarkChart(lastBenchmarkRows);
  });
})();
