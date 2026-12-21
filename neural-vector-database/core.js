/*
 * Neural Vector Database From Scratch — core logic.
 * UMD module: works in the browser (window.VectorDB) and in Node
 * (module.exports), so the exact code the page runs is the code the
 * tests exercise. No dependencies, no network calls.
 *
 * Contents:
 *   - mulberry32 seeded RNG + Gaussian sampling (deterministic data)
 *   - clustered synthetic dataset + held-out query generation
 *   - brute-force exact nearest-neighbour search (ground truth)
 *   - HNSW approximate nearest-neighbour index (Malkov & Yashunin, 2016)
 *   - scalar int8 quantization (per-dimension min/max calibration)
 *   - recall@k evaluation helpers
 */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    global.VectorDB = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Deterministic RNG                                                   */
  /* ------------------------------------------------------------------ */

  // mulberry32: small, fast, seedable 32-bit PRNG. Same seed => same
  // stream on every machine, which is what makes the dataset, the HNSW
  // layer assignment, and the tests reproducible.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Standard-normal sample via Box–Muller, driven by the seeded RNG.
  function gaussian(rng) {
    var u = 0;
    var v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  /* ------------------------------------------------------------------ */
  /* Dataset                                                             */
  /* ------------------------------------------------------------------ */

  var DEFAULTS = {
    count: 2000,
    dim: 32,
    clusters: 16,
    seed: 42,
    centerSpread: 4.0, // std-dev of cluster centres per dimension
    clusterSpread: 0.55, // std-dev of points around their centre
    queryCount: 100,
    querySeed: 1337
  };

  /**
   * Generate a clustered synthetic dataset.
   * Clustered (rather than uniform) data is the honest choice here:
   * real embedding spaces are strongly clustered, and uniform random
   * vectors in 32-D are nearly equidistant, which makes ANN recall
   * meaningless. This is synthetic data and is labelled as such in the UI.
   */
  function generateDataset(options) {
    var opts = Object.assign({}, DEFAULTS, options || {});
    var rng = mulberry32(opts.seed);
    var centers = [];
    for (var c = 0; c < opts.clusters; c++) {
      var center = new Float32Array(opts.dim);
      for (var d = 0; d < opts.dim; d++) center[d] = gaussian(rng) * opts.centerSpread;
      centers.push(center);
    }
    var vectors = [];
    var labels = [];
    for (var i = 0; i < opts.count; i++) {
      var label = i % opts.clusters; // balanced clusters, deterministic
      var vec = new Float32Array(opts.dim);
      for (var j = 0; j < opts.dim; j++) {
        vec[j] = centers[label][j] + gaussian(rng) * opts.clusterSpread;
      }
      vectors.push(vec);
      labels.push(label);
    }
    return {
      vectors: vectors,
      labels: labels,
      centers: centers,
      count: opts.count,
      dim: opts.dim,
      clusters: opts.clusters,
      seed: opts.seed
    };
  }

  // Held-out queries drawn from the same cluster centres with a
  // different seed stream, so queries are never points in the index.
  function generateQueries(centers, options) {
    var opts = Object.assign({}, DEFAULTS, options || {});
    var rng = mulberry32(opts.querySeed);
    var queries = [];
    for (var i = 0; i < opts.queryCount; i++) {
      var center = centers[i % centers.length];
      var q = new Float32Array(opts.dim);
      for (var d = 0; d < opts.dim; d++) {
        q[d] = center[d] + gaussian(rng) * opts.clusterSpread;
      }
      queries.push(q);
    }
    return queries;
  }

  /* ------------------------------------------------------------------ */
  /* Distances + brute force (ground truth)                              */
  /* ------------------------------------------------------------------ */

  // Squared Euclidean distance. The square root is monotonic, so ranking
  // by squared distance is identical and cheaper.
  function euclideanSq(a, b) {
    var sum = 0;
    for (var i = 0; i < a.length; i++) {
      var diff = a[i] - b[i];
      sum += diff * diff;
    }
    return sum;
  }

  // Exact k-NN by linear scan: O(N * D) per query. This is the ground
  // truth every approximate result in this project is scored against.
  function bruteForceSearch(vectors, query, k) {
    var scored = new Array(vectors.length);
    for (var i = 0; i < vectors.length; i++) {
      scored[i] = { id: i, distance: euclideanSq(vectors[i], query) };
    }
    scored.sort(function (x, y) {
      return x.distance - y.distance || x.id - y.id;
    });
    return scored.slice(0, k);
  }

  /* ------------------------------------------------------------------ */
  /* HNSW index                                                          */
  /* ------------------------------------------------------------------ */

  // Minimal binary heap. `compare(a, b) < 0` means a pops first.
  function Heap(compare) {
    this._items = [];
    this._compare = compare;
  }
  Heap.prototype.size = function () {
    return this._items.length;
  };
  Heap.prototype.peek = function () {
    return this._items[0];
  };
  Heap.prototype.push = function (item) {
    var items = this._items;
    items.push(item);
    var i = items.length - 1;
    while (i > 0) {
      var parent = (i - 1) >> 1;
      if (this._compare(items[i], items[parent]) < 0) {
        var tmp = items[i];
        items[i] = items[parent];
        items[parent] = tmp;
        i = parent;
      } else break;
    }
  };
  Heap.prototype.pop = function () {
    var items = this._items;
    var top = items[0];
    var last = items.pop();
    if (items.length > 0) {
      items[0] = last;
      var i = 0;
      for (;;) {
        var left = 2 * i + 1;
        var right = left + 1;
        var smallest = i;
        if (left < items.length && this._compare(items[left], items[smallest]) < 0) smallest = left;
        if (right < items.length && this._compare(items[right], items[smallest]) < 0) smallest = right;
        if (smallest === i) break;
        var tmp = items[i];
        items[i] = items[smallest];
        items[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  /**
   * Hierarchical Navigable Small World graph.
   *
   * Each inserted vector is assigned a maximum layer drawn from a
   * geometric distribution, P(level >= l) = exp(-l / mL) with
   * mL = 1 / ln(M). Upper layers are sparse "express lanes"; layer 0
   * contains every node. Search greedily descends from the entry point
   * through the sparse layers, then runs a best-first beam search of
   * width efSearch on layer 0.
   *
   * Options: M (max neighbours per node per layer; 2M on layer 0),
   * efConstruction (beam width while building), seed (layer RNG).
   */
  function HNSW(options) {
    var opts = options || {};
    this.M = opts.M || 16;
    this.efConstruction = opts.efConstruction || 200;
    this.mL = 1 / Math.log(this.M);
    this._rng = mulberry32(opts.seed == null ? 7 : opts.seed);
    this.nodes = []; // { id, vector, level, neighbors: number[][] }
    this.entryPoint = -1;
    this.maxLevel = -1;
    this.distanceComputations = 0; // reset per search by caller if desired
  }

  HNSW.prototype._randomLevel = function () {
    var r = this._rng();
    while (r === 0) r = this._rng();
    return Math.floor(-Math.log(r) * this.mL);
  };

  HNSW.prototype._dist = function (query, nodeId) {
    this.distanceComputations++;
    return euclideanSq(query, this.nodes[nodeId].vector);
  };

  // Best-first beam search on one layer. Returns up to `ef` closest
  // candidates found, sorted ascending by distance.
  HNSW.prototype._searchLayer = function (query, entryIds, ef, layer) {
    var visited = new Set(entryIds);
    var candidates = new Heap(function (a, b) { return a.distance - b.distance; }); // min-heap
    var results = new Heap(function (a, b) { return b.distance - a.distance; }); // max-heap, worst on top
    for (var e = 0; e < entryIds.length; e++) {
      var d0 = this._dist(query, entryIds[e]);
      candidates.push({ id: entryIds[e], distance: d0 });
      results.push({ id: entryIds[e], distance: d0 });
    }
    while (candidates.size() > 0) {
      var current = candidates.pop();
      var worst = results.peek();
      if (results.size() >= ef && current.distance > worst.distance) break;
      var neighbours = this.nodes[current.id].neighbors[layer] || [];
      for (var i = 0; i < neighbours.length; i++) {
        var nid = neighbours[i];
        if (visited.has(nid)) continue;
        visited.add(nid);
        var d = this._dist(query, nid);
        if (results.size() < ef || d < results.peek().distance) {
          candidates.push({ id: nid, distance: d });
          results.push({ id: nid, distance: d });
          if (results.size() > ef) results.pop();
        }
      }
    }
    var out = [];
    while (results.size() > 0) out.push(results.pop());
    out.sort(function (a, b) { return a.distance - b.distance || a.id - b.id; });
    return out;
  };

  // Neighbour-selection heuristic from the HNSW paper: keep a candidate
  // only if it is closer to the new node than to any already-selected
  // neighbour. This spreads edges across directions instead of clumping
  // them, which is what keeps the graph navigable.
  HNSW.prototype._selectNeighbors = function (candidates, m) {
    var selected = [];
    for (var i = 0; i < candidates.length && selected.length < m; i++) {
      var cand = candidates[i];
      var keep = true;
      for (var j = 0; j < selected.length; j++) {
        var dToSelected = euclideanSq(
          this.nodes[cand.id].vector,
          this.nodes[selected[j].id].vector
        );
        if (dToSelected < cand.distance) {
          keep = false;
          break;
        }
      }
      if (keep) selected.push(cand);
    }
    // If the heuristic was too strict, backfill with the closest leftovers
    // so nodes are not left under-connected.
    if (selected.length < m) {
      var chosen = new Set(selected.map(function (s) { return s.id; }));
      for (var k = 0; k < candidates.length && selected.length < m; k++) {
        if (!chosen.has(candidates[k].id)) selected.push(candidates[k]);
      }
    }
    return selected;
  };

  HNSW.prototype.insert = function (id, vector) {
    var level = this._randomLevel();
    var node = { id: id, vector: vector, level: level, neighbors: [] };
    for (var l = 0; l <= level; l++) node.neighbors.push([]);
    // Node ids double as array indices in this implementation.
    this.nodes[id] = node;

    if (this.entryPoint === -1) {
      this.entryPoint = id;
      this.maxLevel = level;
      return;
    }

    var entry = this.entryPoint;
    // Greedy descent through layers above the new node's level.
    for (var layer = this.maxLevel; layer > level; layer--) {
      var found = this._searchLayer(vector, [entry], 1, layer);
      if (found.length > 0) entry = found[0].id;
    }
    // Connect on every layer the new node participates in.
    for (var lc = Math.min(level, this.maxLevel); lc >= 0; lc--) {
      var candidates = this._searchLayer(vector, [entry], this.efConstruction, lc);
      var mMax = lc === 0 ? this.M * 2 : this.M;
      var selected = this._selectNeighbors(candidates, this.M);
      node.neighbors[lc] = selected.map(function (s) { return s.id; });
      for (var s = 0; s < selected.length; s++) {
        var neighbour = this.nodes[selected[s].id];
        neighbour.neighbors[lc].push(id);
        if (neighbour.neighbors[lc].length > mMax) {
          // Prune the neighbour's list back to mMax with the same heuristic.
          var scored = neighbour.neighbors[lc].map(function (nid) {
            return {
              id: nid,
              distance: euclideanSq(neighbour.vector, this.nodes[nid].vector)
            };
          }, this);
          scored.sort(function (a, b) { return a.distance - b.distance || a.id - b.id; });
          neighbour.neighbors[lc] = this._selectNeighbors(scored, mMax).map(function (x) {
            return x.id;
          });
        }
      }
      if (candidates.length > 0) entry = candidates[0].id;
    }
    if (level > this.maxLevel) {
      this.maxLevel = level;
      this.entryPoint = id;
    }
  };

  HNSW.prototype.build = function (vectors) {
    for (var i = 0; i < vectors.length; i++) this.insert(i, vectors[i]);
    return this;
  };

  /**
   * Approximate k-NN search. efSearch is the layer-0 beam width: larger
   * means higher recall and higher latency — the tradeoff the page charts.
   */
  HNSW.prototype.search = function (query, k, efSearch) {
    if (this.entryPoint === -1) return [];
    var ef = Math.max(efSearch || 50, k);
    var entry = this.entryPoint;
    for (var layer = this.maxLevel; layer > 0; layer--) {
      var found = this._searchLayer(query, [entry], 1, layer);
      if (found.length > 0) entry = found[0].id;
    }
    return this._searchLayer(query, [entry], ef, 0).slice(0, k);
  };

  HNSW.prototype.stats = function () {
    var perLayer = [];
    var totalEdges = 0;
    var degreeSum0 = 0;
    for (var i = 0; i < this.nodes.length; i++) {
      var node = this.nodes[i];
      if (!node) continue;
      for (var l = 0; l <= node.level; l++) {
        perLayer[l] = (perLayer[l] || 0) + 1;
        totalEdges += node.neighbors[l].length;
        if (l === 0) degreeSum0 += node.neighbors[0].length;
      }
    }
    return {
      nodeCount: this.nodes.length,
      maxLevel: this.maxLevel,
      entryPoint: this.entryPoint,
      nodesPerLayer: perLayer,
      totalEdges: totalEdges,
      avgDegreeLayer0: this.nodes.length ? degreeSum0 / this.nodes.length : 0,
      M: this.M,
      efConstruction: this.efConstruction
    };
  };

  /* ------------------------------------------------------------------ */
  /* Scalar int8 quantization                                            */
  /* ------------------------------------------------------------------ */

  /**
   * Per-dimension scalar quantization: each dimension's observed
   * [min, max] range is mapped onto 256 int8 codes. Storage drops from
   * 4 bytes/dimension (float32) to 1 byte/dimension, plus two float32
   * calibration values per dimension. Worst-case reconstruction error
   * per dimension is scale / 2, where scale = (max - min) / 255.
   */
  function fitScalarQuantizer(vectors) {
    var dim = vectors[0].length;
    var mins = new Float32Array(dim).fill(Infinity);
    var maxs = new Float32Array(dim).fill(-Infinity);
    for (var i = 0; i < vectors.length; i++) {
      for (var d = 0; d < dim; d++) {
        if (vectors[i][d] < mins[d]) mins[d] = vectors[i][d];
        if (vectors[i][d] > maxs[d]) maxs[d] = vectors[i][d];
      }
    }
    var scales = new Float32Array(dim);
    for (var j = 0; j < dim; j++) {
      scales[j] = maxs[j] > mins[j] ? (maxs[j] - mins[j]) / 255 : 1;
    }
    return { mins: mins, maxs: maxs, scales: scales, dim: dim };
  }

  function quantizeVector(vector, quantizer) {
    var codes = new Int8Array(quantizer.dim);
    for (var d = 0; d < quantizer.dim; d++) {
      var code = Math.round((vector[d] - quantizer.mins[d]) / quantizer.scales[d]);
      if (code < 0) code = 0;
      if (code > 255) code = 255;
      codes[d] = code - 128; // store as signed int8
    }
    return codes;
  }

  function dequantizeVector(codes, quantizer) {
    var out = new Float32Array(quantizer.dim);
    for (var d = 0; d < quantizer.dim; d++) {
      out[d] = quantizer.mins[d] + (codes[d] + 128) * quantizer.scales[d];
    }
    return out;
  }

  // Quantize a whole dataset and measure the reconstruction error.
  function quantizeDataset(vectors) {
    var quantizer = fitScalarQuantizer(vectors);
    var codes = vectors.map(function (v) { return quantizeVector(v, quantizer); });
    var reconstructed = codes.map(function (c) { return dequantizeVector(c, quantizer); });
    var maxAbsError = 0;
    var squaredErrorSum = 0;
    var valueCount = 0;
    for (var i = 0; i < vectors.length; i++) {
      for (var d = 0; d < quantizer.dim; d++) {
        var err = Math.abs(vectors[i][d] - reconstructed[i][d]);
        if (err > maxAbsError) maxAbsError = err;
        squaredErrorSum += err * err;
        valueCount++;
      }
    }
    var floatBytes = vectors.length * quantizer.dim * 4;
    var int8Bytes = vectors.length * quantizer.dim * 1;
    var calibrationBytes = quantizer.dim * 4 * 2; // mins + scales
    return {
      quantizer: quantizer,
      codes: codes,
      reconstructed: reconstructed,
      maxAbsError: maxAbsError,
      mse: squaredErrorSum / valueCount,
      floatBytes: floatBytes,
      int8Bytes: int8Bytes,
      calibrationBytes: calibrationBytes,
      memorySavingRatio: 1 - (int8Bytes + calibrationBytes) / floatBytes
    };
  }

  /* ------------------------------------------------------------------ */
  /* Evaluation                                                          */
  /* ------------------------------------------------------------------ */

  // Fraction of the exact top-k that the approximate result also returned.
  function recallAtK(approxIds, exactIds) {
    if (exactIds.length === 0) return 0;
    var exact = new Set(exactIds);
    var hits = 0;
    for (var i = 0; i < approxIds.length; i++) {
      if (exact.has(approxIds[i])) hits++;
    }
    return hits / exactIds.length;
  }

  // Mean recall@k of an index over a query set, scored against brute force.
  function evaluateRecall(index, vectors, queries, k, efSearch) {
    var total = 0;
    for (var i = 0; i < queries.length; i++) {
      var exact = bruteForceSearch(vectors, queries[i], k).map(function (r) { return r.id; });
      var approx = index.search(queries[i], k, efSearch).map(function (r) { return r.id; });
      total += recallAtK(approx, exact);
    }
    return total / queries.length;
  }

  return {
    DEFAULTS: DEFAULTS,
    mulberry32: mulberry32,
    gaussian: gaussian,
    generateDataset: generateDataset,
    generateQueries: generateQueries,
    euclideanSq: euclideanSq,
    bruteForceSearch: bruteForceSearch,
    HNSW: HNSW,
    fitScalarQuantizer: fitScalarQuantizer,
    quantizeVector: quantizeVector,
    dequantizeVector: dequantizeVector,
    quantizeDataset: quantizeDataset,
    recallAtK: recallAtK,
    evaluateRecall: evaluateRecall
  };
});
