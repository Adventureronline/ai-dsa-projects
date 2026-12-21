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

## Running locally

Serve the folder with any static file server, for example:

```bash
cd ai-dsa-projects
python3 -m http.server 8000
# open http://localhost:8000/
```

Opening `index.html` directly from disk also works, since the projects make
no network calls.
