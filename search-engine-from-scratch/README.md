# Search Engine From Scratch

A complete search engine built from scratch in vanilla JavaScript — no
libraries, no backend, no network calls. It runs entirely in the browser
over a bundled corpus and measures its own relevance quality live.

Built by **Adventurer** — AI & Software Engineer | LLMs, DSA & Machine
Learning | Open to Remote Roles & Relocation Abroad.

- GitHub: https://github.com/Adventureronline
- LinkedIn: https://www.linkedin.com/in/adventurer-b86841457/
- Live link: https://ai-dsa-projects.vercel.app/search-engine-from-scratch/

## Features

- **Inverted index** — term → posting list of (document, term frequency).
  Queries only score documents in the union of their terms' posting lists.
- **BM25 ranking** (k1 = 1.5, b = 0.75) — term-frequency saturation,
  inverse document frequency, document-length normalisation. Title terms
  are indexed twice as a simple field boost.
- **Hybrid ranking** — BM25 blended with **TF-IDF vector similarity**
  (cosine similarity over sparse TF-IDF term vectors):
  `hybrid = 0.7 × (BM25 / best candidate BM25) + 0.3 × TF-IDF cosine`.
  This is classical vector-space retrieval, explicitly **not** neural
  embeddings.
- **Trie autocomplete** — prefix walk + subtree DFS over the index
  vocabulary, ranked by corpus frequency, with full keyboard support
  (arrow keys, Enter, Escape) and ARIA combobox semantics.
- **Spelling correction** — Levenshtein edit distance against the
  vocabulary with a length filter and frequency tie-breaking
  ("did you mean: algoritm → algorithm").
- **Heap top-k** — a size-k min-heap selects the best results in
  O(n log k) instead of sorting every candidate.
- **Highlighted snippets** — the sentence with the most query-term hits,
  with matches wrapped in `<mark>`.
- **Index stats panel** — document count, distinct terms, average document
  length, indexed tokens, measured index-build time, measured query time,
  and how many candidate documents were actually scored.
- **Relevance evaluation panel** — precision@5, recall@5, and MRR computed
  live in the browser from a labelled query set, with a per-query table and
  the failure cases listed (queries where a non-relevant document took a
  top-5 slot a relevant document could have filled).

## Corpus (honest labelling)

**80 documents**, generated deterministically in code from **20 hand-written
topic entries** across AI, DSA, and software-systems topics — 4 angles per
topic (overview, implementation notes, complexity and trade-offs, applied
perspective). The text is real explanatory prose written for this project;
it is not scraped from the web and claims no external provenance. See
`corpus.js`.

## Architecture

| File | Role |
| --- | --- |
| `index.html` | Page structure and copy |
| `styles.css` | Dark-smoke theme, subtle red accent, system fonts, responsive |
| `app.js` | Browser UI: search, autocomplete, rendering, panels |
| `core.js` | All engine logic as a UMD module (browser + Node): tokenizer, trie, min-heap/top-k, edit distance + correction, inverted index, BM25, TF-IDF cosine, hybrid search, snippets, evaluation |
| `corpus.js` | Bundled corpus + labelled query set (UMD) |
| `tests/core.test.js` | Node unit tests (`node:test`, no dependencies) |

The core logic has no DOM or network dependencies, so the exact code that
ranks results in the browser is the code under test in Node.

## Complexity analysis

Let N = documents, T = total indexed tokens, V = vocabulary size,
q = query terms, C = candidate documents from posting lists, k = results kept.

| Operation | Time | Space | Notes |
| --- | --- | --- | --- |
| Tokenize a document | O(length) | O(length) | lowercase + split + stopword filter |
| Build inverted index | O(T) | O(distinct term–document pairs) | one pass, hash-map postings |
| Trie insert / prefix walk | O(word length) | O(distinct prefixes) total | independent of V |
| Autocomplete suggestions | O(prefix + subtree size) | O(matches) | DFS below the prefix node, then rank by frequency |
| Spelling correction (per term) | O(V · m · n) worst case | O(n) | length filter prunes most candidates before the DP |
| Edit distance | O(m · n) | O(n) | two-row dynamic programming |
| Candidate generation | O(Σ posting-list lengths) | O(C) | never scans the whole corpus |
| BM25 + TF-IDF scoring | O(C · q) | O(C) | sparse vectors; only query terms are touched |
| Top-k selection | O(C log k) | O(k) | size-k min-heap instead of O(C log C) sort |
| Evaluation | O(queries × search) | O(queries) | reuses the same search path |

## Measured metrics

Measured with the bundled corpus and labelled set (14 queries, 8
judged-relevant documents each) by running the same `core.js` evaluation
the browser panel uses. Reproduce with the snippet under "Running locally".

| Metric | Measured value |
| --- | --- |
| Documents | 80 |
| Distinct terms | 1,079 |
| Average document length | 75.7 tokens |
| Indexed tokens | 6,059 |
| Precision@5 | **0.957** |
| Recall@5 | **0.598** (capped at 5/8 = 0.625 by construction) |
| MRR (top 10) | **1.000** |
| Failure cases | 3 of 14 queries (one non-relevant document in the top 5) |
| Unit tests | 24 passing, 0 failing (`node --test tests/core.test.js`) |

Timings are machine-dependent and shown live in the UI (index build time,
per-query time, candidates scored). These quality numbers describe this
small bundled corpus and labelled set — they are not claims about
web-scale search.

## Honest limits

- Small, bundled, deterministically generated corpus — not web-scale data.
- TF-IDF vector similarity is sparse lexical matching; it does not
  understand synonyms or paraphrases the way neural embeddings do.
- No stemming/lemmatisation, no phrase or proximity ranking, no
  personalisation, no learning-to-rank.
- Spelling correction scans the vocabulary (with a length filter); at web
  scale this needs a trie/automaton or deletion-neighbourhood index.
- The index is rebuilt in memory on page load; there is no persistence,
  incremental indexing, compression, or sharding.
- Evaluation labels are the author's judgements over 14 queries — useful
  as a regression check, not a benchmark.

## Running locally

Any static server works (opening `index.html` from disk also works — there
are no network calls):

```bash
cd search-engine-from-scratch
python3 -m http.server 8000
# open http://localhost:8000/
```

Run the unit tests and reproduce the evaluation metrics with Node:

```bash
node --test tests/core.test.js

node -e "
const core = require('./core.js');
const corpus = require('./corpus.js');
const index = core.buildIndex(corpus.documents);
console.log(index.stats);
console.log(core.evaluate(index, corpus.labelledQueries));
"
```
