# Neural Vector Database From Scratch

An HNSW approximate nearest-neighbour (ANN) vector index — the data structure
behind semantic search, RAG retrieval, and recommendation — implemented from
first principles in vanilla JavaScript, with brute-force ground-truth
verification and scalar int8 quantization. No libraries, no CDNs, no network
calls.

**Author:** Adventurer · [GitHub](https://github.com/Adventureronline) ·
[LinkedIn](https://www.linkedin.com/in/adventurer-b86841457/)

## What it does

- **HNSW index from scratch** (`core.js`): geometric layer assignment
  (mL = 1/ln M), greedy descent through sparse upper layers, best-first beam
  search on layer 0, and the neighbour-selection diversity heuristic from
  Malkov & Yashunin (2016). `M` and `efSearch` are live controls in the UI.
- **Deterministic synthetic dataset**: 2,000 vectors × 32 dimensions from
  16 Gaussian clusters (seed 42), plus 100 held-out queries from the same
  cluster centres (seed 1337). Clustered rather than uniform, because real
  embedding spaces are clustered and uniform vectors in 32-D are nearly
  equidistant, which makes ANN recall meaningless. It is synthetic data and
  is labelled as such everywhere it appears.
- **Ground-truth verification**: every approximate result is scored against
  exact brute-force search. The page sweeps `efSearch` and plots measured
  **recall@10 vs mean latency** on canvas, with the brute-force latency as
  the baseline.
- **Scalar int8 quantization**: per-dimension [min, max] calibration maps
  each dimension onto 256 int8 codes (4 bytes/dim → 1 byte/dim). A second
  index is built over the dequantized vectors and its recall is measured
  against the same float32 ground truth.
- **Layer visualization**: nodes-per-layer chart plus a 2-D projection
  (dimensions 0–1) of layer-0 edges with the latest query highlighted.

## Architecture

| File | Role |
| --- | --- |
| `core.js` | All algorithms as a dependency-free **UMD module** — the browser loads it as `window.VectorDB`, Node `require()`s the identical file for tests. Seeded RNG (mulberry32), dataset/query generation, brute force, HNSW (with a hand-written binary heap), int8 quantization, recall evaluation. |
| `index.html` | Semantic, accessible page structure; controls, canvases with text/table equivalents, honest-limits section. |
| `app.js` | UI wiring only: builds the index, measures timings with `performance.now()`, draws the canvases. No algorithm code. |
| `style.css` | Dark-smoke theme with a subtle red accent, system fonts, responsive. |
| `test/core.test.js` | Node test suite (`node:test`) over `core.js`. |

Because the page and the tests share `core.js`, the code that is tested is
exactly the code that ships — there is no second implementation to drift.

## Complexity

N vectors, D dimensions, M neighbours per node per layer.

| Operation | Brute force | HNSW (expected) |
| --- | --- | --- |
| Search | O(N·D) | O(log N · efSearch · D), empirical and data-dependent |
| Insert | O(1) append | O(log N · efConstruction · D) |
| Memory | O(N·D) | O(N·D + N·M) edges; int8 cuts the vector term by 4× |

## Measured results

Measured in Node v24 on the build machine, M = 16, efConstruction = 200,
100 held-out queries; latencies are the median of 5 runs. The page re-measures
everything live in the visitor's browser, so treat these as a reference run,
not a benchmark claim.

Index: build ≈ 1.2 s · layers 2,000 / 123 / 9 nodes · 52,443 edges ·
average layer-0 degree 25.2 (cap 2M = 32) · brute-force baseline
0.762 ms/query at recall 1.000 by definition.

| efSearch | Recall@10 | Mean latency/query | Speedup vs brute force |
| ---: | ---: | ---: | ---: |
| 10 | 0.988 | 0.049 ms | ~15× |
| 16 | 0.996 | 0.055 ms | ~14× |
| 24 | 1.000 | 0.074 ms | ~10× |
| 40 | 1.000 | 0.107 ms | ~7× |
| 64 | 1.000 | 0.145 ms | ~5× |
| 96 | 1.000 | 0.188 ms | ~4× |
| 160 | 1.000 | 0.320 ms | ~2.4× |
| 320 | 1.000 | 0.639 ms | ~1.2× |

The interesting region is the left of the table: recall is already 0.988 at
the narrowest beam, and past efSearch ≈ 24 extra beam width buys latency
cost with no recall left to gain on this dataset. `M` matters at narrow
beams: at efSearch = 10, recall@10 is 0.935 for M = 8 (27,523 edges) vs
0.988 for M = 16 (52,443 edges) vs 1.000 for M = 32 (103,744 edges) — graph
density trades memory for recall exactly as the paper predicts.

**Quantization** (same dataset and queries, efSearch = 80):

| Metric | Float32 | Int8 |
| --- | ---: | ---: |
| Vector storage | 250 KiB | 62.75 KiB incl. calibration (**74.9% saved**) |
| Max per-dimension reconstruction error | — | 0.0482 (bound: scale/2) |
| Reconstruction MSE | — | 3.57 × 10⁻⁴ |
| Recall@10 vs float ground truth | 1.000 | 0.950 |

So on this dataset, int8 compression costs 5 recall points for a ~4× memory
reduction — the standard production tradeoff, measured rather than asserted.

## Tests

13 tests, all passing (`node --test "test/*.test.js"`, ~6 s):

- Dataset determinism (same seed → identical vectors) and documented shape
- Brute force against a hand-checked example
- HNSW result shape (k unique ids, sorted distances), empty-index safety
- **Recall thresholds vs brute force**: ≥ 0.95 at efSearch 10, ≥ 0.99 at
  efSearch 40/160, monotone in beam width; M = 16 ≥ M = 8 at fixed efSearch
- Graph invariants: layer sparsity, degree caps (2M / M), no self-loops or
  dangling neighbours, build determinism
- **Quantization error bound**: max error ≤ scale/2, memory-saving ratio
  computed from actual byte counts, quantized recall ≥ 0.90 and < 1.0

## Run locally

No build step and no dependencies. Either open `index.html` directly, or
serve the folder:

```sh
cd neural-vector-database
python3 -m http.server 8000
# then visit http://localhost:8000
```

Tests (Node ≥ 18):

```sh
node --test "test/*.test.js"
```

## Honest limits

- **Browser/JavaScript scale**: 2,000 vectors × 32-D. Production systems
  index millions to billions of vectors at 384–3072 dimensions in native
  code with SIMD distance kernels. The algorithm is the same; the constants
  are not, and latency numbers here compare settings, not systems.
- **Synthetic data**: seeded Gaussian clusters. Real embeddings have heavier
  structure (hubness, anisotropy) that can lower recall at identical
  settings.
- **Scope**: Euclidean distance only; no deletions, updates, metadata
  filtering, persistence, or sharding — the parts that make a real vector
  database a database.
- Recall saturates at 1.000 for efSearch ≥ 24 on this dataset; that is a
  property of this data at this scale, not a general HNSW guarantee.
