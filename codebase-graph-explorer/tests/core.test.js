'use strict';
/*
 * Node test suite for core.js — the same module the browser page loads,
 * run against the same bundled codebase (data.js) the page analyses.
 * Run:  node --test tests/core.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');
const D = require('../data.js');

const graph = C.buildGraph(D.modules);

// Small synthetic graph builder for algorithm tests:
// edges: { a: ['b', 'c'], ... } — every key and target becomes a module.
function syntheticGraph(edges) {
  const ids = new Set();
  Object.keys(edges).forEach((from) => {
    ids.add(from);
    edges[from].forEach((to) => ids.add(to));
  });
  const modules = Array.from(ids).map((id) => ({
    id,
    source: (edges[id] || []).map((to) => "import './" + to + "';").join('\n')
  }));
  return C.buildGraph(modules);
}

/* ---------------- Parser: imports ---------------- */

test('parseImports recognises default, named, namespace, and side-effect imports', () => {
  const source = [
    "import React from 'react';",
    "import { a, b as c } from './util.js';",
    "import * as logger from './logger.js';",
    "import App, { helper } from './app.js';",
    "import './polyfill.js';"
  ].join('\n');
  const imports = C.parseImports(source);
  assert.deepEqual(imports.map((i) => i.specifier),
    ['react', './util.js', './logger.js', './app.js', './polyfill.js']);
  assert.deepEqual(imports[0].names, ['React']);
  assert.deepEqual(imports[1].names, ['a', 'c']);
  assert.deepEqual(imports[2].names, ['logger']);
  assert.deepEqual(imports[3].names, ['App', 'helper']);
  assert.deepEqual(imports[4].names, []);
});

test('parseImports recognises require() and ignores dynamic import()', () => {
  const source = [
    "const config = require('../config.js');",
    "const { query } = require('./db');",
    "const lazy = import('./lazy.js');"
  ].join('\n');
  const imports = C.parseImports(source);
  assert.deepEqual(imports.map((i) => i.specifier), ['../config.js', './db']);
  assert.ok(imports.every((i) => i.kind === 'require'));
});

test('external specifiers are reported and excluded from the graph', () => {
  assert.deepEqual(
    C.resolveSpecifier('src/components/App.js', 'react', graph.ids),
    { type: 'external', name: 'react' });
  assert.deepEqual(graph.externals,
    [{ from: 'src/components/App.js', specifier: 'react', kind: 'import' }]);
  assert.ok(!graph.ids.includes('react'));
  assert.deepEqual(graph.unresolved, []);
});

test('path resolution handles extensionless, folder-index, and parent paths', () => {
  const ids = graph.ids;
  assert.deepEqual(C.resolveSpecifier('src/index.js', './config', ids),
    { type: 'internal', id: 'src/config.js' });
  assert.deepEqual(C.resolveSpecifier('src/router.js', './api', ids),
    { type: 'internal', id: 'src/api/index.js' });
  assert.deepEqual(C.resolveSpecifier('src/api/client.js', '../config.js', ids),
    { type: 'internal', id: 'src/config.js' });
  assert.deepEqual(C.resolveSpecifier('src/index.js', './missing.js', ids),
    { type: 'unresolved', specifier: './missing.js' });
});

/* ---------------- Parser: functions and calls ---------------- */

test('parseFunctions finds declarations, arrows, and class methods', () => {
  const source = [
    'export function alpha(x) { return x; }',
    'const beta = (y) => y * 2;',
    'const gamma = z => z + 1;',
    'class Widget {',
    '  constructor() { this.n = 0; }',
    '  render() { return alpha(1); }',
    '  async load() { return beta(2); }',
    '}',
    'if (alpha(1)) { beta(2); }'
  ].join('\n');
  assert.deepEqual(C.parseFunctions(source),
    ['alpha', 'beta', 'gamma', 'render', 'load']);
});

test('parseCalls excludes keywords, require, and definition sites', () => {
  const source = [
    "const config = require('./config.js');",
    'function main() {',
    '  if (ready()) { start(); }',
    '  for (let i = 0; i < 3; i++) { tick(i); }',
    '  logger.info(config.load());',
    '}'
  ].join('\n');
  const calls = C.parseCalls(source);
  assert.deepEqual(calls, ['ready', 'start', 'tick', 'info', 'load']);
  assert.ok(!calls.includes('main'), 'definition site is not a call');
  assert.ok(!calls.includes('if') && !calls.includes('for'));
  assert.ok(!calls.includes('require'));
});

test('sample codebase function counts match hand counts', () => {
  assert.equal(graph.nodes['src/cache.js'].functions.length, 5);
  assert.deepEqual(graph.nodes['src/cache.js'].functions,
    ['get', 'set', 'invalidate', 'createCache', 'cacheSize']);
  assert.equal(graph.nodes['src/utils.js'].functions.length, 4);
  assert.equal(graph.nodes['src/index.js'].functions.length, 2);
});

/* ---------------- Graph construction ---------------- */

test('buildGraph dedupes edges and computes in/out degree', () => {
  const g = syntheticGraph({ a: ['b', 'b', 'c'], b: ['c'] });
  assert.deepEqual(g.adjacency.a, ['b', 'c']);
  assert.equal(g.edges.length, 3);
  assert.equal(g.nodes.c.inDegree, 2);
  assert.equal(g.nodes.a.outDegree, 2);
  assert.deepEqual(g.nodes.c.importedBy, ['a', 'b']);
});

test('sample graph shape matches hand-counted totals', () => {
  const stats = C.computeStats(graph, D.entry);
  assert.equal(stats.moduleCount, 15);
  assert.equal(stats.edgeCount, 32);
  assert.equal(stats.totalFunctions, 44);
  assert.deepEqual(stats.orphans, ['src/legacy-report.js']);
  assert.equal(stats.reachableFromEntry, 14);
});

/* ---------------- Traversals and shortest path ---------------- */

test('BFS visits level by level and reaches exactly the reachable set', () => {
  const g = syntheticGraph({ a: ['b', 'c'], b: ['d'], c: ['d'], d: [], e: ['a'] });
  assert.deepEqual(C.bfs(g, 'a'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(C.bfs(g, 'missing'), []);
  const order = C.bfs(graph, D.entry);
  assert.equal(order.length, 14);
  assert.equal(order[0], D.entry);
  assert.ok(!order.includes('src/legacy-report.js'));
  assert.equal(new Set(order).size, order.length, 'no repeats');
});

test('DFS preorder dives before it backtracks', () => {
  const g = syntheticGraph({ a: ['b', 'c'], b: ['d'], c: ['d'], d: [] });
  assert.deepEqual(C.dfs(g, 'a'), ['a', 'b', 'd', 'c']);
  const order = C.dfs(graph, D.entry);
  assert.equal(order.length, 14);
  assert.equal(new Set(order).size, 14, 'no repeats');
});

test('shortestPath returns a valid minimal path and null when unreachable', () => {
  const g = syntheticGraph({ a: ['b', 'c'], b: ['d'], c: ['e'], e: ['d'], d: [] });
  assert.deepEqual(C.shortestPath(g, 'a', 'd'), ['a', 'b', 'd']);
  assert.deepEqual(C.shortestPath(g, 'a', 'a'), ['a']);
  assert.equal(C.shortestPath(g, 'd', 'a'), null);

  const path = C.shortestPath(graph, 'src/index.js', 'src/metrics.js');
  assert.equal(path.length - 1, 4);
  for (let i = 0; i + 1 < path.length; i++) {
    assert.ok(graph.adjacency[path[i]].includes(path[i + 1]),
      path[i] + ' -> ' + path[i + 1] + ' must be a real edge');
  }
  assert.equal(C.shortestPath(graph, 'src/index.js', 'src/legacy-report.js'), null);
});

/* ---------------- Cycle detection (Tarjan SCC) ---------------- */

test('Tarjan SCC finds cycles and self-loops in a synthetic graph', () => {
  const g = syntheticGraph({
    a: ['b'], b: ['c'], c: ['a'],      // 3-cycle
    d: ['d'],                            // self-loop
    e: ['a'], f: []                      // acyclic feeders
  });
  const cycles = C.findCycles(g).map((c) => c.join(',')).sort();
  assert.deepEqual(cycles, ['a,b,c', 'd']);
  const sccs = C.stronglyConnectedComponents(g);
  assert.equal(sccs.length, 4); // {a,b,c} {d} {e} {f}
});

test('sample codebase has exactly the cache <-> metrics cycle', () => {
  assert.deepEqual(C.findCycles(graph), [['src/cache.js', 'src/metrics.js']]);
});

/* ---------------- PageRank ---------------- */

test('PageRank sums to 1 and ranks the hub first on a synthetic graph', () => {
  const g = syntheticGraph({
    a: ['hub'], b: ['hub'], c: ['hub'], hub: ['a'], d: ['a']
  });
  const pr = C.pageRank(g);
  const sum = Object.values(pr.ranks).reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, 'ranks sum to 1, got ' + sum);
  assert.equal(C.topByPageRank(pr.ranks), 'hub');
  assert.ok(pr.converged);
  assert.ok(pr.iterations > 0 && pr.iterations < 200);
});

test('PageRank on the sample codebase: config sink outranks logger', () => {
  // logger has the highest in-degree (6) but its only out-edge feeds
  // config, a dangling sink with 5 importers — so config accumulates
  // the most rank. This is the labelled evaluation's key check.
  const pr = C.pageRank(graph);
  assert.equal(graph.nodes['src/logger.js'].inDegree, 6);
  assert.equal(graph.nodes['src/config.js'].inDegree, 5);
  assert.equal(C.topByPageRank(pr.ranks), 'src/config.js');
  assert.ok(pr.ranks['src/config.js'] > pr.ranks['src/logger.js']);
  const sum = Object.values(pr.ranks).reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

/* ---------------- Evaluation guard ---------------- */

test('all hand-labelled evaluation checks pass', () => {
  const evaluation = C.evaluate(graph, D.checks, D.entry);
  const failures = evaluation.results.filter((r) => !r.pass)
    .map((r) => r.id + ': expected ' + JSON.stringify(r.expected) +
      ', got ' + JSON.stringify(r.actual));
  assert.deepEqual(failures, []);
  assert.equal(evaluation.passed, evaluation.total);
  assert.ok(evaluation.total >= 15);
});
