# AI + DSA Projects

Systems built from scratch in the browser by **Adventurer** — AI & Software
Engineer | LLMs, DSA & Machine Learning | Open to Remote Roles & Relocation Abroad.

- GitHub: https://github.com/Adventureronline
- LinkedIn: https://www.linkedin.com/in/adventurer-b86841457/

Each project is browser-only vanilla HTML/CSS/JavaScript: no libraries, no
backend, no network calls. Every project pairs a classical data structure or
algorithm with a modern AI concept, ships with unit tests, and labels its
limits honestly (measured numbers only, no invented metrics).

## Projects

### 1. Search Engine From Scratch

[`search-engine-from-scratch/`](search-engine-from-scratch/)

A complete search engine over a bundled 80-document corpus: inverted index,
BM25 ranking blended with TF-IDF vector similarity (sparse term vectors,
explicitly not neural embeddings), trie autocomplete, edit-distance spelling
correction, heap top-k selection, highlighted snippets, index statistics, and
a live relevance evaluation panel (precision@5, recall@5, MRR) computed in
the browser from a labelled query set.

- Live link: https://ai-dsa-projects.vercel.app/search-engine-from-scratch/

### 2. Neural Vector Database

[`neural-vector-database/`](neural-vector-database/)

A vector database built from scratch in the browser: embedding storage,
similarity search, and approximate nearest-neighbour indexing, with the same
emphasis on measured behaviour and honest limits.

- Live link: https://neural-vector-database.vercel.app/

### 3. Codebase Graph Explorer

[`codebase-graph-explorer/`](codebase-graph-explorer/)

Static analysis of a bundled 15-module JavaScript codebase in the browser:
regex-based import parsing (labelled honestly — not a full AST) builds the
module dependency graph, then BFS, DFS, shortest path, Tarjan SCC cycle
detection, and PageRank surface the deliberate import cycle
(`cache.js` ↔ `metrics.js`), the orphan module, the external `react`
import, and the most central module — all verified live against 17
hand-labelled checks, with an interactive SVG graph.

- Live link: https://codebase-graph-explorer.vercel.app/

### 4. Neural Network Playground From Scratch

[`neural-network-playground/`](neural-network-playground/)

An MLP implemented from scratch — forward pass, hand-derived backprop,
mini-batch SGD with momentum, tanh/ReLU/sigmoid — training live in the browser
on seeded synthetic 2D datasets (moons, circles, XOR, spiral) with a
decision-boundary canvas and loss/accuracy curves. Measured test accuracy
(hidden [8,8], tanh, BCE, seed 42, 300 epochs): XOR 100%, circles 99%,
moons 96%, spiral 85%. Gradient check against numerical gradients: max
relative error 1.28e-9.

- Live link: https://neural-network-playground-blush.vercel.app/

### 5. Pathfinding Visualizer

[`pathfinding-visualizer/`](pathfinding-visualizer/)

BFS, DFS, Dijkstra, A* (Manhattan heuristic), and Greedy Best-First implemented
from scratch — including the binary heap — on an editable 25×17 grid with
walls, weighted terrain (cost 5), and seeded recursive-division mazes.
Measured on 10 seeded mazes (5 unweighted, 5 weighted): Dijkstra and A* both
optimal (avg cost 42.4, cross-checked on every maze), A* expanding 109.8 nodes
vs Dijkstra's 162.3; Greedy expands fewest (63.8) but is suboptimal on 6/10
(+18.0% excess); DFS suboptimal on 10/10 (+41.1%).

- Live link: https://pathfinding-visualizer-pi-sage.vercel.app/

### 6. Sorting Algorithm Benchmark

[`sorting-benchmark/`](sorting-benchmark/)

Quicksort (median-of-three pivot, Lomuto partition), mergesort, heapsort,
insertion sort, and timsort-lite (run detection + insertion extension +
pairwise merge — a labelled simplification of Timsort, not CPython's full
version) implemented from scratch in the browser, each instrumented with
exact comparison/swap/write counters. Bar visualizer with step replay,
benchmark across five seeded distributions (random, sorted, reverse,
nearly-sorted, many-duplicates) at n=100..5000 with median timing labelled
indicative, and a complexity-verification panel checking empirical
doubling ratios against theory. Measured at n=1000, seed 42: insertion and
timsort-lite need exactly 999 comparisons on sorted input (timsort-lite also
999 on reverse), mergesort fewest on random (8,724), quicksort degrades to
56,018 on many-duplicates (Lomuto equal keys) and costs more on
nearly-sorted (17,421) than random (10,436); all 25 growth ratios match
theory within ±15% at base 1000, with small-base deviations flagged
honestly.

- Live link: https://sorting-benchmark.vercel.app/

## Running locally

Serve the folder with any static file server, for example:

```bash
cd ai-dsa-projects
python3 -m http.server 8000
# open http://localhost:8000/
```

Opening `index.html` directly from disk also works, since the projects make
no network calls.
