/*
 * Search Engine From Scratch — core logic.
 * UMD module: works in the browser (window.SearchCore) and in Node (require).
 * No dependencies, no network calls.
 *
 * Ranking note (honest labelling): the vector component is TF-IDF cosine
 * similarity over sparse term vectors. It is NOT neural embeddings.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SearchCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STOPWORDS = new Set([
    'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with',
    'is', 'are', 'was', 'were', 'be', 'by', 'at', 'as', 'it', 'its',
    'this', 'that', 'these', 'those', 'from', 'into', 'than', 'then',
    'so', 'such', 'can', 'how', 'what', 'when', 'which', 'who', 'whom'
  ]);

  /** Lowercase, split on non-alphanumerics, drop stopwords and 1-char tokens. */
  function tokenize(text) {
    if (!text) return [];
    return String(text)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(function (t) { return t.length > 1 && !STOPWORDS.has(t); });
  }

  /* ------------------------------------------------------------------ Trie */

  function TrieNode() {
    this.children = Object.create(null);
    this.isEnd = false;
    this.frequency = 0; // corpus frequency of the word ending here
  }

  function Trie() {
    this.root = new TrieNode();
    this.size = 0; // distinct words
  }

  Trie.prototype.insert = function (word, frequency) {
    var node = this.root;
    for (var i = 0; i < word.length; i++) {
      var ch = word[i];
      if (!node.children[ch]) node.children[ch] = new TrieNode();
      node = node.children[ch];
    }
    if (!node.isEnd) { node.isEnd = true; this.size++; }
    node.frequency += (frequency || 1);
  };

  Trie.prototype.contains = function (word) {
    var node = this._walk(word);
    return !!(node && node.isEnd);
  };

  Trie.prototype._walk = function (prefix) {
    var node = this.root;
    for (var i = 0; i < prefix.length; i++) {
      node = node.children[prefix[i]];
      if (!node) return null;
    }
    return node;
  };

  /**
   * Autocomplete: all completions of `prefix`, ranked by corpus frequency
   * (desc), then alphabetically. DFS over the subtree below the prefix node.
   */
  Trie.prototype.suggest = function (prefix, limit) {
    prefix = String(prefix || '').toLowerCase();
    limit = limit || 8;
    var start = this._walk(prefix);
    if (!start) return [];
    var results = [];
    (function dfs(node, path) {
      if (node.isEnd) results.push({ term: path, frequency: node.frequency });
      for (var ch in node.children) dfs(node.children[ch], path + ch);
    })(start, prefix);
    results.sort(function (a, b) {
      return b.frequency - a.frequency || (a.term < b.term ? -1 : 1);
    });
    return results.slice(0, limit);
  };

  /* -------------------------------------------------------------- Min-heap */

  /** Binary min-heap ordered by a comparator (negative = a before b). */
  function MinHeap(compare) {
    this._items = [];
    this._compare = compare || function (a, b) { return a - b; };
  }
  Object.defineProperty(MinHeap.prototype, 'size', {
    get: function () { return this._items.length; }
  });
  MinHeap.prototype.peek = function () { return this._items[0]; };
  MinHeap.prototype.push = function (item) {
    var items = this._items;
    items.push(item);
    var i = items.length - 1;
    while (i > 0) {
      var parent = (i - 1) >> 1;
      if (this._compare(items[i], items[parent]) < 0) {
        var tmp = items[i]; items[i] = items[parent]; items[parent] = tmp;
        i = parent;
      } else break;
    }
  };
  MinHeap.prototype.pop = function () {
    var items = this._items;
    if (items.length === 0) return undefined;
    var top = items[0];
    var last = items.pop();
    if (items.length > 0) {
      items[0] = last;
      var i = 0;
      for (;;) {
        var left = 2 * i + 1, right = left + 1, smallest = i;
        if (left < items.length && this._compare(items[left], items[smallest]) < 0) smallest = left;
        if (right < items.length && this._compare(items[right], items[smallest]) < 0) smallest = right;
        if (smallest === i) break;
        var tmp = items[i]; items[i] = items[smallest]; items[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  /**
   * Top-k by score using a size-k min-heap: O(n log k) time, O(k) extra
   * space, instead of sorting all n candidates in O(n log n).
   */
  function topK(items, k, scoreOf) {
    if (k <= 0) return [];
    var heap = new MinHeap(function (a, b) { return scoreOf(a) - scoreOf(b); });
    for (var i = 0; i < items.length; i++) {
      if (heap.size < k) heap.push(items[i]);
      else if (scoreOf(items[i]) > scoreOf(heap.peek())) {
        heap.pop();
        heap.push(items[i]);
      }
    }
    var out = [];
    while (heap.size > 0) out.push(heap.pop());
    return out.reverse(); // descending by score
  }

  /* --------------------------------------------------------- Edit distance */

  /** Levenshtein distance via dynamic programming, O(m*n) time, O(n) space. */
  function editDistance(a, b) {
    a = String(a); b = String(b);
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    var prev = new Array(b.length + 1);
    var curr = new Array(b.length + 1);
    for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      curr[0] = i;
      for (var k = 1; k <= b.length; k++) {
        var cost = a[i - 1] === b[k - 1] ? 0 : 1;
        curr[k] = Math.min(
          prev[k] + 1,        // deletion
          curr[k - 1] + 1,    // insertion
          prev[k - 1] + cost  // substitution / match
        );
      }
      var tmp = prev; prev = curr; curr = tmp;
    }
    return prev[b.length];
  }

  /**
   * Spelling correction: nearest vocabulary term within an edit-distance
   * budget (1 for short words, 2 otherwise). Ties break toward the more
   * frequent corpus term. Returns null when the term is already known or
   * nothing is close enough.
   */
  function correctTerm(term, vocabulary) {
    // vocabulary: Map term -> corpus frequency
    if (vocabulary.has(term)) return null;
    var budget = term.length <= 4 ? 1 : 2;
    var best = null, bestDist = Infinity, bestFreq = -1;
    vocabulary.forEach(function (freq, candidate) {
      // Length filter: distance is at least the length difference.
      if (Math.abs(candidate.length - term.length) > budget) return;
      var d = editDistance(term, candidate);
      if (d < bestDist || (d === bestDist && freq > bestFreq)) {
        best = candidate; bestDist = d; bestFreq = freq;
      }
    });
    return bestDist <= budget ? best : null;
  }

  /* ---------------------------------------------------------- Inverted index */

  var BM25_K1 = 1.5;
  var BM25_B = 0.75;
  var HYBRID_BM25_WEIGHT = 0.7;
  var HYBRID_TFIDF_WEIGHT = 0.3;

  /**
   * Build an inverted index over docs: [{id, title, category, body, tags}].
   * Title terms are indexed twice (a simple field-boost: title matches
   * count double in term frequency and document length).
   */
  function buildIndex(docs) {
    var postings = new Map();      // term -> Map(docIndex -> term frequency)
    var vocabulary = new Map();    // term -> total corpus frequency
    var docLengths = new Array(docs.length);
    var totalLength = 0;

    docs.forEach(function (doc, docIndex) {
      var tokens = tokenize(doc.title).concat(tokenize(doc.title))
        .concat(tokenize((doc.tags || []).join(' ')))
        .concat(tokenize(doc.body));
      docLengths[docIndex] = tokens.length;
      totalLength += tokens.length;
      var counts = new Map();
      tokens.forEach(function (t) { counts.set(t, (counts.get(t) || 0) + 1); });
      counts.forEach(function (tf, term) {
        if (!postings.has(term)) postings.set(term, new Map());
        postings.get(term).set(docIndex, tf);
        vocabulary.set(term, (vocabulary.get(term) || 0) + tf);
      });
    });

    var n = docs.length;
    var avgDocLength = n ? totalLength / n : 0;

    // IDF (BM25 variant, always positive) and TF-IDF document vectors.
    var idf = new Map();
    postings.forEach(function (posting, term) {
      var df = posting.size;
      idf.set(term, Math.log(1 + (n - df + 0.5) / (df + 0.5)));
    });

    var docVectors = docs.map(function () { return new Map(); }); // term -> tf*idf
    var docNorms = new Array(n).fill(0);
    postings.forEach(function (posting, term) {
      var termIdf = idf.get(term);
      posting.forEach(function (tf, docIndex) {
        var w = tf * termIdf;
        docVectors[docIndex].set(term, w);
        docNorms[docIndex] += w * w;
      });
    });
    docNorms = docNorms.map(function (s) { return Math.sqrt(s) || 1; });

    // Trie over the vocabulary for autocomplete.
    var trie = new Trie();
    vocabulary.forEach(function (freq, term) { trie.insert(term, freq); });

    return {
      docs: docs,
      postings: postings,
      vocabulary: vocabulary,
      idf: idf,
      docLengths: docLengths,
      avgDocLength: avgDocLength,
      docVectors: docVectors,
      docNorms: docNorms,
      trie: trie,
      stats: {
        documentCount: n,
        termCount: vocabulary.size,
        avgDocLength: avgDocLength,
        totalTokens: totalLength
      }
    };
  }

  /** BM25 score of one document for a set of query terms. */
  function bm25Score(index, docIndex, queryTerms) {
    var score = 0;
    var dl = index.docLengths[docIndex];
    var norm = 1 - BM25_B + BM25_B * (dl / (index.avgDocLength || 1));
    for (var i = 0; i < queryTerms.length; i++) {
      var term = queryTerms[i];
      var posting = index.postings.get(term);
      if (!posting) continue;
      var tf = posting.get(docIndex) || 0;
      if (!tf) continue;
      score += index.idf.get(term) *
        (tf * (BM25_K1 + 1)) / (tf + BM25_K1 * norm);
    }
    return score;
  }

  /** TF-IDF cosine similarity between query and document (sparse vectors). */
  function tfidfCosine(index, docIndex, queryTerms) {
    var qCounts = new Map();
    queryTerms.forEach(function (t) { qCounts.set(t, (qCounts.get(t) || 0) + 1); });
    var dot = 0, qNormSq = 0;
    var docVector = index.docVectors[docIndex];
    qCounts.forEach(function (tf, term) {
      var w = tf * (index.idf.get(term) || 0);
      qNormSq += w * w;
      dot += w * (docVector.get(term) || 0);
    });
    var qNorm = Math.sqrt(qNormSq);
    if (!qNorm) return 0;
    return dot / (qNorm * index.docNorms[docIndex]);
  }

  /**
   * Search: spell-correct unknown terms, gather candidates from posting
   * lists (never scan the whole corpus), score with BM25 + TF-IDF cosine,
   * blend (BM25 normalised by the best candidate), take top-k via heap.
   */
  function search(index, rawQuery, k) {
    k = k || 10;
    var rawTerms = tokenize(rawQuery);
    var corrections = [];
    var queryTerms = rawTerms.map(function (term) {
      var fixed = correctTerm(term, index.vocabulary);
      if (fixed) {
        corrections.push({ from: term, to: fixed });
        return fixed;
      }
      return term;
    });
    // De-duplicate while preserving order.
    queryTerms = queryTerms.filter(function (t, i) {
      return queryTerms.indexOf(t) === i;
    });

    var candidateSet = new Set();
    queryTerms.forEach(function (term) {
      var posting = index.postings.get(term);
      if (posting) posting.forEach(function (_, docIndex) {
        candidateSet.add(docIndex);
      });
    });

    var scored = [];
    var maxBm25 = 0;
    candidateSet.forEach(function (docIndex) {
      var bm25 = bm25Score(index, docIndex, queryTerms);
      if (bm25 > maxBm25) maxBm25 = bm25;
      scored.push({
        docIndex: docIndex,
        doc: index.docs[docIndex],
        bm25: bm25,
        tfidfCosine: tfidfCosine(index, docIndex, queryTerms),
        hybrid: 0
      });
    });
    scored.forEach(function (r) {
      var bm25Norm = maxBm25 > 0 ? r.bm25 / maxBm25 : 0;
      r.hybrid = HYBRID_BM25_WEIGHT * bm25Norm +
        HYBRID_TFIDF_WEIGHT * r.tfidfCosine;
    });

    var results = topK(scored, k, function (r) { return r.hybrid; });
    return {
      queryTerms: queryTerms,
      corrections: corrections,
      correctedQuery: corrections.length ? queryTerms.join(' ') : null,
      candidateCount: candidateSet.size,
      results: results
    };
  }

  /* ---------------------------------------------------------------- Snippet */

  /** Pick the sentence with the most query-term hits; fall back to the lead. */
  function makeSnippet(body, queryTerms, maxLength) {
    maxLength = maxLength || 220;
    var sentences = String(body || '').split(/(?<=[.!?])\s+/).filter(Boolean);
    var best = sentences[0] || '';
    var bestHits = -1;
    sentences.forEach(function (sentence) {
      var lower = sentence.toLowerCase();
      var hits = 0;
      queryTerms.forEach(function (term) {
        if (lower.indexOf(term) !== -1) hits++;
      });
      if (hits > bestHits) { bestHits = hits; best = sentence; }
    });
    if (best.length > maxLength) best = best.slice(0, maxLength - 1).trim() + '…';
    return best;
  }

  /* ------------------------------------------------------------- Evaluation */

  /**
   * Relevance evaluation over a labelled query set:
   * [{query, relevant: [docId, ...]}].
   * Retrieves top-10 per query; reports mean precision@5, mean recall@5,
   * and MRR (reciprocal rank of the first relevant hit within the top 10).
   * `failures` lists queries where more relevant docs missed the top 5 than
   * was unavoidable (when a query has more than 5 relevant docs, at least
   * relevantCount - 5 must miss; a failure means a non-relevant doc took a
   * top-5 slot a relevant doc could have filled).
   */
  function evaluate(index, labelledQueries) {
    var perQuery = labelledQueries.map(function (item) {
      var relevant = new Set(item.relevant);
      var outcome = search(index, item.query, 10);
      var retrievedIds = outcome.results.map(function (r) { return r.doc.id; });
      var top5 = retrievedIds.slice(0, 5);
      var hitsAt5 = top5.filter(function (id) { return relevant.has(id); }).length;
      var firstRelevantRank = -1;
      for (var i = 0; i < retrievedIds.length; i++) {
        if (relevant.has(retrievedIds[i])) { firstRelevantRank = i + 1; break; }
      }
      return {
        query: item.query,
        relevantCount: relevant.size,
        retrievedTop5: top5,
        precisionAt5: hitsAt5 / 5,
        recallAt5: relevant.size ? hitsAt5 / relevant.size : 0,
        reciprocalRank: firstRelevantRank > 0 ? 1 / firstRelevantRank : 0,
        missedRelevant: item.relevant.filter(function (id) {
          return top5.indexOf(id) === -1;
        })
      };
    });

    function mean(key) {
      if (!perQuery.length) return 0;
      return perQuery.reduce(function (s, q) { return s + q[key]; }, 0) /
        perQuery.length;
    }

    return {
      queryCount: perQuery.length,
      precisionAt5: mean('precisionAt5'),
      recallAt5: mean('recallAt5'),
      mrr: mean('reciprocalRank'),
      perQuery: perQuery,
      failures: perQuery.filter(function (q) {
        var unavoidableMisses = Math.max(0, q.relevantCount - 5);
        return q.missedRelevant.length > unavoidableMisses;
      })
    };
  }

  return {
    tokenize: tokenize,
    Trie: Trie,
    MinHeap: MinHeap,
    topK: topK,
    editDistance: editDistance,
    correctTerm: correctTerm,
    buildIndex: buildIndex,
    bm25Score: bm25Score,
    tfidfCosine: tfidfCosine,
    search: search,
    makeSnippet: makeSnippet,
    evaluate: evaluate,
    constants: {
      BM25_K1: BM25_K1,
      BM25_B: BM25_B,
      HYBRID_BM25_WEIGHT: HYBRID_BM25_WEIGHT,
      HYBRID_TFIDF_WEIGHT: HYBRID_TFIDF_WEIGHT
    }
  };
});
