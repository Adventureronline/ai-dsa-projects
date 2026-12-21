# Pathfinding Visualizer

**AI + DSA Projects · Project 5** — BFS, DFS, Dijkstra, A*, and Greedy
Best-First Search implemented **from scratch** in vanilla JavaScript
(including the binary heap and the seeded RNG), running on an editable
weighted grid in the browser. Draw walls and cost-5 terrain, generate seeded
recursive-division mazes, watch each algorithm expand node by node, and read
the measured optimality comparison. No libraries, no CDN, no network calls,
no API keys.

**Live demo:** _to be added at deploy_

Built by **Adventurer** — AI & Software Engineer | LLMs, DSA & Machine
Learning | Open to Remote Roles & Relocation Abroad.
[GitHub](https://github.com/Adventureronline) ·
[LinkedIn](https://www.linkedin.com/in/adventurer-b86841457/)

## What it proves

- **Five searches, one honest comparison.** Dijkstra and A* are optimal on
  every benchmark maze (cross-checked against each other, never merely
  asserted); A* proves it while expanding **109.8 nodes on average vs
  Dijkstra's 162.3**. Greedy expands the fewest (**63.8**) and pays for it:
  suboptimal on **6/10** mazes, **+18.0%** average excess cost. DFS is
  suboptimal on **10/10** (+41.1%). BFS is optimal on the unweighted half and
  suboptimal on **3/5** weighted mazes — minimising steps stops meaning
  minimising cost once terrain costs 5. Exact table below.
- **The data structures are hand-built too:** a binary heap with lazy deletion
  (no decrease-key) under Dijkstra/A*/Greedy, a mulberry32 seeded RNG, and
  recursive-division maze generation with the parity construction that
  guarantees solvability.
- **A subtlety measured, not hidden:** a pure recursive-division maze is a
  *perfect* maze (exactly one path between any two cells), so all five
  algorithms would trivially tie. The benchmark therefore carves loops
  (removes 10% of interior walls, seeded) to create real route choices — and
  a test pins the perfect-maze property so the reasoning stays verifiable.

## Features

- **Grid editor (25×17):** click/drag tools for wall, weighted terrain
  (entering costs 5), start, goal, and erase; touch works via pointer events.
- **Five algorithms from scratch:** BFS (queue), DFS (explicit stack),
  Dijkstra, A* (Manhattan heuristic), Greedy Best-First — the last three
  share one best-first engine and differ only in priority (`g`, `g + h`,
  `h`). 4-directional movement, fixed neighbour order, fully deterministic.
- **Animation:** run / pause / resume / step ×10 / instant, with a speed
  control. The search is computed instantly; the animation replays the
  recorded expansion order, then the final path (labelled as such in the UI).
- **Per-run stats:** found/not-found, nodes expanded, path steps, path cost,
  optimal cost (Dijkstra), and excess over optimal.
- **Seeded generation:** recursive division (+ optional loops and weighted
  terrain), perfect-maze mode, random walls, random walls + weights, empty
  grid — seed input shown and honoured exactly. Plus a hand-built
  **weighted trap** preset (charge-through cost 36 vs detour cost 10).
- **Comparison panels:** all five algorithms on the current grid, and the
  fixed 10-maze seeded benchmark, recomputed live in the browser.
- **12 labelled checks** with hand-derived expectations, run live on the page.
- Dynamic text rendered with `textContent`/`createElement` only; core logic
  is a dependency-free UMD module (`core.js`) shared between the page and the
  Node test suite.

## How it works

- **Grid model:** flat arrays (`walls`, `weights`), index = `row * cols + col`.
  Path cost = sum of entering costs (start free, goal charged; the goal is
  never weighted in the UI). "Nodes expanded" = nodes removed from the
  frontier and processed, start and goal included.
- **A* admissibility:** with 4-directional movement every step changes the
  Manhattan distance by exactly 1, and the cheapest possible step costs 1
  (the minimum entering cost), so `h(n)` never overestimates the true
  remaining cost. It is also consistent (`|h(a) − h(b)| ≤ 1 ≤ cost(a, b)`),
  so no node is ever re-opened — hence A* never expands more than Dijkstra
  here, which the tests assert on every benchmark maze.
- **Greedy keeps its first parent.** Re-parenting on a lower `g` would turn
  it into an A* variant and hide exactly the suboptimality being measured.
- **Recursive division:** walls only on even rows/columns, gaps only on odd
  ones (odd grid dimensions, start/goal on odd coordinates), which guarantees
  a solvable maze. Loop-carving and weighted-terrain sprinkling continue the
  same seeded RNG stream, so seed + options fully determine the grid.
  Random-wall grids carry no solvability guarantee; a sealed goal is reported
  as "no path" and counted as a failure in comparisons.

| Algorithm | Time (V cells, E ≈ 4V) | Optimal? |
|---|---|---|
| BFS | O(V + E) | Steps only; cost-optimal iff unweighted |
| DFS | O(V + E) | No |
| Dijkstra (binary heap) | O(E log V) | Yes (non-negative costs) |
| A* (Manhattan) | O(E log V) worst case | Yes — heuristic admissible + consistent |
| Greedy Best-First | O(E log V) worst case | No |

## Measured metrics

Measured by running `core.js` in Node (`runBenchmark`, the identical code
path the page's benchmark panel uses). **Exact configuration:** 10
recursive-division mazes on a **25×17** grid, start (row 7, col 3), goal
(row 7, col 21), each with **10% of interior walls carved** for loops.
Seeds **1–5 unweighted**; seeds **6–10** add weighted terrain (cost 5 on 15%
of open cells). All 10 solvable; **0 failures** for every algorithm.
Optimal cost per maze (seeds 1–10): **30, 32, 42, 30, 30, 46, 38, 50, 78, 48**
— Dijkstra and A* agree on every one. "Suboptimal" = found path costs
strictly more than optimal; excess is averaged over all 10 runs, optimal
ones included.

| Algorithm | Found | Avg expanded | Avg path cost | Avg steps | Suboptimal | Avg excess |
|---|---|---|---|---|---|---|
| BFS | 10/10 | 163.3 | 44.4 | 34.8 | 3/10 (30%) | +2.0 (+4.6%) |
| DFS | 10/10 | 92.1 | 58.4 | 47.6 | 10/10 (100%) | +16.0 (+41.1%) |
| Dijkstra | 10/10 | 162.3 | **42.4** | 36.0 | 0/10 | 0 |
| A* | 10/10 | 109.8 | **42.4** | 36.0 | 0/10 | 0 |
| Greedy | 10/10 | 63.8 | 50.2 | 38.2 | 6/10 (60%) | +7.8 (+18.0%) |

Split by half, which is where BFS's story lives:

| Subset | BFS | DFS | Dijkstra | A* | Greedy |
|---|---|---|---|---|---|
| Unweighted (seeds 1–5): avg expanded / suboptimal | 165.6 / 0/5 | 87.6 / 5/5 | 165.6 / 0/5 | 97.8 / 0/5 | 57.4 / 2/5 |
| Weighted (seeds 6–10): avg expanded / suboptimal | 161.0 / 3/5 | 96.6 / 5/5 | 159.0 / 0/5 | 121.8 / 0/5 | 70.2 / 4/5 |
| Weighted avg excess | +9.2% | +35.3% | 0% | 0% | +29.4% |

Reading it honestly: BFS expands essentially as many nodes as Dijkstra
(163.3 vs 162.3) yet still overshoots on weighted terrain — it does the work
without the guarantee. A*'s heuristic advantage shrinks on the weighted half
(121.8 vs 97.8 expanded) because Manhattan distance knows nothing about
cost-5 cells, but admissibility keeps it optimal regardless. Greedy is the
cheapest search and the second-worst path; DFS is neither cheap nor good
here, it just wanders deep first.

**Default grid** (seed 42, loops + 10% weights; 217 walls, 22 weighted
cells): BFS 180 expanded / cost 52, DFS 135 / 52, Dijkstra 180 / **50**,
A* 163 / **50**, Greedy 46 / 58.

**Weighted trap** (hand-built 9×5): Dijkstra 41 expanded / cost **10**,
A* 11 / **10**, BFS 37 / 36, Greedy 9 / 36, DFS 13 / 12.

**Tests:** 25 tests, all passing (`node --test tests/core.test.js`).
Coverage: heap order/duplicates/comparator/1000 seeded pushes, RNG
determinism, each algorithm on known grids with path-validity checks
(4-directional steps, no wall entry, true cost), weighted optimality
Dijkstra = A* on all benchmark mazes, BFS unweighted optimality, the greedy
suboptimal trap, sealed-goal no-path for all five, recursive-division
determinism/solvability/border/perfect-maze uniqueness, random-wall
determinism, comparison aggregation hand-checked on trap + sealed + open
grids, and the exact benchmark numbers above pinned so the docs cannot drift
from the code.

## Honest limits

- **4-directional movement only.** No diagonals, so paths staircase and
  Manhattan is the correct heuristic. With 8-directional movement the
  admissible heuristic would be octile distance.
- **Toy scale.** 25×17 = 425 cells. The algorithms are the real ones, but
  nothing here benchmarks large maps, and the animation replays a
  precomputed expansion order rather than searching in slow motion.
- **Two terrain costs.** Entering a cell costs 1 or 5 — enough to separate
  BFS from Dijkstra, not a general weighted graph. No negative costs
  (Dijkstra/A* would need Bellman-Ford territory), no dynamic replanning
  (D* Lite), no bidirectional search.
- **Benchmark numbers are configuration-specific.** They describe these 10
  seeded mazes at this size with these probabilities. The qualitative
  ordering generalises; the exact percentages do not claim to.
- **Random-wall grids can be unsolvable**, and DFS/Greedy paths depend on
  the fixed neighbour order — a different order wanders differently.

## Running locally

Serve the folder with any static file server, for example:

```bash
cd pathfinding-visualizer
python3 -m http.server 8000
# open http://localhost:8000/
```

Opening `index.html` directly from disk also works, since the page makes no
network calls.

## Tests

```bash
node --test tests/core.test.js
```

## Files

- `index.html` — page structure and copy
- `styles.css` — dark smoke theme matching the collection
- `core.js` — UMD core: heap, RNG, grid model, five searches, maze
  generation, comparison aggregation, labelled checks
- `data.js` — shared config: grid dimensions, generation defaults, the
  10-maze benchmark definition
- `app.js` — page wiring: editor, animation replay, tables
- `tests/core.test.js` — Node test suite (25 tests)
