/*
 * Codebase Graph Explorer — UI wiring only.
 * All analysis lives in core.js (window.CodebaseGraph); the bundled
 * sample codebase and hand-labelled checks live in data.js
 * (window.SampleCodebase). Rendering uses DOM APIs and textContent
 * throughout — module source text is never injected as HTML.
 */
(function () {
  'use strict';

  var C = window.CodebaseGraph;
  var D = window.SampleCodebase;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var graph = C.buildGraph(D.modules);
  var pr = C.pageRank(graph);
  var stats = C.computeStats(graph, D.entry, pr);
  var cycleMembers = {};
  stats.cycles.forEach(function (cycle) {
    cycle.forEach(function (id) { cycleMembers[id] = true; });
  });
  var orphanSet = {};
  stats.orphans.forEach(function (id) { orphanSet[id] = true; });

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function svgEl(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach(function (key) {
      node.setAttribute(key, attrs[key]);
    });
    return node;
  }
  function shortName(id) {
    var parts = id.split('/');
    return parts[parts.length - 1];
  }
  function fmtRank(id) {
    return pr.ranks[id].toFixed(4);
  }

  /* ---------------- Stats panel ---------------- */
  function renderStats() {
    var dl = document.getElementById('stats');
    var items = [
      ['Modules', String(stats.moduleCount)],
      ['Lines of code', String(stats.totalLoc)],
      ['Functions defined', String(stats.totalFunctions)],
      ['Import edges', String(stats.edgeCount)],
      ['External imports', stats.externalNames.join(', ') || 'none'],
      ['Import cycles', String(stats.cycleCount)],
      ['Orphan modules', stats.orphans.map(shortName).join(', ') || 'none'],
      ['Most central (PageRank)', shortName(stats.mostCentral)]
    ];
    items.forEach(function (item) {
      var box = el('div', 'stat');
      box.appendChild(el('dt', null, item[0]));
      box.appendChild(el('dd', null, item[1]));
      dl.appendChild(box);
    });
    document.getElementById('stats-status').textContent =
      'Analysed ' + stats.moduleCount + ' modules in your browser: ' +
      stats.reachableFromEntry + ' reachable from the entry point (' +
      D.entry + '), ' + stats.orphans.length + ' orphan(s), ' +
      stats.cycleCount + ' import cycle(s).';
    document.getElementById('stats-detail').textContent =
      'PageRank converged in ' + pr.iterations + ' iterations (damping ' +
      pr.damping + ', tolerance 1e-10). Most central module: ' +
      stats.mostCentral + ' with PageRank ' + stats.mostCentralRank.toFixed(4) +
      '. External imports (' + stats.externalNames.join(', ') +
      ') are reported but excluded from the graph. ' +
      stats.totalCallSites + ' distinct call-site names were extracted across all modules.';
  }

  /* ---------------- SVG graph ---------------- */
  var WIDTH = 760;
  var HEIGHT = 560;
  var nodeEls = {};   // id -> <g>
  var edgeEls = {};   // "from>to" -> <path>
  var positions = {}; // id -> {x, y, r}

  function layoutOrder() {
    // Entry first, then BFS order (neighbours stay near each other),
    // then anything unreachable (the orphan) at the end.
    var order = C.bfs(graph, D.entry);
    graph.ids.forEach(function (id) {
      if (order.indexOf(id) === -1) order.push(id);
    });
    return order;
  }

  function nodeRadius(id) {
    var max = pr.ranks[stats.mostCentral];
    return 17 + 15 * Math.sqrt(pr.ranks[id] / max);
  }

  function nodeFill(id) {
    // Shade from dark smoke toward the red accent as PageRank grows.
    var t = Math.sqrt(pr.ranks[id] / pr.ranks[stats.mostCentral]);
    var r = Math.round(35 + (229 - 35) * t * 0.55);
    var g = Math.round(41 + (72 - 41) * t * 0.55);
    var b = Math.round(51 + (77 - 51) * t * 0.55);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function edgePath(from, to) {
    var a = positions[from];
    var b = positions[to];
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var dist = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / dist;
    var uy = dy / dist;
    // Trim both ends to the node circles (plus room for the arrowhead).
    var x1 = a.x + ux * (a.r + 2);
    var y1 = a.y + uy * (a.r + 2);
    var x2 = b.x - ux * (b.r + 7);
    var y2 = b.y - uy * (b.r + 7);
    // Gentle arc so opposite-direction edges (the cycle) don't overlap.
    var bend = 16;
    var mx = (x1 + x2) / 2 - uy * bend;
    var my = (y1 + y2) / 2 + ux * bend;
    return 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
      ' Q ' + mx.toFixed(1) + ' ' + my.toFixed(1) +
      ' ' + x2.toFixed(1) + ' ' + y2.toFixed(1);
  }

  function renderGraph() {
    var svg = document.getElementById('graph');
    var defs = svgEl('defs');
    var marker = svgEl('marker', {
      id: 'arrow', viewBox: '0 0 10 10', refX: '8', refY: '5',
      markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse'
    });
    var arrowPath = svgEl('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: '#6b7684' });
    marker.appendChild(arrowPath);
    defs.appendChild(marker);
    svg.appendChild(defs);

    var order = layoutOrder();
    var cx = WIDTH / 2;
    var cy = HEIGHT / 2;
    var ringR = Math.min(WIDTH, HEIGHT) / 2 - 78;
    order.forEach(function (id, i) {
      var angle = (i / order.length) * Math.PI * 2 - Math.PI / 2;
      positions[id] = {
        x: cx + ringR * Math.cos(angle) * 1.18,
        y: cy + ringR * Math.sin(angle),
        r: nodeRadius(id)
      };
    });

    graph.edges.forEach(function (edge) {
      var path = svgEl('path', {
        'class': 'edge',
        d: edgePath(edge.from, edge.to),
        'marker-end': 'url(#arrow)'
      });
      var title = svgEl('title');
      title.textContent = edge.from + ' imports ' + edge.to;
      path.appendChild(title);
      svg.appendChild(path);
      edgeEls[edge.from + '>' + edge.to] = path;
    });

    order.forEach(function (id) {
      var pos = positions[id];
      var g = svgEl('g', {
        'class': 'node', tabindex: '0', role: 'button',
        'aria-label': 'Inspect module ' + id + ', PageRank ' + fmtRank(id)
      });
      var circle = svgEl('circle', {
        cx: pos.x.toFixed(1), cy: pos.y.toFixed(1), r: pos.r.toFixed(1)
      });
      circle.style.fill = nodeFill(id);
      g.appendChild(circle);
      var label = svgEl('text', {
        x: pos.x.toFixed(1), y: (pos.y + pos.r + 15).toFixed(1)
      });
      label.textContent = shortName(id);
      g.appendChild(label);
      var sub = svgEl('text', {
        'class': 'node-sub',
        x: pos.x.toFixed(1), y: (pos.y + pos.r + 29).toFixed(1)
      });
      sub.textContent = id.replace('src/', '').replace(shortName(id), '').replace(/\/$/, '') ||
        'src';
      g.appendChild(sub);
      var title = svgEl('title');
      title.textContent = id + ' — PageRank ' + fmtRank(id) +
        ', in-degree ' + graph.nodes[id].inDegree +
        ', out-degree ' + graph.nodes[id].outDegree;
      g.appendChild(title);
      g.addEventListener('click', function () { selectModule(id); });
      g.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          selectModule(id);
        }
      });
      svg.appendChild(g);
      nodeEls[id] = g;
    });
  }

  /* ---------------- Highlighting ---------------- */
  function clearHighlights() {
    Object.keys(nodeEls).forEach(function (id) {
      nodeEls[id].setAttribute('class', 'node');
    });
    Object.keys(edgeEls).forEach(function (key) {
      edgeEls[key].setAttribute('class', 'edge');
    });
  }

  // highlight: { nodes: {id: className}, edges: {"from>to": className}, dimRest: bool }
  function applyHighlight(highlight) {
    clearHighlights();
    Object.keys(nodeEls).forEach(function (id) {
      var cls = highlight.nodes[id];
      nodeEls[id].setAttribute('class',
        'node' + (cls ? ' ' + cls : (highlight.dimRest ? ' dim' : '')));
    });
    Object.keys(edgeEls).forEach(function (key) {
      var cls = highlight.edges[key];
      edgeEls[key].setAttribute('class',
        'edge' + (cls ? ' ' + cls : (highlight.dimRest ? ' dim' : '')));
    });
  }

  function setResult(text) {
    document.getElementById('result').textContent = text;
  }

  /* ---------------- Module detail + source ---------------- */
  var selectedId = null;

  function listOrNone(ids) {
    return ids.length ? ids.join(', ') : 'none';
  }

  function selectModule(id) {
    selectedId = id;
    var node = graph.nodes[id];
    var detail = document.getElementById('detail');
    while (detail.firstChild) detail.removeChild(detail.firstChild);

    var heading = el('h3', null, id);
    detail.appendChild(heading);
    if (id === D.entry) heading.appendChild(el('span', 'flag muted-flag', 'entry point'));
    if (cycleMembers[id]) heading.appendChild(el('span', 'flag', 'in import cycle'));
    if (orphanSet[id]) heading.appendChild(el('span', 'flag', 'orphan'));

    var externalsHere = stats.externalImports
      .filter(function (e) { return e.from === id; })
      .map(function (e) { return e.specifier; });

    var dl = el('dl', 'detail-grid');
    var rows = [
      ['PageRank', fmtRank(id)],
      ['Lines of code', String(node.loc)],
      ['Degree', 'in ' + node.inDegree + ' · out ' + node.outDegree],
      ['Imports', listOrNone(node.imports)],
      ['Imported by', listOrNone(node.importedBy)],
      ['External imports', listOrNone(externalsHere)],
      ['Functions defined', listOrNone(node.functions)],
      ['Call sites (names)', listOrNone(node.calls)]
    ];
    rows.forEach(function (row) {
      var box = el('div');
      box.appendChild(el('dt', null, row[0]));
      box.appendChild(el('dd', null, row[1]));
      dl.appendChild(box);
    });
    detail.appendChild(dl);
    document.getElementById('source').textContent = node.source;

    var nodes = {};
    var edges = {};
    nodes[id] = 'selected';
    node.imports.forEach(function (target) {
      if (!nodes[target]) nodes[target] = 'neighbour';
      edges[id + '>' + target] = 'highlight-neighbour';
    });
    node.importedBy.forEach(function (source) {
      if (!nodes[source]) nodes[source] = 'neighbour';
      edges[source + '>' + id] = 'highlight-neighbour';
    });
    applyHighlight({ nodes: nodes, edges: edges, dimRest: true });
    setResult(id + ': imports ' + node.outDegree + ' module(s), imported by ' +
      node.inDegree + '. PageRank ' + fmtRank(id) + ' (' +
      (id === stats.mostCentral ? 'the most central module' :
        'rank ' + rankPosition(id) + ' of ' + stats.moduleCount) + ').' +
      (cycleMembers[id] ? ' This module is part of an import cycle.' : '') +
      (orphanSet[id] ? ' Nothing imports this module — it is unreachable from the entry point.' : ''));
  }

  function rankPosition(id) {
    var sorted = graph.ids.slice().sort(function (a, b) {
      return pr.ranks[b] - pr.ranks[a];
    });
    return sorted.indexOf(id) + 1;
  }

  /* ---------------- Controls ---------------- */
  function fillSelect(select, defaultId) {
    graph.ids.slice().sort().forEach(function (id) {
      var option = el('option', null, id);
      option.value = id;
      select.appendChild(option);
    });
    select.value = defaultId;
  }

  function runTraversal(kind) {
    var start = document.getElementById('traversal-start').value;
    var order = kind === 'BFS' ? C.bfs(graph, start) : C.dfs(graph, start);
    var nodes = {};
    var edges = {};
    order.forEach(function (id, i) {
      nodes[id] = i === 0 ? 'selected' : 'neighbour';
    });
    // Highlight the edges the traversal could have taken between visited nodes.
    graph.edges.forEach(function (edge) {
      if (nodes[edge.from] && nodes[edge.to]) {
        edges[edge.from + '>' + edge.to] = 'highlight-neighbour';
      }
    });
    applyHighlight({ nodes: nodes, edges: edges, dimRest: true });
    var unreachable = graph.ids.filter(function (id) {
      return order.indexOf(id) === -1;
    });
    setResult(kind + ' from ' + start + ' visited ' + order.length + ' of ' +
      stats.moduleCount + ' modules. Order: ' + order.join(' → ') + '.' +
      (unreachable.length
        ? ' Unreachable: ' + unreachable.join(', ') + '.'
        : ' Every module is reachable.'));
  }

  function runShortestPath() {
    var from = document.getElementById('path-from').value;
    var to = document.getElementById('path-to').value;
    var path = C.shortestPath(graph, from, to);
    if (path === null) {
      var nodes = {};
      nodes[from] = 'selected';
      nodes[to] = 'cycle';
      applyHighlight({ nodes: nodes, edges: {}, dimRest: true });
      setResult('No directed path from ' + from + ' to ' + to +
        ' — ' + to + ' is unreachable from ' + from +
        ' following import edges.');
      return;
    }
    var pathNodes = {};
    var pathEdges = {};
    path.forEach(function (id) { pathNodes[id] = 'path'; });
    for (var i = 0; i + 1 < path.length; i++) {
      pathEdges[path[i] + '>' + path[i + 1]] = 'highlight-path';
    }
    applyHighlight({ nodes: pathNodes, edges: pathEdges, dimRest: true });
    setResult('Shortest path (' + (path.length - 1) + ' edge' +
      (path.length - 1 === 1 ? '' : 's') + '): ' + path.join(' → ') + '.');
  }

  function runCycleHighlight() {
    var nodes = {};
    var edges = {};
    stats.cycles.forEach(function (cycle) {
      cycle.forEach(function (id) { nodes[id] = 'cycle'; });
      cycle.forEach(function (id) {
        graph.adjacency[id].forEach(function (target) {
          if (cycle.indexOf(target) !== -1) {
            edges[id + '>' + target] = 'highlight-cycle';
          }
        });
      });
    });
    applyHighlight({ nodes: nodes, edges: edges, dimRest: true });
    if (stats.cycleCount === 0) {
      setResult('Tarjan SCC found no import cycles: every strongly connected component is a single module with no self-import.');
      return;
    }
    var description = stats.cycles.map(function (cycle) {
      return cycle.join(' ↔ ');
    }).join('; ');
    setResult('Tarjan SCC found ' + stats.cycleCount + ' import cycle(s): ' +
      description + '. Each module in the cycle (transitively) imports itself, ' +
      'which is why bundlers and refactorings struggle with them.');
  }

  function wireControls() {
    fillSelect(document.getElementById('traversal-start'), D.entry);
    fillSelect(document.getElementById('path-from'), D.entry);
    fillSelect(document.getElementById('path-to'), 'src/metrics.js');
    document.getElementById('bfs-btn').addEventListener('click', function () {
      runTraversal('BFS');
    });
    document.getElementById('dfs-btn').addEventListener('click', function () {
      runTraversal('DFS');
    });
    document.getElementById('path-btn').addEventListener('click', runShortestPath);
    document.getElementById('cycle-btn').addEventListener('click', runCycleHighlight);
    document.getElementById('reset-btn').addEventListener('click', function () {
      clearHighlights();
      if (selectedId) {
        var keep = selectedId;
        selectModule(keep);
      } else {
        setResult('Highlighting cleared. Select a module, or run a traversal, path search, or cycle check.');
      }
    });
  }

  /* ---------------- Module table ---------------- */
  function renderTable() {
    var tbody = document.querySelector('#module-table tbody');
    var sorted = graph.ids.slice().sort(function (a, b) {
      return pr.ranks[b] - pr.ranks[a];
    });
    sorted.forEach(function (id) {
      var node = graph.nodes[id];
      var tr = el('tr');
      var nameCell = el('td');
      var button = el('button', 'module-link', id);
      button.type = 'button';
      button.addEventListener('click', function () {
        selectModule(id);
        document.getElementById('detail-h').scrollIntoView({ block: 'start' });
      });
      nameCell.appendChild(button);
      tr.appendChild(nameCell);
      tr.appendChild(el('td', null, String(node.loc)));
      tr.appendChild(el('td', null, String(node.functions.length)));
      tr.appendChild(el('td', null, String(node.outDegree)));
      tr.appendChild(el('td', null, String(node.inDegree)));
      tr.appendChild(el('td', null, fmtRank(id)));
      var flags = el('td');
      if (id === D.entry) flags.appendChild(el('span', 'flag muted-flag', 'entry'));
      if (cycleMembers[id]) flags.appendChild(el('span', 'flag', 'cycle'));
      if (orphanSet[id]) flags.appendChild(el('span', 'flag', 'orphan'));
      var hasExternal = stats.externalImports.some(function (e) {
        return e.from === id;
      });
      if (hasExternal) flags.appendChild(el('span', 'flag muted-flag', 'external import'));
      if (!flags.firstChild) flags.textContent = '—';
      tr.appendChild(flags);
      tbody.appendChild(tr);
    });
  }

  /* ---------------- Evaluation panel ---------------- */
  function formatValue(value) {
    if (value === null) return 'unreachable (null)';
    if (Array.isArray(value)) return value.length ? value.join(', ') : '(empty)';
    return String(value);
  }

  function renderEvaluation() {
    var evaluation = C.evaluate(graph, D.checks, D.entry);
    var summary = document.getElementById('eval-summary');
    summary.textContent = evaluation.passed + ' / ' + evaluation.total +
      ' hand-labelled checks passed' +
      (evaluation.passed === evaluation.total
        ? ' — the analyser agrees with the hand-derived labels on every check.'
        : ' — failures are listed in the table below.');
    var tbody = document.querySelector('#eval-table tbody');
    evaluation.results.forEach(function (result) {
      var tr = el('tr');
      tr.appendChild(el('td', null, result.label));
      tr.appendChild(el('td', null, formatValue(result.expected)));
      tr.appendChild(el('td', null, formatValue(result.actual)));
      tr.appendChild(el('td', result.pass ? 'pass' : 'fail',
        result.pass ? 'Pass' : 'FAIL'));
      tbody.appendChild(tr);
    });
  }

  renderStats();
  renderGraph();
  wireControls();
  renderTable();
  renderEvaluation();
  selectModule(D.entry);
})();
