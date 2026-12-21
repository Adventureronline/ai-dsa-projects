'use strict';
/* Node tests for the Sorting Algorithm Benchmark core.
 * Run: node --test tests/core.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../core.js');
const data = require('../data.js');

const ALGOS = core.ALGORITHMS.map((a) => a.id);
const DISTS = core.DISTRIBUTIONS.map((d) => d.id);
const nativeSort = (a) => a.slice().sort((x, y) => x - y);

/* ---------------- correctness ---------------- */

test('correctness: every algorithm × distribution × size matches native sort', () => {
  for (const algo of ALGOS) {
    for (const dist of DISTS) {
      for (const n of [0, 1, 2, 3, 10, 31, 32, 33, 100, 257]) {
        const input = core.generate(dist, n, 42);
        const before = input.slice();
        const result = core.sort(algo, input);
        assert.deepEqual(result.sorted, nativeSort(input),
          `${algo}/${dist}/n=${n}`);
        assert.deepEqual(input, before, `${algo} must not mutate its input`);
      }
    }
  }
});

test('correctness: empty, single, all-equal, negatives, already-sorted', () => {
  const cases = [[], [7], [4, 4, 4, 4], [-5, 3, -1, 0, -5, 3],
    [1, 2, 3, 4, 5], [5, 4, 3, 2, 1], [2, 1], [1, 2], [0, -0, 1, -1]];
  for (const algo of ALGOS) {
    for (const input of cases) {
      assert.deepEqual(core.sort(algo, input).sorted, nativeSort(input),
        `${algo} on ${JSON.stringify(input)}`);
    }
  }
});

test('correctness: larger random arrays (n=2000) for the n log n sorts', () => {
  for (const algo of ['quicksort', 'mergesort', 'heapsort', 'timsort']) {
    const input = core.generate('random', 2000, 99);
    assert.deepEqual(core.sort(algo, input).sorted, nativeSort(input), algo);
  }
});

test('timsort-lite: equal adjacents break a descending run (stability mechanism)', () => {
  /* Strictly descending input is ONE run (n-1 comparisons). Insert
   * one equal adjacent pair and the run must break there — reversing
   * a non-strict descending run would swap equal keys and break
   * stability, which is why real Timsort also requires strictness. */
  const strict = Array.from({ length: 100 }, (_, i) => 100 - i);
  assert.equal(core.timsortLite(strict).comparisons, 99);
  const withEqual = strict.slice();
  withEqual[50] = withEqual[49];
  const r = core.timsortLite(withEqual);
  assert.deepEqual(r.sorted, nativeSort(withEqual));
  assert.ok(r.comparisons > 99, `comparisons ${r.comparisons}`);
});

test('unknown algorithm / distribution throw', () => {
  assert.throws(() => core.sort('bogosort', [1]), /unknown algorithm/);
  assert.throws(() => core.generate('gaussian', 10, 1), /unknown distribution/);
});

/* ---------------- counters: exact known values ---------------- */

test('counters: insertion on sorted is exactly n-1 comparisons, 0 writes', () => {
  for (const n of [2, 10, 100, 1000]) {
    const r = core.insertionSort(core.generate('sorted', n, 42));
    assert.equal(r.comparisons, n - 1);
    assert.equal(r.writes, 0);
    assert.equal(r.swaps, 0);
  }
});

test('counters: insertion on reverse is exactly n(n-1)/2 comparisons', () => {
  for (const n of [10, 100, 1000]) {
    const r = core.insertionSort(core.generate('reverse', n, 42));
    assert.equal(r.comparisons, (n * (n - 1)) / 2);
  }
});

test('counters: timsort-lite on sorted and reverse is exactly n-1 comparisons', () => {
  const sorted = core.timsortLite(core.generate('sorted', 1000, 42));
  assert.equal(sorted.comparisons, 999);
  assert.equal(sorted.writes, 0);
  const reverse = core.timsortLite(core.generate('reverse', 1000, 42));
  assert.equal(reverse.comparisons, 999);
  assert.equal(reverse.swaps, 500);
  assert.equal(reverse.writes, 1000);
});

test('counters: mergesort comparisons within n·ceil(log2 n), writes exact per level', () => {
  for (const dist of DISTS) {
    const r = core.mergesort(core.generate(dist, 1000, 42));
    assert.ok(r.comparisons <= 1000 * Math.ceil(Math.log2(1000)),
      `${dist}: ${r.comparisons}`);
    assert.ok(r.comparisons > 0);
    assert.equal(r.swaps, 0);
  }
  /* n=1024 (power of two): exactly 10 levels × 1024 copy-back writes. */
  const r = core.mergesort(core.generate('random', 1024, 42));
  assert.equal(r.writes, 10240);
});

test('counters: positive for non-trivial inputs, zero for n<2', () => {
  for (const algo of ALGOS) {
    const r = core.sort(algo, core.generate('random', 100, 42));
    assert.ok(r.comparisons > 0, algo);
    assert.ok(r.writes > 0, algo);
    for (const tiny of [[], [1]]) {
      const t = core.sort(algo, tiny);
      assert.equal(t.comparisons, 0, algo);
      assert.equal(t.swaps, 0, algo);
      assert.equal(t.writes, 0, algo);
    }
  }
});

test('counters: writes = 2·swaps for swap-only sorts (quick/heap)', () => {
  for (const algo of ['quicksort', 'heapsort']) {
    for (const dist of DISTS) {
      const r = core.sort(algo, core.generate(dist, 500, 42));
      assert.equal(r.writes, 2 * r.swaps, `${algo}/${dist}`);
    }
  }
});

test('headline counters pinned: n=1000, seed 42, random + sorted (README table)', () => {
  const expected = {
    random: {
      quicksort: [10436, 5099, 10198],
      mergesort: [8724, 0, 9976],
      heapsort: [16859, 9063, 18126],
      insertion: [258825, 0, 258822],
      timsort: [13076, 17, 13068]
    },
    sorted: {
      quicksort: [9451, 976, 1952],
      mergesort: [4932, 0, 9976],
      heapsort: [17583, 9708, 19416],
      insertion: [999, 0, 0],
      timsort: [999, 0, 0]
    }
  };
  for (const dist of Object.keys(expected)) {
    for (const algo of ALGOS) {
      const r = core.sort(algo, core.generate(dist, data.HEADLINE.n, data.HEADLINE.seed));
      assert.deepEqual([r.comparisons, r.swaps, r.writes], expected[dist][algo],
        `${algo}/${dist}`);
    }
  }
});

test('quicksort: median-of-three keeps sorted/reverse in n log n regime', () => {
  for (const dist of ['sorted', 'reverse']) {
    const r = core.quicksort(core.generate(dist, 1000, 42));
    assert.ok(r.comparisons < 2 * 1000 * Math.log2(1000),
      `${dist}: ${r.comparisons}`);
  }
});

test('quicksort: many-duplicates degrades far beyond random (Lomuto equal keys)', () => {
  const dup = core.quicksort(core.generate('duplicates', 1000, 42));
  const rand = core.quicksort(core.generate('random', 1000, 42));
  assert.equal(dup.comparisons, 56018); /* pinned */
  assert.ok(dup.comparisons > 5 * rand.comparisons,
    `${dup.comparisons} vs ${rand.comparisons}`);
});

/* ---------------- generators ---------------- */

test('generators: deterministic per seed, different seeds differ', () => {
  for (const dist of DISTS) {
    assert.deepEqual(core.generate(dist, 200, 7), core.generate(dist, 200, 7), dist);
  }
  assert.notDeepEqual(core.generate('random', 200, 7), core.generate('random', 200, 8));
});

test('generators: sorted is sorted, reverse is strictly descending, same multiset', () => {
  const n = 500;
  const sorted = core.generate('sorted', n, 42);
  assert.ok(core.isSorted(sorted));
  assert.deepEqual(sorted, Array.from({ length: n }, (_, i) => i + 1));
  const reverse = core.generate('reverse', n, 42);
  for (let i = 1; i < n; i++) assert.ok(reverse[i] < reverse[i - 1]);
  const multiset = nativeSort(core.generate('random', n, 42));
  for (const dist of ['sorted', 'reverse', 'nearly']) {
    assert.deepEqual(nativeSort(core.generate(dist, n, 42)), multiset, dist);
  }
});

test('generators: nearly-sorted displaces at most ~5% of positions', () => {
  const n = 1000;
  const nearly = core.generate('nearly', n, 42);
  const sorted = core.generate('sorted', n, 42);
  const displaced = nearly.filter((v, i) => v !== sorted[i]).length;
  const maxDisplaced = 2 * Math.max(1, Math.round(core.NEARLY_SWAP_FRACTION * n));
  assert.ok(displaced > 0 && displaced <= maxDisplaced,
    `${displaced} displaced, cap ${maxDisplaced}`);
  assert.ok(!core.isSorted(nearly));
});

test('generators: many-duplicates cardinality is exactly the pool size at n=1000', () => {
  const distinct = new Set(core.generate('duplicates', 1000, 42));
  assert.equal(distinct.size, core.DUPLICATE_DISTINCT);
  assert.ok(distinct.size < 1000 / 10);
});

test('generators: n=0 and n=1 edge cases for every distribution', () => {
  for (const dist of DISTS) {
    assert.deepEqual(core.generate(dist, 0, 42), [], dist);
    assert.equal(core.generate(dist, 1, 42).length, 1, dist);
  }
});

/* ---------------- step recording ---------------- */

test('steps: replaying recorded steps reproduces the sorted array (all algos × dists)', () => {
  for (const algo of ALGOS) {
    for (const dist of DISTS) {
      const input = core.generate(dist, 80, 42);
      const r = core.sort(algo, input, { recordSteps: true });
      assert.deepEqual(core.replaySteps(input, r.steps), r.sorted,
        `${algo}/${dist}`);
      assert.ok(core.isSorted(r.sorted));
    }
  }
});

test('steps: recorded steps account for the counters exactly', () => {
  for (const algo of ALGOS) {
    const input = core.generate('random', 120, 42);
    const r = core.sort(algo, input, { recordSteps: true });
    const compares = r.steps.filter((s) => s.type === 'compare').length;
    const swaps = r.steps.filter((s) => s.type === 'swap').length;
    const writes = r.steps.filter((s) => s.type === 'write').length;
    assert.equal(compares, r.comparisons, algo);
    assert.equal(swaps, r.swaps, algo);
    assert.equal(writes + 2 * swaps, r.writes, algo);
    /* Recording must not change the counters. */
    const plain = core.sort(algo, input);
    assert.equal(plain.comparisons, r.comparisons, algo);
    assert.equal(plain.steps, undefined, algo);
  }
});

/* ---------------- benchmark ---------------- */

test('benchmark: median timing with injected clock, counters exact', () => {
  let t = 0;
  const durations = [10, 30, 20]; /* median 20 */
  let call = 0;
  const nowFn = () => {
    /* Called twice per repeat: start, end. */
    const isEnd = call % 2 === 1;
    const value = isEnd ? t + durations[(call - 1) / 2] : t;
    if (isEnd) t = value + 100;
    call++;
    return value;
  };
  const cell = core.benchmarkCell('mergesort', 'random', 100, 42, 3, nowFn);
  assert.equal(cell.medianMs, 20);
  assert.equal(cell.comparisons,
    core.mergesort(core.generate('random', 100, 42)).comparisons);
  assert.equal(cell.repeats, 3);
});

test('benchmark: runBenchmark covers the full grid', () => {
  const rows = core.runBenchmark({
    algorithms: ALGOS, distributions: DISTS,
    sizes: [50, 100], seed: 42, repeats: 1
  });
  assert.equal(rows.length, 5 * 5 * 2);
  for (const row of rows) {
    assert.ok(row.comparisons > 0);
    assert.ok(row.medianMs >= 0);
  }
});

test('median: odd and even lengths', () => {
  assert.equal(core.median([3, 1, 2]), 2);
  assert.equal(core.median([4, 1, 3, 2]), 2.5);
  assert.equal(core.median([5]), 5);
});

/* ---------------- growth / complexity verification ---------------- */

test('growth: expected classes encode the known exceptions', () => {
  assert.equal(core.expectedClass('insertion', 'sorted'), 'linear');
  assert.equal(core.expectedClass('insertion', 'nearly'), 'quadratic');
  assert.equal(core.expectedClass('timsort', 'sorted'), 'linear');
  assert.equal(core.expectedClass('timsort', 'reverse'), 'linear');
  assert.equal(core.expectedClass('timsort', 'random'), 'nlogn');
  assert.equal(core.expectedClass('quicksort', 'sorted'), 'nlogn');
  assert.equal(core.expectedClass('quicksort', 'duplicates'), 'quadratic');
  assert.equal(core.expectedClass('mergesort', 'sorted'), 'nlogn');
  assert.equal(core.expectedClass('heapsort', 'reverse'), 'nlogn');
});

test('growth: expected ratios — linear 2, quadratic 4, n log n between', () => {
  assert.equal(core.expectedRatio('linear', 1000), 2);
  assert.equal(core.expectedRatio('quadratic', 1000), 4);
  const r = core.expectedRatio('nlogn', 1000);
  assert.ok(r > 2 && r < 2.3, String(r));
});

test('growth: insertion random ratio ≈ 4, mergesort ratio ≈ 2.2 (base 500, seed 42)', () => {
  const ins = core.growthRow('insertion', 'random', 500, 42);
  assert.ok(Math.abs(ins.ratio - 4) / 4 <= core.RATIO_TOLERANCE,
    `insertion ratio ${ins.ratio}`);
  assert.equal(ins.verdict, 'matches');
  const merge = core.growthRow('mergesort', 'random', 500, 42);
  assert.ok(merge.ratio > 2 && merge.ratio < 2.45, `mergesort ratio ${merge.ratio}`);
  assert.equal(merge.verdict, 'matches');
});

test('growth: all 25 rows match theory at the headline base 1000, seed 42', () => {
  const rows = core.growthAnalysis(data.GROWTH.defaultBase, data.GROWTH.seed);
  assert.equal(rows.length, 25);
  for (const row of rows) {
    assert.equal(row.verdict, 'matches',
      `${row.algorithm}/${row.distribution} ratio ${row.ratio.toFixed(3)} ` +
      `vs expected ${row.expectedRatio.toFixed(3)}`);
  }
});

test('growth: pinned ratios for the headline exceptions (base 1000, seed 42)', () => {
  const pin = (algo, dist, comparisonsN, comparisons2N) => {
    const row = core.growthRow(algo, dist, 1000, 42);
    assert.equal(row.comparisonsN, comparisonsN, `${algo}/${dist} n`);
    assert.equal(row.comparisons2N, comparisons2N, `${algo}/${dist} 2n`);
  };
  pin('insertion', 'sorted', 999, 1999);
  pin('timsort', 'reverse', 999, 1999);
  pin('quicksort', 'duplicates', 56018, 213149);
  pin('insertion', 'nearly', 18688, 67785);
});

test('growth: small bases honestly deviate (quicksort nearly-sorted, base 250)', () => {
  /* The panel must be capable of saying "does not match": at base
   * 250 seed 42 this row deviates far beyond tolerance. Pinning the
   * deviation guards against tolerance being widened to hide it. */
  const row = core.growthRow('quicksort', 'nearly', 250, 42);
  assert.equal(row.verdict, 'above prediction');
  assert.ok(row.deviation > core.RATIO_TOLERANCE);
});

/* ---------------- labelled checks ---------------- */

test('labelled checks: all pass', () => {
  const checks = core.runChecks();
  assert.equal(checks.passed, checks.total,
    JSON.stringify(checks.results.filter((r) => !r.pass)));
  assert.ok(checks.total >= 16);
});
