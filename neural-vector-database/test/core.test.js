'use strict';
/*
 * Node test suite for core.js — the same module the browser page loads.
 * Run:  node --test "test/*.test.js"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../core.js');

// Shared fixtures: the exact dataset the page ships.
const dataset = V.generateDataset();
const queries = V.generateQueries(dataset.centers);
const index = new V.HNSW({ M: 16, efConstruction: 200, seed: 7 }).build(dataset.vectors);

test('dataset is deterministic for a fixed seed', () => {
  const again = V.generateDataset();
  assert.equal(again.count, dataset.count);
  assert.equal(again.dim, dataset.dim);
  for (let i = 0; i < dataset.count; i += 199) {
    assert.deepEqual(Array.from(again.vectors[i]), Array.from(dataset.vectors[i]));
  }
  const different = V.generateDataset({ seed: 43 });
  assert.notDeepEqual(Array.from(different.vectors[0]), Array.from(dataset.vectors[0]));
});

test('dataset shape matches the documented spec', () => {
  assert.equal(dataset.count, 2000);
  assert.equal(dataset.dim, 32);
  assert.equal(dataset.clusters, 16);
  assert.equal(queries.length, 100);
  assert.ok(dataset.vectors.every((v) => v.length === 32));
  // Balanced clusters by construction.
  const perCluster = new Array(16).fill(0);
  dataset.labels.forEach((l) => perCluster[l]++);
  assert.ok(perCluster.every((n) => n === 125));
});

test('brute force returns exact nearest neighbours (hand-checked)', () => {
  const vectors = [
    new Float32Array([0, 0]),
    new Float32Array([3, 4]), // distance^2 = 25 from origin
    new Float32Array([1, 1]), // distance^2 = 2
    new Float32Array([-2, 0]) // distance^2 = 4
  ];
  const res = V.bruteForceSearch(vectors, new Float32Array([0, 0]), 3);
  assert.deepEqual(res.map((r) => r.id), [0, 2, 3]);
  assert.deepEqual(res.map((r) => r.distance), [0, 2, 4]);
});

test('HNSW search returns k results sorted by distance', () => {
  const res = index.search(queries[0], 10, 40);
  assert.equal(res.length, 10);
  for (let i = 1; i < res.length; i++) {
    assert.ok(res[i].distance >= res[i - 1].distance, 'distances must be non-decreasing');
  }
  const ids = new Set(res.map((r) => r.id));
  assert.equal(ids.size, 10, 'result ids must be unique');
});

test('HNSW recall@10 vs brute force clears the quality bar', () => {
  // Thresholds sit below the measured values (see README) with headroom
  // for platform float differences, but far above a broken index.
  const recallEf10 = V.evaluateRecall(index, dataset.vectors, queries, 10, 10);
  const recallEf40 = V.evaluateRecall(index, dataset.vectors, queries, 10, 40);
  const recallEf160 = V.evaluateRecall(index, dataset.vectors, queries, 10, 160);
  assert.ok(recallEf10 >= 0.95, `recall@10 ef=10 was ${recallEf10}`);
  assert.ok(recallEf40 >= 0.99, `recall@10 ef=40 was ${recallEf40}`);
  assert.ok(recallEf160 >= 0.99, `recall@10 ef=160 was ${recallEf160}`);
  // Wider beam must not hurt recall (monotone in expectation; allow ties).
  assert.ok(recallEf160 >= recallEf10);
});

test('higher M does not hurt recall at fixed efSearch', () => {
  const small = new V.HNSW({ M: 8, efConstruction: 200, seed: 7 }).build(dataset.vectors);
  const recallSmall = V.evaluateRecall(small, dataset.vectors, queries, 10, 10);
  const recallDefault = V.evaluateRecall(index, dataset.vectors, queries, 10, 10);
  assert.ok(recallDefault >= recallSmall,
    `M=16 recall ${recallDefault} should be >= M=8 recall ${recallSmall} at ef=10`);
});

test('HNSW graph structure is sane', () => {
  const s = index.stats();
  assert.equal(s.nodeCount, 2000);
  assert.equal(s.nodesPerLayer[0], 2000, 'every node lives on layer 0');
  for (let l = 1; l < s.nodesPerLayer.length; l++) {
    assert.ok(s.nodesPerLayer[l] < s.nodesPerLayer[l - 1],
      'upper layers must be sparser than lower layers');
  }
  assert.ok(s.avgDegreeLayer0 > 0 && s.avgDegreeLayer0 <= 32,
    'layer-0 degree is capped at 2M = 32');
  // No self-loops, no dangling neighbour ids, degree caps respected.
  for (const node of index.nodes) {
    node.neighbors.forEach((list, layer) => {
      const cap = layer === 0 ? 32 : 16;
      assert.ok(list.length <= cap, `degree cap exceeded on layer ${layer}`);
      for (const nid of list) {
        assert.notEqual(nid, node.id, 'self-loop found');
        assert.ok(index.nodes[nid], 'dangling neighbour id');
        assert.ok(index.nodes[nid].level >= layer,
          'neighbour must exist on the layer it is linked from');
      }
    });
  }
});

test('HNSW build is deterministic for a fixed seed', () => {
  const a = new V.HNSW({ M: 16, efConstruction: 200, seed: 7 }).build(dataset.vectors);
  const b = new V.HNSW({ M: 16, efConstruction: 200, seed: 7 }).build(dataset.vectors);
  assert.equal(a.entryPoint, b.entryPoint);
  assert.deepEqual(a.stats().nodesPerLayer, b.stats().nodesPerLayer);
  assert.deepEqual(
    a.search(queries[0], 10, 40).map((r) => r.id),
    b.search(queries[0], 10, 40).map((r) => r.id)
  );
});

test('empty index searches safely', () => {
  const empty = new V.HNSW({ M: 16 });
  assert.deepEqual(empty.search(queries[0], 10, 40), []);
});

test('int8 quantization respects its error bound', () => {
  const q = V.quantizeDataset(dataset.vectors);
  // Per-dimension reconstruction error is bounded by scale / 2.
  const maxScale = Math.max(...Array.from(q.quantizer.scales));
  assert.ok(q.maxAbsError <= maxScale / 2 + 1e-6,
    `max error ${q.maxAbsError} exceeds bound ${maxScale / 2}`);
  assert.ok(q.mse > 0 && q.mse < 0.01, `MSE ${q.mse} out of expected range`);
  // Codes really are int8.
  assert.ok(q.codes.every((c) => c instanceof Int8Array && c.length === 32));
});

test('int8 quantization memory saving is measured, not asserted', () => {
  const q = V.quantizeDataset(dataset.vectors);
  assert.equal(q.floatBytes, 2000 * 32 * 4);
  assert.equal(q.int8Bytes, 2000 * 32 * 1);
  assert.equal(q.calibrationBytes, 32 * 4 * 2);
  // ~74.9% once calibration overhead is included.
  assert.ok(q.memorySavingRatio > 0.74 && q.memorySavingRatio < 0.75,
    `saving ratio was ${q.memorySavingRatio}`);
});

test('quantized index keeps usable recall against float ground truth', () => {
  const q = V.quantizeDataset(dataset.vectors);
  const quantIndex = new V.HNSW({ M: 16, efConstruction: 200, seed: 7 })
    .build(q.reconstructed);
  const recall = V.evaluateRecall(quantIndex, dataset.vectors, queries, 10, 80);
  assert.ok(recall >= 0.90, `quantized recall@10 was ${recall}`);
  assert.ok(recall < 1.0, 'quantization should cost some recall on this dataset');
});

test('recallAtK scores overlap correctly', () => {
  assert.equal(V.recallAtK([1, 2, 3], [1, 2, 3]), 1);
  assert.equal(V.recallAtK([4, 5, 6], [1, 2, 3]), 0);
  assert.equal(V.recallAtK([1, 9, 3], [1, 2, 3]), 2 / 3);
  assert.equal(V.recallAtK([], []), 0);
});
