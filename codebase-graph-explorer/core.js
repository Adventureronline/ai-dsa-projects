/*
 * Codebase Graph Explorer — core logic.
 * UMD module: works in the browser (window.CodebaseGraph) and in Node
 * (module.exports), so the exact code the page runs is the code the
 * tests exercise. No dependencies, no network calls.
 *
 * HONEST SCOPE: the "parser" here is regex-based static analysis, NOT a
 * full AST. It recognises common import/require/function/call shapes and
 * will miss or misread exotic syntax (dynamic import(), re-export
 * chains through variables, computed require(), functions assigned to
 * object properties, calls inside strings/comments, and so on). That
 * tradeoff — a dependency-free analyser that runs anywhere — is labelled
 * in the UI and README rather than hidden.
 *
 * Contents:
 *   - regex extraction of imports/requires, function definitions, calls
 *   - relative-path resolution to module ids (+.js, /index.js)
 *   - directed dependency graph (deduped edges, in/out degree)
 *   - BFS order, DFS order, BFS shortest path (with unreachable case)
 *   - cycle detection via Tarjan strongly connected components
 *   - PageRank (damping 0.85, power iteration to convergence)
 *   - summary stats + hand-labelled evaluation checks
 */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    global.CodebaseGraph = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Regex-based extraction (not an AST — see header)                    */
  /* ------------------------------------------------------------------ */

  var KEYWORDS = {
    if: true, for: true, while: true, switch: true, catch: true,
    return: true, function: true, typeof: true, new: true, delete: true,
    void: true, in: true, of: true, instanceof: true, else: true,
    do: true, await: true, yield: true, constructor: true, require: true
  };

  function uniqueInOrder(list) {
    var seen = {};
    var out = [];
    list.forEach(function (item) {
      if (!seen[item]) { seen[item] = true; out.push(item); }
    });
    return out;
  }

  /**
   * Extract import/require specifiers from source text.
   * Recognises:
   *   import name from './x'      import { a, b as c } from './x'
   *   import name, { a } from './x'   import * as ns from './x'
   *   import './x'                export { a } from './x'
   *   require('./x')  (anywhere, e.g. const x = require('./x'))
   * Returns [{ specifier, kind, names }] in source order, deduped by
   * specifier+kind. `names` are the imported binding names (best effort).
   * Dynamic import('./x') is intentionally NOT matched (documented limit).
   */
  function parseImports(source) {
    var results = [];
    var seen = {};
    function add(specifier, kind, names) {
      var key = kind + '|' + specifier;
      if (seen[key]) return;
      seen[key] = true;
      results.push({ specifier: specifier, kind: kind, names: names || [] });
    }
    function bindingNames(clause) {
      if (!clause) return [];
      var names = [];
      var brace = clause.match(/\{([^}]*)\}/);
      var head = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
      if (head) {
        var star = head.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/);
        if (star) names.push(star[1]);
        else if (/^[A-Za-z_$][\w$]*$/.test(head)) names.push(head);
      }
      if (brace) {
        brace[1].split(',').forEach(function (part) {
          var p = part.trim();
          if (!p) return;
          var asParts = p.split(/\s+as\s+/);
          names.push(asParts[asParts.length - 1].trim());
        });
      }
      return names;
    }

    var m;
    // import <clause> from '<spec>'  /  export <clause> from '<spec>'
    var fromRe = /\b(import|export)\s+([^'";]+?)\s+from\s*['"]([^'"]+)['"]/g;
    while ((m = fromRe.exec(source)) !== null) {
      add(m[3], m[1], bindingNames(m[2]));
    }
    // import '<spec>'  (side-effect import; the negative lookahead keeps
    // dynamic import('...') out, since that is a call, not a declaration)
    var sideRe = /\bimport\s*(?!\()\s*['"]([^'"]+)['"]/g;
    while ((m = sideRe.exec(source)) !== null) {
      add(m[1], 'import', []);
    }
    // require('<spec>')
    var reqRe = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    while ((m = reqRe.exec(source)) !== null) {
      add(m[1], 'require', []);
    }
    return results;
  }

  /**
   * Extract defined function names:
   *   function name(...) / async function name(...) / export function name
   *   const|let|var name = (...) => ... / name = x => ... / async variants
   *   const name = function (...) {...}
   *   class methods: an indented `name(args) {` line (constructor excluded)
   * Deduped, in first-appearance order. Object-literal methods and
   * property assignments (obj.fn = () => ...) are not recognised.
   */
  function parseFunctions(source) {
    var found = []; // {name, index}
    var m;
    var declRe = /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/g;
    while ((m = declRe.exec(source)) !== null) {
      found.push({ name: m[1], index: m.index });
    }
    var arrowRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/g;
    while ((m = arrowRe.exec(source)) !== null) {
      found.push({ name: m[1], index: m.index });
    }
    var exprRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?function\s*\(/g;
    while ((m = exprRe.exec(source)) !== null) {
      found.push({ name: m[1], index: m.index });
    }
    // Class methods: line starts (after indent) with name(args) {
    var methodRe = /^[ \t]+(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/gm;
    while ((m = methodRe.exec(source)) !== null) {
      if (!KEYWORDS[m[1]]) found.push({ name: m[1], index: m.index });
    }
    found.sort(function (a, b) { return a.index - b.index; });
    return uniqueInOrder(found.map(function (f) { return f.name; }));
  }

  /**
   * Extract call-site names: an identifier immediately followed by '('.
   * Excludes keywords, require(), and definition sites themselves
   * (`function name(`, class-method definition lines). Method calls are
   * reported by method name only (logger.info(...) -> "info"), because a
   * regex cannot know the receiver's type — another labelled limit.
   * Deduped, in first-appearance order.
   */
  function parseCalls(source) {
    // Positions that are definitions, so they are not counted as calls.
    var definitionStarts = {};
    var m;
    var declRe = /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/g;
    while ((m = declRe.exec(source)) !== null) {
      definitionStarts[m.index + m[0].indexOf(m[1])] = true;
    }
    var methodRe = /^([ \t]+(?:async\s+)?)([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/gm;
    while ((m = methodRe.exec(source)) !== null) {
      if (!KEYWORDS[m[2]]) definitionStarts[m.index + m[1].length] = true;
    }
    var calls = [];
    var callRe = /([A-Za-z_$][\w$]*)\s*\(/g;
    while ((m = callRe.exec(source)) !== null) {
      var name = m[1];
      if (KEYWORDS[name]) continue;
      if (definitionStarts[m.index]) continue;
      calls.push(name);
    }
    return uniqueInOrder(calls);
  }

  /* ------------------------------------------------------------------ */
  /* Path resolution                                                     */
  /* ------------------------------------------------------------------ */

  function dirname(id) {
    var i = id.lastIndexOf('/');
    return i === -1 ? '' : id.slice(0, i);
  }

  // Normalise a/b/../c style paths (no leading slash handling needed:
  // module ids in this project are repo-relative).
  function normalizePath(path) {
    var parts = path.split('/');
    var out = [];
    parts.forEach(function (part) {
      if (part === '' || part === '.') return;
      if (part === '..') out.pop();
      else out.push(part);
    });
    return out.join('/');
  }

  /**
   * Resolve an import specifier from `importerId` against known module ids.
   * Bare specifiers ('react', 'lodash') are external. Relative specifiers
   * resolve against the importer's directory, trying the exact path, then
   * + '.js', then + '/index.js'. Returns one of:
   *   { type: 'internal', id } | { type: 'external', name }
   *   | { type: 'unresolved', specifier }
   */
  function resolveSpecifier(importerId, specifier, moduleIds) {
    if (specifier.charAt(0) !== '.' && specifier.charAt(0) !== '/') {
      return { type: 'external', name: specifier };
    }
    var base = specifier.charAt(0) === '/'
      ? normalizePath(specifier)
      : normalizePath(dirname(importerId) + '/' + specifier);
    var known = {};
    moduleIds.forEach(function (id) { known[id] = true; });
    var candidates = [base, base + '.js', base + '/index.js'];
    for (var i = 0; i < candidates.length; i++) {
      if (known[candidates[i]]) return { type: 'internal', id: candidates[i] };
    }
    return { type: 'unresolved', specifier: specifier };
  }

  /* ------------------------------------------------------------------ */
  /* Graph construction                                                  */
  /* ------------------------------------------------------------------ */

  /**
   * Build the dependency graph from modules: [{ id, source }].
   * Edge A -> B means "A imports B". Duplicate imports of the same module
   * collapse to one edge. External and unresolved specifiers are reported
   * separately and never become nodes.
   */
  function buildGraph(modules) {
    var ids = modules.map(function (mod) { return mod.id; });
    var nodes = {};
    var adjacency = {};
    var reverse = {};
    ids.forEach(function (id) {
      adjacency[id] = [];
      reverse[id] = [];
    });

    var externals = [];
    var unresolved = [];
    var edges = [];

    modules.forEach(function (mod) {
      var imports = parseImports(mod.source);
      var internalTargets = [];
      imports.forEach(function (imp) {
        var resolved = resolveSpecifier(mod.id, imp.specifier, ids);
        if (resolved.type === 'internal') {
          if (internalTargets.indexOf(resolved.id) === -1) {
            internalTargets.push(resolved.id);
          }
        } else if (resolved.type === 'external') {
          externals.push({ from: mod.id, specifier: resolved.name, kind: imp.kind });
        } else {
          unresolved.push({ from: mod.id, specifier: imp.specifier, kind: imp.kind });
        }
      });
      internalTargets.sort();
      adjacency[mod.id] = internalTargets;
      internalTargets.forEach(function (target) {
        reverse[target].push(mod.id);
        edges.push({ from: mod.id, to: target });
      });
      var lines = mod.source.split('\n');
      nodes[mod.id] = {
        id: mod.id,
        source: mod.source,
        loc: lines.filter(function (l) { return l.trim() !== ''; }).length,
        totalLines: lines.length,
        functions: parseFunctions(mod.source),
        calls: parseCalls(mod.source),
        imports: internalTargets.slice(),
        rawImports: imports
      };
    });

    ids.forEach(function (id) {
      reverse[id].sort();
      nodes[id].importedBy = reverse[id].slice();
      nodes[id].outDegree = adjacency[id].length;
      nodes[id].inDegree = reverse[id].length;
    });
    edges.sort(function (a, b) {
      return a.from === b.from ? (a.to < b.to ? -1 : 1) : (a.from < b.from ? -1 : 1);
    });

    return {
      ids: ids.slice(),
      nodes: nodes,
      adjacency: adjacency,
      reverse: reverse,
      edges: edges,
      externals: externals,
      unresolved: unresolved
    };
  }

  /* ------------------------------------------------------------------ */
  /* Traversals + shortest path                                          */
  /* ------------------------------------------------------------------ */

  // Breadth-first visit order from `start` (following import edges).
  // Neighbours are visited in sorted order, so the result is deterministic.
  function bfs(graph, start) {
    if (!graph.nodes[start]) return [];
    var visited = {};
    var order = [];
    var queue = [start];
    visited[start] = true;
    while (queue.length > 0) {
      var current = queue.shift();
      order.push(current);
      graph.adjacency[current].forEach(function (next) {
        if (!visited[next]) { visited[next] = true; queue.push(next); }
      });
    }
    return order;
  }

  // Depth-first preorder from `start` (recursive formulation; module
  // graphs here are small, and recursion mirrors the textbook definition).
  function dfs(graph, start) {
    if (!graph.nodes[start]) return [];
    var visited = {};
    var order = [];
    (function visit(id) {
      visited[id] = true;
      order.push(id);
      graph.adjacency[id].forEach(function (next) {
        if (!visited[next]) visit(next);
      });
    })(start);
    return order;
  }

  /**
   * Shortest directed path from `from` to `to` (fewest edges), via BFS
   * with parent pointers. Returns an array of module ids including both
   * endpoints, [from] when from === to, or null when unreachable.
   */
  function shortestPath(graph, from, to) {
    if (!graph.nodes[from] || !graph.nodes[to]) return null;
    if (from === to) return [from];
    var parent = {};
    var visited = {};
    var queue = [from];
    visited[from] = true;
    while (queue.length > 0) {
      var current = queue.shift();
      var neighbours = graph.adjacency[current];
      for (var i = 0; i < neighbours.length; i++) {
        var next = neighbours[i];
        if (visited[next]) continue;
        visited[next] = true;
        parent[next] = current;
        if (next === to) {
          var path = [to];
          var step = to;
          while (step !== from) { step = parent[step]; path.unshift(step); }
          return path;
        }
        queue.push(next);
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Cycle detection — Tarjan's SCC algorithm                            */
  /* ------------------------------------------------------------------ */

  /**
   * Strongly connected components via Tarjan's algorithm (single DFS,
   * discovery indices + lowlinks + an explicit stack). Components are
   * returned with members sorted; component order follows discovery.
   */
  function stronglyConnectedComponents(graph) {
    var index = {};
    var lowlink = {};
    var onStack = {};
    var stack = [];
    var components = [];
    var counter = 0;

    function strongConnect(v) {
      index[v] = counter;
      lowlink[v] = counter;
      counter++;
      stack.push(v);
      onStack[v] = true;
      graph.adjacency[v].forEach(function (w) {
        if (index[w] === undefined) {
          strongConnect(w);
          lowlink[v] = Math.min(lowlink[v], lowlink[w]);
        } else if (onStack[w]) {
          lowlink[v] = Math.min(lowlink[v], index[w]);
        }
      });
      if (lowlink[v] === index[v]) {
        var component = [];
        var w;
        do {
          w = stack.pop();
          onStack[w] = false;
          component.push(w);
        } while (w !== v);
        component.sort();
        components.push(component);
      }
    }

    graph.ids.forEach(function (id) {
      if (index[id] === undefined) strongConnect(id);
    });
    return components;
  }

  // A cycle is an SCC of size > 1, or a single module that imports itself.
  function findCycles(graph) {
    return stronglyConnectedComponents(graph).filter(function (component) {
      if (component.length > 1) return true;
      var only = component[0];
      return graph.adjacency[only].indexOf(only) !== -1;
    });
  }

  /* ------------------------------------------------------------------ */
  /* PageRank                                                            */
  /* ------------------------------------------------------------------ */

  /**
   * PageRank by power iteration: PR(v) = (1-d)/N + d * sum over u->v of
   * PR(u)/outDegree(u). Dangling nodes (out-degree 0) redistribute their
   * rank uniformly, which keeps the total at exactly 1. Iterates until
   * the largest per-node change drops below `tolerance` (default 1e-10)
   * or `maxIterations` is hit; the iteration count is reported so the
   * convergence claim is checkable, not asserted.
   */
  function pageRank(graph, options) {
    var opts = options || {};
    var damping = opts.damping !== undefined ? opts.damping : 0.85;
    var tolerance = opts.tolerance !== undefined ? opts.tolerance : 1e-10;
    var maxIterations = opts.maxIterations !== undefined ? opts.maxIterations : 1000;
    var ids = graph.ids;
    var n = ids.length;
    if (n === 0) return { ranks: {}, iterations: 0, converged: true, damping: damping };

    var ranks = {};
    ids.forEach(function (id) { ranks[id] = 1 / n; });

    var iterations = 0;
    var converged = false;
    while (iterations < maxIterations) {
      var danglingSum = 0;
      ids.forEach(function (id) {
        if (graph.adjacency[id].length === 0) danglingSum += ranks[id];
      });
      var next = {};
      ids.forEach(function (id) {
        next[id] = (1 - damping) / n + damping * (danglingSum / n);
      });
      ids.forEach(function (id) {
        var out = graph.adjacency[id];
        if (out.length === 0) return;
        var share = damping * ranks[id] / out.length;
        out.forEach(function (target) { next[target] += share; });
      });
      var maxDelta = 0;
      ids.forEach(function (id) {
        maxDelta = Math.max(maxDelta, Math.abs(next[id] - ranks[id]));
      });
      ranks = next;
      iterations++;
      if (maxDelta < tolerance) { converged = true; break; }
    }
    return { ranks: ranks, iterations: iterations, converged: converged, damping: damping };
  }

  function topByPageRank(ranks) {
    var best = null;
    Object.keys(ranks).sort().forEach(function (id) {
      if (best === null || ranks[id] > ranks[best]) best = id;
    });
    return best;
  }

  /* ------------------------------------------------------------------ */
  /* Stats + labelled evaluation                                         */
  /* ------------------------------------------------------------------ */

  /**
   * Summary statistics. `entryId` is excluded from the orphan list: the
   * entry point is *supposed* to have in-degree 0; an orphan is any other
   * module nothing imports (dead code, or code only reached dynamically).
   */
  function computeStats(graph, entryId, pr) {
    var ranks = (pr || pageRank(graph)).ranks;
    var cycles = findCycles(graph);
    var orphans = graph.ids.filter(function (id) {
      return id !== entryId && graph.nodes[id].inDegree === 0;
    }).sort();
    var totalLoc = 0;
    var totalFunctions = 0;
    var totalCalls = 0;
    graph.ids.forEach(function (id) {
      totalLoc += graph.nodes[id].loc;
      totalFunctions += graph.nodes[id].functions.length;
      totalCalls += graph.nodes[id].calls.length;
    });
    var externalNames = uniqueInOrder(graph.externals.map(function (e) { return e.specifier; })).sort();
    var mostCentral = topByPageRank(ranks);
    return {
      moduleCount: graph.ids.length,
      totalLoc: totalLoc,
      totalFunctions: totalFunctions,
      totalCallSites: totalCalls,
      edgeCount: graph.edges.length,
      externalImports: graph.externals.slice(),
      externalNames: externalNames,
      unresolved: graph.unresolved.slice(),
      cycles: cycles,
      cycleCount: cycles.length,
      orphans: orphans,
      mostCentral: mostCentral,
      mostCentralRank: mostCentral ? ranks[mostCentral] : 0,
      reachableFromEntry: entryId ? bfs(graph, entryId).length : 0
    };
  }

  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    var sa = a.slice().sort();
    var sb = b.slice().sort();
    return sa.every(function (v, i) { return v === sb[i]; });
  }

  /**
   * Run hand-labelled checks against the graph. Each check:
   *   { id, label, type, expected, ...params }
   * Types: cycleMembers, shortestPathLength (expected null = unreachable),
   * bfsReachableCount, dfsReachableCount, topPageRank, orphans,
   * functionCount, externalImports, edgeCount, moduleCount.
   * Returns { results: [{id,label,expected,actual,pass}], passed, total }.
   */
  function evaluate(graph, checks, entryId) {
    var pr = pageRank(graph);
    var stats = computeStats(graph, entryId, pr);
    var results = checks.map(function (check) {
      var actual;
      var pass;
      switch (check.type) {
        case 'cycleMembers': {
          var members = [];
          stats.cycles.forEach(function (c) { members = members.concat(c); });
          actual = members.sort();
          pass = sameSet(actual, check.expected);
          break;
        }
        case 'shortestPathLength': {
          var path = shortestPath(graph, check.from, check.to);
          actual = path === null ? null : path.length - 1;
          pass = actual === check.expected;
          break;
        }
        case 'bfsReachableCount':
          actual = bfs(graph, check.from).length;
          pass = actual === check.expected;
          break;
        case 'dfsReachableCount':
          actual = dfs(graph, check.from).length;
          pass = actual === check.expected;
          break;
        case 'topPageRank':
          actual = stats.mostCentral;
          pass = actual === check.expected;
          break;
        case 'orphans':
          actual = stats.orphans;
          pass = sameSet(actual, check.expected);
          break;
        case 'functionCount':
          actual = graph.nodes[check.module] ? graph.nodes[check.module].functions.length : null;
          pass = actual === check.expected;
          break;
        case 'externalImports':
          actual = stats.externalNames;
          pass = sameSet(actual, check.expected);
          break;
        case 'edgeCount':
          actual = stats.edgeCount;
          pass = actual === check.expected;
          break;
        case 'moduleCount':
          actual = stats.moduleCount;
          pass = actual === check.expected;
          break;
        default:
          actual = 'unknown check type: ' + check.type;
          pass = false;
      }
      return {
        id: check.id, label: check.label, type: check.type,
        expected: check.expected, actual: actual, pass: pass
      };
    });
    return {
      results: results,
      passed: results.filter(function (r) { return r.pass; }).length,
      total: results.length
    };
  }

  return {
    parseImports: parseImports,
    parseFunctions: parseFunctions,
    parseCalls: parseCalls,
    resolveSpecifier: resolveSpecifier,
    buildGraph: buildGraph,
    bfs: bfs,
    dfs: dfs,
    shortestPath: shortestPath,
    stronglyConnectedComponents: stronglyConnectedComponents,
    findCycles: findCycles,
    pageRank: pageRank,
    topByPageRank: topByPageRank,
    computeStats: computeStats,
    evaluate: evaluate
  };
});
