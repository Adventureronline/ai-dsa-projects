/*
 * Page logic for the Neural Vector Database demo.
 * All algorithms live in core.js (window.VectorDB); this file only wires
 * controls, measures timings with performance.now(), and draws canvases.
 */
(function () {
  'use strict';
  var V = window.VectorDB;
  var K = 10;

  var dataset = V.generateDataset(); // 2,000 x 32, 16 clusters, seed 42
  var queries = V.generateQueries(dataset.centers); // 100 held-out, seed 1337
  var index = null;
  var lastQuery = null; // { query, exact, approx }
  var queryCursor = 0;

  var els = {
    m: document.getElementById('m-range'),
    mOut: document.getElementById('m-out'),
    ef: document.getElementById('ef-range'),
    efOut: document.getElementById('ef-out'),
    rebuild: document.getElementById('rebuild-btn'),
    sweep: document.getElementById('sweep-btn'),
    query: document.getElementById('query-btn'),
    status: document.getElementById('status'),
    stats: document.getElementById('stats'),
    layerChart: document.getElementById('layer-chart'),
    graphChart: document.getElementById('graph-chart'),
    sweepChart: document.getElementById('sweep-chart'),
    sweepCaption: document.getElementById('sweep-caption'),
    sweepBody: document.querySelector('#sweep-table tbody'),
    querySummary: document.getElementById('query-summary'),
    queryBody: document.querySelector('#query-table tbody'),
    quantBtn: document.getElementById('quant-btn'),
    quantStatus: document.getElementById('quant-status'),
    quantStats: document.getElementById('quant-stats')
  };

  function fmt(n, digits) {
    return n.toLocaleString('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
  }

  function statCard(label, valueHtml) {
    return '<div class="stat"><dt>' + label + '</dt><dd>' + valueHtml + '</dd></div>';
  }

  function setBusy(busy) {
    [els.rebuild, els.sweep, els.query, els.quantBtn].forEach(function (b) {
      b.disabled = busy;
    });
  }

  /* ---------------- index build + stats ---------------- */

  function buildIndex() {
    var M = Number(els.m.value);
    els.status.textContent = 'Building HNSW index (M = ' + M + ') over ' +
      fmt(dataset.count, 0) + ' vectors…';
    setBusy(true);
    // Let the status paint before the synchronous build blocks the thread.
    setTimeout(function () {
      var t0 = performance.now();
      index = new V.HNSW({ M: M, efConstruction: 200, seed: 7 }).build(dataset.vectors);
      var buildMs = performance.now() - t0;
      var s = index.stats();
      els.stats.innerHTML =
        statCard('Vectors', fmt(s.nodeCount, 0) + ' <small>× ' + dataset.dim + '-D</small>') +
        statCard('Build time', fmt(buildMs, 0) + ' <small>ms, this device</small>') +
        statCard('Layers', String(s.maxLevel + 1) +
          ' <small>(' + s.nodesPerLayer.map(function (n) { return fmt(n, 0); }).join(' / ') + ')</small>') +
        statCard('Total edges', fmt(s.totalEdges, 0)) +
        statCard('Avg degree, layer 0', fmt(s.avgDegreeLayer0, 1) +
          ' <small>of max ' + 2 * M + '</small>') +
        statCard('Entry point', '#' + s.entryPoint +
          ' <small>layer ' + s.maxLevel + '</small>');
      els.status.textContent = 'Index ready: M = ' + M + ', efConstruction = 200, ' +
        fmt(s.totalEdges, 0) + ' edges. Adjust efSearch freely; changing M rebuilds.';
      drawLayerChart(s);
      drawGraphChart();
      setBusy(false);
    }, 30);
  }

  /* ---------------- canvas helpers ---------------- */

  function ctx2d(canvas) {
    var dpr = window.devicePixelRatio || 1;
    if (!canvas.dataset.logicalW) {
      canvas.dataset.logicalW = canvas.width;
      canvas.dataset.logicalH = canvas.height;
    }
    var w = Number(canvas.dataset.logicalW);
    var h = Number(canvas.dataset.logicalH);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.font = '12px -apple-system, "Segoe UI", Roboto, sans-serif';
    return { ctx: ctx, w: w, h: h };
  }

  var COLORS = {
    grid: '#2a3038', axis: '#a7aeb8', bar: '#565f6b',
    accent: '#e5484d', point: '#7d8794', edge: 'rgba(125,135,148,0.16)'
  };

  function drawLayerChart(stats) {
    var c = ctx2d(els.layerChart);
    var ctx = c.ctx;
    var counts = stats.nodesPerLayer;
    var padL = 46, padB = 34, padT = 18, padR = 14;
    var plotW = c.w - padL - padR;
    var plotH = c.h - padT - padB;
    var maxLog = Math.log10(Math.max.apply(null, counts));
    var barW = Math.min(90, plotW / counts.length - 24);
    ctx.clearRect(0, 0, c.w, c.h);
    // gridlines at powers of ten
    ctx.fillStyle = COLORS.axis;
    ctx.strokeStyle = COLORS.grid;
    for (var p = 0; p <= Math.ceil(maxLog); p++) {
      var y = padT + plotH - (p / maxLog) * plotH;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(c.w - padR, y); ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(fmt(Math.pow(10, p), 0), padL - 6, y + 4);
    }
    counts.forEach(function (n, layer) {
      var slot = plotW / counts.length;
      var x = padL + slot * layer + (slot - barW) / 2;
      var h = (Math.log10(Math.max(n, 1)) / maxLog) * plotH;
      ctx.fillStyle = layer === 0 ? COLORS.bar : COLORS.accent;
      ctx.fillRect(x, padT + plotH - h, barW, h);
      ctx.fillStyle = '#e8eaed';
      ctx.textAlign = 'center';
      ctx.fillText(fmt(n, 0), x + barW / 2, padT + plotH - h - 6);
      ctx.fillStyle = COLORS.axis;
      ctx.fillText('Layer ' + layer, x + barW / 2, c.h - 12);
    });
    ctx.textAlign = 'left';
    ctx.fillText('nodes (log scale)', padL, 12);
  }

  function drawGraphChart() {
    var c = ctx2d(els.graphChart);
    var ctx = c.ctx;
    ctx.clearRect(0, 0, c.w, c.h);
    // Bounds from dimensions 0-1 across the dataset.
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    dataset.vectors.forEach(function (v) {
      if (v[0] < minX) minX = v[0];
      if (v[0] > maxX) maxX = v[0];
      if (v[1] < minY) minY = v[1];
      if (v[1] > maxY) maxY = v[1];
    });
    var pad = 16;
    function px(v) { return pad + ((v[0] - minX) / (maxX - minX)) * (c.w - 2 * pad); }
    function py(v) { return c.h - pad - ((v[1] - minY) / (maxY - minY)) * (c.h - 2 * pad); }
    // Subsampled layer-0 edges (every 6th node) to stay legible.
    if (index) {
      ctx.strokeStyle = COLORS.edge;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var i = 0; i < index.nodes.length; i += 6) {
        var node = index.nodes[i];
        var x1 = px(node.vector), y1 = py(node.vector);
        node.neighbors[0].forEach(function (nid) {
          ctx.moveTo(x1, y1);
          ctx.lineTo(px(dataset.vectors[nid]), py(dataset.vectors[nid]));
        });
      }
      ctx.stroke();
    }
    ctx.fillStyle = COLORS.point;
    dataset.vectors.forEach(function (v) {
      ctx.fillRect(px(v) - 1, py(v) - 1, 2, 2);
    });
    if (lastQuery) {
      ctx.fillStyle = COLORS.accent;
      lastQuery.approx.forEach(function (r) {
        var v = dataset.vectors[r.id];
        ctx.beginPath();
        ctx.arc(px(v), py(v), 4, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.strokeStyle = '#e8eaed';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px(lastQuery.query), py(lastQuery.query), 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = COLORS.axis;
    ctx.textAlign = 'left';
    ctx.fillText('dim 0 →', pad, c.h - 4);
    ctx.fillText('dim 1 ↑', pad, 14);
  }

  /* ---------------- recall / latency sweep ---------------- */

  function runSweep() {
    if (!index) return;
    els.status.textContent = 'Running sweep over ' + queries.length + ' queries…';
    setBusy(true);
    setTimeout(function () {
      var efValues = [10, 16, 24, 40, 64, 96, 160, 320];
      // Exact ground truth once, reused for every efSearch.
      var exactIds = queries.map(function (q) {
        return V.bruteForceSearch(dataset.vectors, q, K).map(function (r) { return r.id; });
      });
      var tB = performance.now();
      queries.forEach(function (q) { V.bruteForceSearch(dataset.vectors, q, K); });
      var bruteMs = (performance.now() - tB) / queries.length;

      var rows = efValues.map(function (ef) {
        // Warm-up pass so JIT cost does not land on the first setting.
        queries.slice(0, 10).forEach(function (q) { index.search(q, K, ef); });
        var recallSum = 0;
        var t0 = performance.now();
        var results = queries.map(function (q) { return index.search(q, K, ef); });
        var meanMs = (performance.now() - t0) / queries.length;
        results.forEach(function (res, i) {
          recallSum += V.recallAtK(res.map(function (r) { return r.id; }), exactIds[i]);
        });
        return { ef: ef, recall: recallSum / queries.length, meanMs: meanMs };
      });

      els.sweepBody.innerHTML = rows.map(function (r) {
        return '<tr><td>' + r.ef + '</td><td>' + fmt(r.recall, 3) + '</td><td>' +
          fmt(r.meanMs, 3) + ' ms</td><td>' + fmt(bruteMs / r.meanMs, 1) + '×</td></tr>';
      }).join('');
      els.sweepCaption.textContent = 'Measured just now on this device: M = ' +
        index.M + ', ' + queries.length + ' held-out queries. Brute-force baseline: ' +
        fmt(bruteMs, 3) + ' ms/query (recall 1.000 by definition).';
      drawSweepChart(rows, bruteMs);
      els.status.textContent = 'Sweep complete. Recall@10 ranges from ' +
        fmt(rows[0].recall, 3) + ' at efSearch 10 to ' +
        fmt(rows[rows.length - 1].recall, 3) + ' at efSearch 320.';
      setBusy(false);
    }, 30);
  }

  function drawSweepChart(rows, bruteMs) {
    var c = ctx2d(els.sweepChart);
    var ctx = c.ctx;
    ctx.clearRect(0, 0, c.w, c.h);
    var padL = 58, padR = 20, padT = 22, padB = 44;
    var plotW = c.w - padL - padR;
    var plotH = c.h - padT - padB;
    var minRecall = Math.min.apply(null, rows.map(function (r) { return r.recall; }));
    var yMin = Math.max(0, Math.floor((minRecall - 0.02) * 20) / 20);
    var xMax = Math.max(bruteMs, rows[rows.length - 1].meanMs) * 1.08;
    function X(ms) { return padL + (ms / xMax) * plotW; }
    function Y(recall) { return padT + (1 - (recall - yMin) / (1 - yMin)) * plotH; }
    ctx.strokeStyle = COLORS.grid;
    ctx.fillStyle = COLORS.axis;
    for (var i = 0; i <= 4; i++) {
      var recall = yMin + ((1 - yMin) * i) / 4;
      var y = Y(recall);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(c.w - padR, y); ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(fmt(recall, 2), padL - 8, y + 4);
    }
    for (var j = 0; j <= 4; j++) {
      var ms = (xMax * j) / 4;
      ctx.textAlign = 'center';
      ctx.fillText(fmt(ms, 2), X(ms), c.h - padB + 18);
    }
    ctx.textAlign = 'center';
    ctx.fillText('mean latency per query (ms, this device)', padL + plotW / 2, c.h - 8);
    ctx.save();
    ctx.translate(14, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('recall@10 vs brute force', 0, 0);
    ctx.restore();
    // Brute-force reference line.
    ctx.strokeStyle = COLORS.bar;
    ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.moveTo(X(bruteMs), padT); ctx.lineTo(X(bruteMs), padT + plotH); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = COLORS.axis;
    ctx.textAlign = 'right';
    ctx.fillText('brute force', X(bruteMs) - 6, padT + 12);
    // HNSW curve.
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    rows.forEach(function (r, idx) {
      if (idx === 0) ctx.moveTo(X(r.meanMs), Y(r.recall));
      else ctx.lineTo(X(r.meanMs), Y(r.recall));
    });
    ctx.stroke();
    ctx.lineWidth = 1;
    rows.forEach(function (r) {
      ctx.fillStyle = COLORS.accent;
      ctx.beginPath();
      ctx.arc(X(r.meanMs), Y(r.recall), 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8eaed';
      ctx.textAlign = 'center';
      ctx.fillText('ef ' + r.ef, X(r.meanMs), Y(r.recall) - 10);
    });
  }

  /* ---------------- sample query ---------------- */

  function runQuery() {
    if (!index) return;
    var ef = Number(els.ef.value);
    var query = queries[queryCursor % queries.length];
    queryCursor++;
    var exact = V.bruteForceSearch(dataset.vectors, query, K);
    var t0 = performance.now();
    var approx = index.search(query, K, ef);
    var ms = performance.now() - t0;
    lastQuery = { query: query, exact: exact, approx: approx };
    var exactSet = new Set(exact.map(function (r) { return r.id; }));
    var hits = approx.filter(function (r) { return exactSet.has(r.id); }).length;
    els.querySummary.textContent = 'Held-out query #' + ((queryCursor - 1) % queries.length) +
      ' at efSearch = ' + ef + ': HNSW found ' + hits + ' of the exact top-' + K +
      ' in ' + fmt(ms, 3) + ' ms (single query, this device). ' +
      'Results are ringed in the projection above.';
    els.queryBody.innerHTML = exact.map(function (e, i) {
      var a = approx[i];
      var inExact = a && exactSet.has(a.id);
      return '<tr><td>' + (i + 1) + '</td><td>#' + e.id + '</td><td>' +
        fmt(e.distance, 3) + '</td><td>' + (a ? '#' + a.id : '—') + '</td><td>' +
        (a ? fmt(a.distance, 3) : '—') + '</td><td class="' +
        (inExact ? 'hit' : 'miss') + '">' + (inExact ? 'yes' : 'no') + '</td></tr>';
    }).join('');
    drawGraphChart();
  }

  /* ---------------- quantization ---------------- */

  function runQuantization() {
    if (!index) return;
    var ef = Number(els.ef.value);
    els.quantStatus.textContent = 'Quantizing ' + fmt(dataset.count, 0) +
      ' vectors to int8 and building a second index…';
    setBusy(true);
    setTimeout(function () {
      var q = V.quantizeDataset(dataset.vectors);
      var quantIndex = new V.HNSW({ M: index.M, efConstruction: 200, seed: 7 })
        .build(q.reconstructed);
      var floatRecall = V.evaluateRecall(index, dataset.vectors, queries, K, ef);
      var quantRecall = V.evaluateRecall(quantIndex, dataset.vectors, queries, K, ef);
      els.quantStats.innerHTML =
        statCard('Float32 storage', fmt(q.floatBytes / 1024, 0) + ' <small>KiB</small>') +
        statCard('Int8 storage', fmt((q.int8Bytes + q.calibrationBytes) / 1024, 1) +
          ' <small>KiB incl. calibration</small>') +
        statCard('Memory saved', fmt(q.memorySavingRatio * 100, 1) + '<small>%</small>') +
        statCard('Max abs error', fmt(q.maxAbsError, 4) + ' <small>per dimension</small>') +
        statCard('Reconstruction MSE', q.mse.toExponential(2)) +
        statCard('Recall@10 float32', fmt(floatRecall, 3) + ' <small>ef ' + ef + '</small>') +
        statCard('Recall@10 int8', fmt(quantRecall, 3) + ' <small>ef ' + ef + '</small>') +
        statCard('Recall cost', fmt((floatRecall - quantRecall) * 100, 1) +
          ' <small>points</small>');
      els.quantStatus.textContent = 'Measured over ' + queries.length +
        ' held-out queries against float32 brute-force ground truth. ' +
        'Compression saves ' + fmt(q.memorySavingRatio * 100, 1) +
        '% of vector memory; recall moves from ' + fmt(floatRecall, 3) +
        ' to ' + fmt(quantRecall, 3) + '.';
      setBusy(false);
    }, 30);
  }

  /* ---------------- wiring ---------------- */

  els.m.addEventListener('input', function () { els.mOut.textContent = els.m.value; });
  els.m.addEventListener('change', buildIndex);
  els.ef.addEventListener('input', function () { els.efOut.textContent = els.ef.value; });
  els.rebuild.addEventListener('click', buildIndex);
  els.sweep.addEventListener('click', runSweep);
  els.query.addEventListener('click', runQuery);
  els.quantBtn.addEventListener('click', runQuantization);

  buildIndex();
})();
