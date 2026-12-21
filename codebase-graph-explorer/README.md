# Codebase Graph Explorer

Static analysis of a JavaScript codebase, in the browser: a regex-based
import parser builds the module dependency graph, then BFS, DFS, shortest
path, Tarjan strongly-connected-components cycle detection, and PageRank
answer the questions every engineer asks of an unfamiliar codebase — what
depends on what, where are the import cycles, what is dead code, and which
module is too central to touch casually. Vanilla JavaScript, no libraries,
no CDNs, no network calls.

**Author:** Adventurer · [GitHub](https://github.com/Adventureronline) ·
[LinkedIn](https://www.linkedin.com/in/adventurer-b86841457/)

**Honest scope, up front:** the parser is **regex-based static analysis,
not a full AST**. It recognises common `import`/`require`/function/call
shapes and will miss or misread exotic syntax. That limitation is labelled
in the UI and detailed under [Honest limits](#honest-limits) — production
tools parse a real AST for exactly this reason.

## What it does

- **Bundled sample codebase** (`data.js`): 15 small modules shaped like a
  real app — entry point, router, auth, database, cache, metrics, an
  `api/` folder with a barrel `index.js`, utilities, logger, config,
  validation, a UI component — with deliberate teaching cases: a real
  import cycle (`src/cache.js` ↔ `src/metrics.js`), an orphan module
  nothing imports (`src/legacy-report.js`), an external import (`react`,
  reported but excluded from the graph), and mixed module styles (default,
  named, namespace, extensionless, and folder-index ES imports plus one
  CommonJS `require()`).
- **Regex parser** (`core.js`): extracts imports/requires with binding
  names, defined functions (declarations, arrow functions, class methods),
  and call-site names (keywords, `require`, and definition sites excluded).
  Relative specifiers resolve against the importer's directory, trying the
  exact path, then `+.js`, then `/index.js`; bare specifiers are external.
- **Graph algorithms from scratch**: deduped directed edges with in/out
  degree, BFS order, DFS preorder, BFS shortest path with parent pointers
  (including the unreachable case), cycle detection via **Tarjan's SCC
  algorithm** (SCCs of size > 1 plus self-loops), and **PageRank**
  (damping 0.85, dangling modules redistribute uniformly, power iteration
  to a 1e-10 tolerance with the iteration count reported).
- **Interactive SVG graph**: circular layout, nodes sized and shaded by
  PageRank, directed edges with arrowheads, keyboard-accessible nodes.
  Clicking a module shows its imports, imported-by, functions, call sites,
  LOC, degree, and PageRank, highlights its neighbourhood, and displays
  its source in a `<pre>` via `textContent`. Controls run/highlight BFS,
  DFS, shortest path between any two modules, and the import cycle. A
  per-module table (sorted by PageRank) carries the same data in text.
- **Labelled evaluation panel**: 17 hand-labelled checks (cycle members,
  shortest-path lengths including one unreachable pair, BFS/DFS
  reachability from the entry, top-PageRank module, orphan, external
  imports, function-count spot checks, module/edge totals) computed live
  with a per-check pass/fail table.

## Architecture

| File | Role |
| --- | --- |
| `core.js` | All analysis as a dependency-free **UMD module** — the browser loads it as `window.CodebaseGraph`, Node `require()`s the identical file for tests. Parser, path resolution, graph builder, BFS/DFS/shortest path, Tarjan SCC, PageRank, stats, evaluation. |
| `data.js` | UMD module (`window.SampleCodebase`): the 15 sample modules as source strings, the entry-point id, and the 17 hand-labelled checks. Nothing in it is executed. |
| `index.html` | Semantic, accessible page structure; honest-scope note, stats, SVG graph with text/table equivalents, evaluation panel, limits. |
| `app.js` | UI wiring only: renders stats/graph/table/evaluation via DOM APIs and `textContent` (no `innerHTML` with source text), handles selection and highlight controls. No algorithm code. |
| `styles.css` | Dark-smoke theme with a subtle red accent (`#e5484d`), system fonts, responsive. |
| `tests/core.test.js` | Node test suite (`node:test`) over `core.js` + `data.js`. |

Because the page and the tests share `core.js` and `data.js`, the code
that is tested is exactly the code that ships — there is no second
implementation to drift.

## Complexity

V modules, E import edges, I PageRank iterations.

| Operation | Cost |
| --- | --- |
| Parse + build graph | O(total source length + E) |
| BFS / DFS / shortest path | O(V + E) |
| Tarjan SCC cycle detection | O(V + E) |
| PageRank | O(I · (V + E)) |
| Memory | O(V + E) |

## Measured results

Measured in Node v24 on the build machine by running the shipped
`core.js` over the shipped `data.js`; the page recomputes every number
live in the visitor's browser.

| Metric | Measured |
| --- | ---: |
| Modules | 15 |
| Lines of code (non-blank) | 288 |
| Functions defined | 44 |
| Distinct call-site names extracted | 78 |
| Internal import edges | 32 |
| External imports | 1 (`react`, from `src/components/App.js`) |
| Unresolved relative imports | 0 |
| Import cycles | 1 — `src/cache.js` ↔ `src/metrics.js` |
| Orphan modules | 1 — `src/legacy-report.js` |
| Reachable from entry (`src/index.js`) | 14 / 15 |
| PageRank convergence | 22 iterations (damping 0.85, tolerance 1e-10) |
| Labelled evaluation | **17 / 17 checks passed** |

Top modules by PageRank:

| Module | PageRank | In-degree | Out-degree |
| --- | ---: | ---: | ---: |
| `src/config.js` | 0.2034 | 5 | 0 |
| `src/logger.js` | 0.1208 | 6 | 1 |
| `src/utils.js` | 0.1056 | 4 | 0 |
| `src/cache.js` | 0.0836 | 3 | 2 |
| `src/metrics.js` | 0.0788 | 2 | 2 |

The instructive result is the top row: `logger.js` has the highest
in-degree (6 importers), but its only out-edge points at `config.js`, so
all of logger's rank flows into config — which is also a dangling sink
(out-degree 0) with 5 importers of its own. Config therefore accumulates
the most rank despite fewer importers. PageRank rewards being depended on
by well-connected modules, not raw in-degree; the hand-labelled evaluation
encodes exactly this expectation.

Shortest path example: `src/index.js` → `src/components/App.js` →
`src/api/users.js` → `src/api/client.js` → `src/metrics.js` (4 edges),
while `src/index.js` → `src/legacy-report.js` is unreachable, as expected
for an orphan.

## Tests

17 tests, all passing (`node --test tests/core.test.js`, ~0.15 s):

- Import parsing: default/named/namespace/side-effect imports with binding
  names, `require()`, dynamic `import()` correctly ignored
- External specifiers reported and excluded; path resolution for
  extensionless, folder-index (`./api` → `src/api/index.js`), and `../`
  paths; unresolved specifiers flagged
- Function extraction (declarations, arrows, class methods, constructor
  excluded) and call extraction (keywords, `require`, and definition sites
  excluded)
- Graph construction: edge dedup, in/out degree; sample totals match
  hand counts (15 modules, 32 edges, 44 functions, 1 orphan, 14 reachable)
- BFS level order and DFS preorder on synthetic graphs; reachability and
  no-repeat invariants on the sample
- Shortest path: minimal valid path (every hop a real edge), identity
  path, unreachable → `null`
- Tarjan SCC: 3-cycle and self-loop detection on a synthetic graph;
  exactly the cache ↔ metrics cycle in the sample
- PageRank: sums to 1, hub ranks first on a synthetic graph, converged;
  config sink outranks logger on the sample
- **Evaluation guard**: all 17 hand-labelled checks pass

## Run locally

No build step and no dependencies. Either open `index.html` directly, or
serve the folder:

```sh
cd codebase-graph-explorer
python3 -m http.server 8000
# then visit http://localhost:8000
```

Tests (Node ≥ 18):

```sh
node --test tests/core.test.js
```

## Honest limits

- **Regex, not an AST.** Dynamic `import()`, computed `require()`,
  re-exports through variables, object-literal methods, property-assigned
  functions, and calls inside strings or comments are missed or misread.
  Production tools (dependency-cruiser, madge, the TypeScript compiler
  API) parse a real AST for exactly this reason; this project trades that
  correctness for a dependency-free analyser that runs anywhere, and says
  so in the UI.
- **Call sites are names, not resolved references.** `logger.info(...)`
  is reported as a call to `info`; a regex cannot know the receiver's
  type, so there is no cross-module call graph — only the import graph is
  exact, and only for recognised syntax.
- **One bundled codebase.** Fifteen hand-written modules demonstrate the
  algorithms; they are not a benchmark. Analysing a real repository would
  need a file-system walker and an AST parser on top of the same graph
  algorithms.
- **PageRank is a centrality heuristic**, not a measure of importance or
  quality — a config sink ranks first here precisely because everything
  flows into it and nothing flows out.
- LOC counts non-blank lines of the bundled sources, comments included;
  it is a size indicator, not a quality metric.
