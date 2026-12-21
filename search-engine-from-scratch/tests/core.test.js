'use strict';
/* Node unit tests for the search core. Run: node --test tests/core.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../core.js');
const corpus = require('../corpus.js');

/* -------------------------------------------------------------- tokenize */
test('tokenize lowercases, splits punctuation, drops stopwords', () => {
  assert.deepEqual(
    core.tokenize('The Quick, brown-fox jumps over the LAZY dog!'),
    ['quick', 'brown', 'fox', 'jumps', 'over', 'lazy', 'dog']
  );
});

test('tokenize handles empty and null input', () => {
  assert.deepEqual(core.tokenize(''), []);
  assert.deepEqual(core.tokenize(null), []);
});

/* ------------------------------------------------------------------ trie */
test('trie contains inserted words and rejects others', () => {
  const trie = new core.Trie();
  trie.insert('search', 5);
  trie.insert('searching', 2);
  trie.insert('trie', 3);
  assert.equal(trie.contains('search'), true);
  assert.equal(trie.contains('searc'), false);
  assert.equal(trie.contains('missing'), false);
  assert.equal(trie.size, 3);
});

test('trie suggest returns prefix completions ranked by frequency', () => {
  const trie = new core.Trie();
  trie.insert('autocomplete', 10);
  trie.insert('automation', 4);
  trie.insert('auto', 1);
  trie.insert('binary', 99);
  const suggestions = trie.suggest('auto', 8).map((s) => s.term);
  assert.deepEqual(suggestions, ['autocomplete', 'automation', 'auto']);
});

test('trie suggest respects limit and unknown prefixes', () => {
  const trie = new core.Trie();
  ['apple', 'apricot', 'apex'].forEach((w) => trie.insert(w, 1));
  assert.equal(trie.suggest('ap', 2).length, 2);
  assert.deepEqual(trie.suggest('zzz'), []);
});

/* ------------------------------------------------------------------ heap */
test('min-heap pops in ascending order', () => {
  const heap = new core.MinHeap();
  [5, 1, 9, 3, 7, 3].forEach((n) => heap.push(n));
  const out = [];
  while (heap.size) out.push(heap.pop());
  assert.deepEqual(out, [1, 3, 3, 5, 7, 9]);
});

test('topK returns the k largest, descending', () => {
  const items = [4, 9, 1, 7, 3, 10, 2].map((score) => ({ score }));
  const top = core.topK(items, 3, (x) => x.score).map((x) => x.score);
  assert.deepEqual(top, [10, 9, 7]);
});

test('topK with k larger than input returns everything sorted', () => {
  const items = [{ s: 2 }, { s: 5 }, { s: 1 }];
  assert.deepEqual(core.topK(items, 10, (x) => x.s).map((x) => x.s), [5, 2, 1]);
  assert.deepEqual(core.topK(items, 0, (x) => x.s), []);
});

/* ---------------------------------------------------------- edit distance */
test('editDistance computes Levenshtein distance', () => {
  assert.equal(core.editDistance('kitten', 'sitting'), 3);
  assert.equal(core.editDistance('algorithm', 'algoritm'), 1);
  assert.equal(core.editDistance('same', 'same'), 0);
  assert.equal(core.editDistance('', 'abc'), 3);
  assert.equal(core.editDistance('abc', ''), 3);
});

test('correctTerm fixes a typo to the nearest frequent term', () => {
  const vocab = new Map([['algorithm', 50], ['algorithms', 5], ['logarithm', 3]]);
  assert.equal(core.correctTerm('algoritm', vocab), 'algorithm');
});

test('correctTerm returns null for known terms and hopeless typos', () => {
  const vocab = new Map([['algorithm', 50]]);
  assert.equal(core.correctTerm('algorithm', vocab), null);
  assert.equal(core.correctTerm('zzzzzz', vocab), null);
});

/* ---------------------------------------------------------- inverted index */
const smallDocs = [
  { id: 'a', title: 'Cats', category: 'Test', tags: [], body: 'cats sleep all day cats nap' },
  { id: 'b', title: 'Dogs', category: 'Test', tags: [], body: 'dogs bark and dogs run' },
  { id: 'c', title: 'Cats and Dogs', category: 'Test', tags: [], body: 'cats and dogs live together' }
];

test('buildIndex builds posting lists with term frequencies', () => {
  const index = core.buildIndex(smallDocs);
  assert.equal(index.stats.documentCount, 3);
  assert.ok(index.postings.get('cats').has(0));
  assert.ok(index.postings.get('cats').has(2));
  assert.ok(!index.postings.get('cats').has(1));
  assert.ok(index.stats.avgDocLength > 0);
  assert.ok(index.stats.termCount > 0);
});

test('idf is higher for rarer terms', () => {
  const index = core.buildIndex(smallDocs);
  // "sleep" appears in 1 doc, "cats" in 2 docs.
  assert.ok(index.idf.get('sleep') > index.idf.get('cats'));
});

/* ------------------------------------------------------------------ BM25 */
test('bm25 ranks a focused document above a passing mention', () => {
  const docs = [
    { id: 'focused', title: 'Timeouts', category: 'T', tags: [], body: 'timeout timeout timeout retry timeout' },
    { id: 'passing', title: 'Handbook', category: 'T', tags: [], body: 'this long handbook covers many topics including one timeout mention among lots of other material about systems and operations and processes' }
  ];
  const index = core.buildIndex(docs);
  const outcome = core.search(index, 'timeout', 2);
  assert.equal(outcome.results[0].doc.id, 'focused');
  assert.ok(outcome.results[0].bm25 > outcome.results[1].bm25);
});

test('bm25 term frequency saturates (diminishing returns)', () => {
  const docs = [
    { id: 'once', title: 'Doc', category: 'T', tags: [], body: 'alpha beta gamma delta epsilon zeta eta theta' },
    { id: 'many', title: 'Doc', category: 'T', tags: [], body: 'alpha alpha alpha alpha alpha alpha alpha alpha' }
  ];
  const index = core.buildIndex(docs);
  const once = core.bm25Score(index, 0, ['alpha']);
  const many = core.bm25Score(index, 1, ['alpha']);
  assert.ok(many > once);
  assert.ok(many < 8 * once, '8x term frequency must not give 8x score');
});

/* ------------------------------------------------------------- TF-IDF cosine */
test('tfidfCosine is in [0,1] and higher for matching documents', () => {
  const index = core.buildIndex(smallDocs);
  const match = core.tfidfCosine(index, 0, ['cats', 'sleep']);
  const noMatch = core.tfidfCosine(index, 1, ['cats', 'sleep']);
  assert.ok(match > 0 && match <= 1);
  assert.equal(noMatch, 0);
});

/* ----------------------------------------------------------------- search */
test('search applies spelling correction and reports it', () => {
  const index = core.buildIndex(corpus.documents);
  const outcome = core.search(index, 'algoritm', 5);
  assert.deepEqual(outcome.corrections, [{ from: 'algoritm', to: 'algorithm' }]);
  assert.ok(outcome.results.length > 0);
});

test('search returns hybrid scores sorted descending, at most k', () => {
  const index = core.buildIndex(corpus.documents);
  const outcome = core.search(index, 'inverted index posting lists', 5);
  assert.equal(outcome.results.length, 5);
  for (let i = 1; i < outcome.results.length; i++) {
    assert.ok(outcome.results[i - 1].hybrid >= outcome.results[i].hybrid);
  }
  outcome.results.forEach((r) => {
    assert.ok(r.bm25 >= 0);
    assert.ok(r.tfidfCosine >= 0 && r.tfidfCosine <= 1);
  });
});

test('search for unknown terms returns no results, no crash', () => {
  const index = core.buildIndex(corpus.documents);
  const outcome = core.search(index, 'xylophonezebra', 5);
  assert.deepEqual(outcome.results, []);
});

/* ---------------------------------------------------------------- snippet */
test('makeSnippet picks the sentence containing query terms', () => {
  const body = 'First sentence about cooking. Second sentence about binary search trees. Third one about travel.';
  const snippet = core.makeSnippet(body, ['binary', 'search']);
  assert.match(snippet, /binary search/);
});

/* -------------------------------------------------------------- evaluation */
test('evaluate computes precision@5, recall@5 and MRR on a known case', () => {
  const index = core.buildIndex(smallDocs);
  const report = core.evaluate(index, [
    { query: 'cats sleep', relevant: ['a'] },
    { query: 'dogs bark', relevant: ['b'] }
  ]);
  assert.equal(report.queryCount, 2);
  // Each query: 1 relevant doc, retrieved in top 5 -> P@5 = 1/5, R@5 = 1.
  assert.equal(report.precisionAt5, 0.2);
  assert.equal(report.recallAt5, 1);
  assert.equal(report.mrr, 1);
  assert.deepEqual(report.failures, []);
});

test('evaluate lists failures when relevant docs miss the top 5', () => {
  const index = core.buildIndex(smallDocs);
  const report = core.evaluate(index, [
    { query: 'cats', relevant: ['b'] } // b never mentions cats
  ]);
  assert.equal(report.failures.length, 1);
  assert.deepEqual(report.failures[0].missedRelevant, ['b']);
  assert.equal(report.mrr, 0);
});

/* ------------------------------------------------------------------ corpus */
test('bundled corpus has 80 unique documents and labelled queries', () => {
  assert.equal(corpus.documents.length, 80);
  const ids = new Set(corpus.documents.map((d) => d.id));
  assert.equal(ids.size, 80);
  assert.ok(corpus.labelledQueries.length >= 10);
  const idSet = ids;
  corpus.labelledQueries.forEach((q) => {
    q.relevant.forEach((id) => assert.ok(idSet.has(id), 'unknown relevant id ' + id));
  });
});

test('bundled corpus evaluation is strong but honestly bounded', () => {
  const index = core.buildIndex(corpus.documents);
  const report = core.evaluate(index, corpus.labelledQueries);
  assert.ok(report.precisionAt5 >= 0.8, 'precision@5 was ' + report.precisionAt5);
  assert.ok(report.mrr >= 0.9, 'MRR was ' + report.mrr);
  // 8 relevant per query caps recall@5 at 5/8 = 0.625.
  assert.ok(report.recallAt5 <= 0.625);
});
