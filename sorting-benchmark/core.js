/*
 * Sorting Algorithm Benchmark — core logic.
 * UMD module: works in the browser (window.SortCore) and in Node
 * (module.exports), so the exact code the page runs is the code the
 * tests exercise. No dependencies, no network calls, no API keys.
 *
 * Five comparison sorts implemented from scratch, each instrumented
 * with exact operation counters:
 *   - quicksort      median-of-three pivot, Lomuto partition
 *   - mergesort      top-down, stable, auxiliary array
 *   - heapsort       in-place binary max-heap
 *   - insertion sort stable, adaptive (O(n) on sorted input)
 *   - timsort-lite   SIMPLIFIED Timsort: natural run detection
 *                    (ascending, or strictly descending then reversed),
 *                    short runs extended to MIN_RUN by insertion sort,
 *                    then adjacent runs merged pairwise. It is NOT
 *                    CPython's full Timsort: no galloping mode, no
 *                    run-stack merge invariants, no binary insertion.
 *                    The label "lite" is deliberate and stays.
 *
 * Counter definitions (exact, machine-independent):
 *   - comparisons: every element-vs-element comparison, including
 *     median-of-three selection, heap child selection, and run
 *     detection. Index/bounds checks are not counted.
 *   - swaps: exchanges of two distinct positions in the main array.
 *     Self-swaps are skipped and never counted.
 *   - writes: assignments into the main array. A swap is 2 writes;
 *     an insertion shift or final placement is 1; a merge copy-back
 *     is 1 per element. Copies into auxiliary buffers are NOT
 *     counted (documented, so merge-based writes are a lower bound
 *     on total memory traffic, not the whole of it).
 *
 * Timing is a different beast: wall-clock milliseconds are
 * machine-dependent and noisy (JIT warmup, GC, timer resolution).
 * The benchmark therefore reports the MEDIAN of repeated runs and
 * labels timing as indicative; the counters above are the exact,
 * reproducible part of every claim on the page.
 *
 * Step recording (optional, for the visualizer): each comparison,
 * swap and non-swap write can be recorded as a step. Replaying the
 * swap/write steps in order on the input reproduces the sorted
 * output exactly; the tests assert this, plus the invariant that
 * recorded compare/swap/write steps account for the counters
 * exactly (writes = write-steps + 2 * swap-steps).
 *
 * Quicksort worst case, stated plainly: median-of-three makes
 * sorted/reverse-sorted input split near the middle, so the classic
 * O(n^2) sorted-input trap does not bite. The worst case is still
 * O(n^2) — an adversarial ordering can defeat any fixed pivot rule,
 * and Lomuto partition with a strict "< pivot" test degrades on
 * many-duplicates input: elements equal to the pivot all land on one
 * side, so a run of equal values is peeled one element at a time.
 * The benchmark measures that degradation instead of hiding it; a
 * three-way (Dutch national flag) partition would fix it and is
 * noted as a limit, not silently included.
 */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    global.SortCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MIN_RUN = 32; /* timsort-lite run-extension target (CPython: 32..64) */

  var ALGORITHMS = [
    { id: 'quicksort', label: 'Quicksort', full: 'Quicksort (median-of-three, Lomuto)' },
    { id: 'mergesort', label: 'Mergesort', full: 'Mergesort (top-down, stable)' },
    { id: 'heapsort', label: 'Heapsort', full: 'Heapsort (binary max-heap)' },
    { id: 'insertion', label: 'Insertion', full: 'Insertion Sort' },
    { id: 'timsort', label: 'Timsort-lite', full: 'Timsort-lite (simplified Timsort)' }
  ];

  var DISTRIBUTIONS = [
    { id: 'random', label: 'Random', full: 'Random permutation of 1..n' },
    { id: 'sorted', label: 'Sorted', full: 'Sorted ascending' },
    { id: 'reverse', label: 'Reverse-sorted', full: 'Reverse-sorted descending' },
    { id: 'nearly', label: 'Nearly-sorted', full: 'Nearly-sorted (few % displaced)' },
    { id: 'duplicates', label: 'Many duplicates', full: 'Many duplicates (10 distinct values)' }
  ];

  /* ---------------- Seeded RNG (mulberry32, from scratch) ---------------- */
  function mulberry32(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------------- Input generators ----------------
   * Deterministic per (distribution, n, seed). Random / sorted /
   * reverse / nearly share ONE multiset — the distinct values 1..n —
   * so cross-distribution comparisons differ only in order, never
   * in values: random is a uniform shuffle (Fisher-Yates) of 1..n,
   * sorted is 1..n, reverse is n..1 (strictly descending, which is
   * what lets timsort-lite see one descending run; equal adjacent
   * values would break it, as they do in real Timsort).
   * Many-duplicates is the exception by construction: values come
   * from a fixed pool of 10 distinct heights.
   *
   * Nearly-sorted definition, exactly: start from the sorted array,
   * then perform k = max(1, round(0.025 * n)) swaps of uniformly
   * random position pairs, so up to ~5% of positions are displaced —
   * globally, not locally. That choice matters and is measured on
   * the page: a displaced element can sit O(n) positions from home,
   * creating O(n) inversions per swap, so insertion sort stays
   * quadratic (with a small constant) on this distribution. A
   * locally-displaced definition would behave differently; this one
   * is stated so the numbers can be interpreted. */
  var DUPLICATE_DISTINCT = 10;
  var NEARLY_SWAP_FRACTION = 0.025;

  function generate(distribution, n, seed) {
    n = Math.max(0, Math.floor(n) || 0);
    var rng = mulberry32(seed);
    var a = [];
    var i;
    if (distribution === 'duplicates') {
      for (i = 0; i < n; i++) {
        a.push(1 + Math.floor(rng() * DUPLICATE_DISTINCT) * 111);
      }
      return a;
    }
    for (i = 0; i < n; i++) a.push(i + 1);
    /* Fisher-Yates shuffle: uniform random permutation of 1..n.
     * Runs for every non-duplicates distribution so the RNG stream
     * position (and therefore the nearly-sorted swaps below) is a
     * function of seed and n only. */
    for (i = n - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    if (distribution === 'random') return a;
    var sorted = a.slice().sort(function (x, y) { return x - y; });
    if (distribution === 'sorted') return sorted;
    if (distribution === 'reverse') return sorted.reverse();
    if (distribution === 'nearly') {
      if (n < 2) return sorted;
      var swaps = Math.max(1, Math.round(NEARLY_SWAP_FRACTION * n));
      for (i = 0; i < swaps; i++) {
        var p = Math.floor(rng() * n);
        var q = Math.floor(rng() * n);
        var tmp = sorted[p]; sorted[p] = sorted[q]; sorted[q] = tmp;
      }
      return sorted;
    }
    throw new Error('unknown distribution: ' + distribution);
  }

  /* ---------------- Instrumented sort machinery ----------------
   * Every algorithm works on a copy (input is never mutated) and
   * funnels element comparisons / swaps / writes through helpers so
   * counting and step recording cannot drift apart. */
  function makeContext(input, recordSteps) {
    return {
      a: input.slice(),
      comparisons: 0,
      swaps: 0,
      writes: 0,
      steps: recordSteps ? [] : null
    };
  }
  /* Compare a[i] with a[j]; returns negative/0/positive. */
  function cmp(ctx, i, j) {
    ctx.comparisons++;
    if (ctx.steps) ctx.steps.push({ type: 'compare', i: i, j: j });
    return ctx.a[i] < ctx.a[j] ? -1 : (ctx.a[i] > ctx.a[j] ? 1 : 0);
  }
  /* Compare a[i] with a held value (insertion key / pivot value).
   * j is the index the value came from, for highlighting only. */
  function cmpValue(ctx, i, value, j) {
    ctx.comparisons++;
    if (ctx.steps) ctx.steps.push({ type: 'compare', i: i, j: j });
    return ctx.a[i] < value ? -1 : (ctx.a[i] > value ? 1 : 0);
  }
  function swap(ctx, i, j) {
    if (i === j) return;
    var tmp = ctx.a[i]; ctx.a[i] = ctx.a[j]; ctx.a[j] = tmp;
    ctx.swaps++;
    ctx.writes += 2;
    if (ctx.steps) ctx.steps.push({ type: 'swap', i: i, j: j });
  }
  function write(ctx, i, value) {
    ctx.a[i] = value;
    ctx.writes++;
    if (ctx.steps) ctx.steps.push({ type: 'write', i: i, value: value });
  }
  function finish(ctx, algorithm) {
    var result = {
      algorithm: algorithm,
      sorted: ctx.a,
      n: ctx.a.length,
      comparisons: ctx.comparisons,
      swaps: ctx.swaps,
      writes: ctx.writes
    };
    if (ctx.steps) result.steps = ctx.steps;
    return result;
  }

  /* ---------------- Insertion sort ----------------
   * Stable. On sorted input each element costs exactly one failing
   * comparison and no writes: comparisons = n - 1, the adaptive
   * best case the checks pin. On reverse input comparisons =
   * n(n-1)/2. Shifts are writes; the final placement is a write
   * only when the key actually moved. */
  function insertionRange(ctx, lo, hi, start) { /* inclusive hi */
    /* Elements lo..start-1 are assumed already sorted (timsort-lite
     * passes its detected run length); default start = lo + 1. */
    for (var i = (start == null ? lo + 1 : start); i <= hi; i++) {
      var key = ctx.a[i];
      var j = i - 1;
      while (j >= lo) {
        ctx.comparisons++;
        if (ctx.steps) ctx.steps.push({ type: 'compare', i: j, j: i });
        if (ctx.a[j] > key) {
          write(ctx, j + 1, ctx.a[j]);
          j--;
        } else break;
      }
      if (j + 1 !== i) write(ctx, j + 1, key);
    }
  }
  function insertionSort(input, opts) {
    var ctx = makeContext(input, opts && opts.recordSteps);
    insertionRange(ctx, 0, ctx.a.length - 1);
    return finish(ctx, 'insertion');
  }

  /* ---------------- Quicksort ----------------
   * Median-of-three pivot (first / middle / last, ordered with a
   * 3-comparison network; the median is swapped to hi), then Lomuto
   * partition with strict "< pivot". Recursing into the SMALLER side
   * and looping on the larger bounds stack depth to O(log n) even
   * when partitions are degenerate (many-duplicates) — depth is
   * bounded, time is not: degenerate partitions still cost O(n^2)
   * comparisons there, which the benchmark shows. Not stable. */
  function quicksortRange(ctx, lo, hi) {
    while (lo < hi) {
      var pivotIndex = partition(ctx, lo, hi);
      if (pivotIndex - lo < hi - pivotIndex) {
        quicksortRange(ctx, lo, pivotIndex - 1);
        lo = pivotIndex + 1;
      } else {
        quicksortRange(ctx, pivotIndex + 1, hi);
        hi = pivotIndex - 1;
      }
    }
  }
  function partition(ctx, lo, hi) {
    if (hi - lo === 1) {
      if (cmp(ctx, lo, hi) > 0) swap(ctx, lo, hi);
      return lo; /* a[lo] is in place; caller loops on the rest */
    }
    var mid = lo + ((hi - lo) >> 1);
    /* Order a[lo] <= a[mid] <= a[hi] (3 comparisons), then move the
     * median to hi as the Lomuto pivot. a[lo] <= pivot afterwards is
     * a free sentinel fact, though Lomuto does not need it. */
    if (cmp(ctx, lo, mid) > 0) swap(ctx, lo, mid);
    if (cmp(ctx, mid, hi) > 0) swap(ctx, mid, hi);
    if (cmp(ctx, lo, mid) > 0) swap(ctx, lo, mid);
    swap(ctx, mid, hi);
    var pivot = ctx.a[hi];
    var i = lo;
    for (var j = lo; j < hi; j++) {
      if (cmpValue(ctx, j, pivot, hi) < 0) {
        swap(ctx, i, j);
        i++;
      }
    }
    swap(ctx, i, hi);
    return i;
  }
  function quicksort(input, opts) {
    var ctx = makeContext(input, opts && opts.recordSteps);
    quicksortRange(ctx, 0, ctx.a.length - 1);
    return finish(ctx, 'quicksort');
  }

  /* ---------------- Mergesort ----------------
   * Top-down, stable (left wins ties). Comparisons are bounded by
   * n * ceil(log2 n); writes are exactly n per level of copy-back
   * (auxiliary copies uncounted, per the header definition). Sorted
   * input does NOT short-circuit: still Theta(n log n) comparisons
   * (~(n/2) log2 n, since the left half exhausts first) — the
   * non-adaptivity timsort-lite exists to fix. */
  function mergeRanges(ctx, aux, lo, mid, hi) { /* [lo,mid) + [mid,hi) */
    var i = lo, j = mid, k = lo;
    while (i < mid && j < hi) {
      if (cmp(ctx, i, j) <= 0) aux[k++] = ctx.a[i++];
      else aux[k++] = ctx.a[j++];
    }
    while (i < mid) aux[k++] = ctx.a[i++];
    while (j < hi) aux[k++] = ctx.a[j++];
    for (k = lo; k < hi; k++) write(ctx, k, aux[k]);
  }
  function mergesortRange(ctx, aux, lo, hi) { /* [lo, hi) */
    if (hi - lo < 2) return;
    var mid = lo + ((hi - lo) >> 1);
    mergesortRange(ctx, aux, lo, mid);
    mergesortRange(ctx, aux, mid, hi);
    mergeRanges(ctx, aux, lo, mid, hi);
  }
  function mergesort(input, opts) {
    var ctx = makeContext(input, opts && opts.recordSteps);
    mergesortRange(ctx, new Array(ctx.a.length), 0, ctx.a.length);
    return finish(ctx, 'mergesort');
  }

  /* ---------------- Heapsort ----------------
   * In-place binary max-heap: Floyd build (sift down from the last
   * parent), then repeatedly swap the max to the end and sift down.
   * Sift-down counts a comparison for choosing the larger child
   * (when both exist) and one for parent-vs-child. Not stable, not
   * adaptive: sorted input still costs Theta(n log n). Recursion in
   * sift-down is depth O(log n). */
  function siftDown(ctx, root, size) {
    for (;;) {
      var left = 2 * root + 1;
      var right = left + 1;
      if (left >= size) return;
      var child = left;
      if (right < size && cmp(ctx, right, left) > 0) child = right;
      if (cmp(ctx, child, root) > 0) {
        swap(ctx, child, root);
        root = child;
      } else return;
    }
  }
  function heapsort(input, opts) {
    var ctx = makeContext(input, opts && opts.recordSteps);
    var n = ctx.a.length;
    var i;
    for (i = (n >> 1) - 1; i >= 0; i--) siftDown(ctx, i, n);
    for (i = n - 1; i > 0; i--) {
      swap(ctx, 0, i);
      siftDown(ctx, 0, i);
    }
    return finish(ctx, 'heapsort');
  }

  /* ---------------- Timsort-lite (simplified Timsort) ----------------
   * What is kept from real Timsort: natural run detection (ascending
   * non-decreasing runs; strictly descending runs reversed in place
   * — strictness is what preserves stability), extension of short
   * runs to MIN_RUN with insertion sort, stable merging of runs.
   * What is NOT here: galloping, the run-stack merge invariants
   * (runs are merged pairwise bottom-up instead), binary insertion
   * sort, and CPython's adaptive minrun computation. Consequences,
   * measured on the page: sorted input is one run (comparisons =
   * n - 1, zero writes); reverse-sorted is one descending run
   * (comparisons = n - 1, floor(n/2) reversal swaps); random input
   * behaves like mergesort with an insertion-sorted base case.
   * Stable overall: insertion shifts only on ">", merge takes left
   * on ties, descending runs are strict so equals never reverse. */
  function detectRun(ctx, lo, hi) { /* [lo, hi); returns run end (exclusive) */
    if (hi - lo < 2) return hi;
    var end = lo + 1;
    if (cmp(ctx, end, lo) < 0) {
      /* Strictly descending run. */
      end++;
      while (end < hi && cmp(ctx, end, end - 1) < 0) end++;
      var i = lo, j = end - 1;
      while (i < j) { swap(ctx, i, j); i++; j--; }
    } else {
      end++;
      while (end < hi && cmp(ctx, end, end - 1) >= 0) end++;
    }
    return end;
  }
  function timsortLite(input, opts) {
    var ctx = makeContext(input, opts && opts.recordSteps);
    var n = ctx.a.length;
    if (n < 2) return finish(ctx, 'timsort');
    var runs = []; /* [start, end) pairs */
    var lo = 0;
    while (lo < n) {
      var end = detectRun(ctx, lo, n);
      if (end - lo < MIN_RUN) {
        var extended = Math.min(lo + MIN_RUN, n);
        insertionRange(ctx, lo, extended - 1, end);
        end = extended;
      }
      runs.push([lo, end]);
      lo = end;
    }
    var aux = new Array(n);
    while (runs.length > 1) {
      var next = [];
      for (var r = 0; r < runs.length; r += 2) {
        if (r + 1 < runs.length) {
          mergeRanges(ctx, aux, runs[r][0], runs[r][1], runs[r + 1][1]);
          next.push([runs[r][0], runs[r + 1][1]]);
        } else {
          next.push(runs[r]);
        }
      }
      runs = next;
    }
    return finish(ctx, 'timsort');
  }

  var SORTERS = {
    quicksort: quicksort,
    mergesort: mergesort,
    heapsort: heapsort,
    insertion: insertionSort,
    timsort: timsortLite
  };

  function sort(algorithm, input, opts) {
    var fn = SORTERS[algorithm];
    if (!fn) throw new Error('unknown algorithm: ' + algorithm);
    return fn(input, opts);
  }

  /* Replay recorded steps on a copy of the input. Compare steps are
   * observations; swap/write steps mutate. The result must equal the
   * sort's own output — asserted in tests for every algorithm. */
  function replaySteps(input, steps) {
    var a = input.slice();
    steps.forEach(function (s) {
      if (s.type === 'swap') {
        var tmp = a[s.i]; a[s.i] = a[s.j]; a[s.j] = tmp;
      } else if (s.type === 'write') {
        a[s.i] = s.value;
      }
    });
    return a;
  }

  function isSorted(a) {
    for (var i = 1; i < a.length; i++) if (a[i] < a[i - 1]) return false;
    return true;
  }

  /* ---------------- Benchmark ----------------
   * One cell: same generated input every repeat (counters identical
   * by determinism — verified, a mismatch throws rather than being
   * averaged away), timing = median of `repeats` wall-clock runs.
   * `now` is injectable for tests; default performance.now where
   * available, else Date.now. */
  function defaultNow() {
    if (typeof performance !== 'undefined' && performance.now) {
      return performance.now();
    }
    return Date.now();
  }
  function median(values) {
    var s = values.slice().sort(function (x, y) { return x - y; });
    var mid = s.length >> 1;
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }
  function benchmarkCell(algorithm, distribution, n, seed, repeats, nowFn) {
    var now = nowFn || defaultNow;
    repeats = Math.max(1, Math.floor(repeats) || 1);
    var input = generate(distribution, n, seed);
    var times = [];
    var first = null;
    for (var r = 0; r < repeats; r++) {
      var t0 = now();
      var result = sort(algorithm, input);
      var t1 = now();
      times.push(t1 - t0);
      if (!first) first = result;
      else if (result.comparisons !== first.comparisons ||
               result.swaps !== first.swaps ||
               result.writes !== first.writes) {
        throw new Error('non-deterministic counters for ' + algorithm);
      }
      if (!isSorted(result.sorted)) {
        throw new Error(algorithm + ' failed to sort ' + distribution + ' n=' + n);
      }
    }
    return {
      algorithm: algorithm,
      distribution: distribution,
      n: n,
      seed: seed,
      repeats: repeats,
      comparisons: first.comparisons,
      swaps: first.swaps,
      writes: first.writes,
      medianMs: median(times),
      timesMs: times
    };
  }
  function runBenchmark(config) {
    var rows = [];
    config.sizes.forEach(function (n) {
      config.distributions.forEach(function (dist) {
        config.algorithms.forEach(function (algo) {
          rows.push(benchmarkCell(algo, dist, n, config.seed,
            config.repeats, config.nowFn));
        });
      });
    });
    return rows;
  }

  /* ---------------- Complexity verification ----------------
   * Empirical growth: comparisons at n vs 2n (same seed; the two
   * inputs are independent draws of the same distribution, not one
   * array extended). Expected ratio by class:
   *   linear    O(n)       -> 2
   *   nlogn     O(n log n) -> 2 * log2(2n) / log2(n)  (~2.2 at n=1000)
   *   quadratic O(n^2)     -> 4
   * A verdict of "matches" requires the measured ratio within
   * RATIO_TOLERANCE (relative) of the expected ratio. Anything else
   * is reported as a deviation with its direction — surprises are
   * shown, not rounded into agreement.
   *
   * Expected classes encode the known exceptions:
   *   - insertion: linear on sorted; quadratic elsewhere, INCLUDING
   *     nearly-sorted as defined here (global displacement creates
   *     Theta(n^2) inversions with a small constant — the measured
   *     constant is the interesting part, see README).
   *   - timsort-lite: linear on sorted AND reverse (single run);
   *     n log n elsewhere (nearly-sorted breaks into many runs).
   *   - quicksort: n log n on sorted/reverse thanks to
   *     median-of-three; quadratic on many-duplicates (Lomuto
   *     equal-key degradation), though at moderate n the measured
   *     ratio sits between the classes because only the equal-value
   *     residue is quadratic — an honest mixed regime.
   *   - mergesort/heapsort: n log n on every distribution (neither
   *     is adaptive). */
  var RATIO_TOLERANCE = 0.15;

  function expectedClass(algorithm, distribution) {
    if (algorithm === 'insertion') {
      return distribution === 'sorted' ? 'linear' : 'quadratic';
    }
    if (algorithm === 'timsort') {
      return (distribution === 'sorted' || distribution === 'reverse')
        ? 'linear' : 'nlogn';
    }
    if (algorithm === 'quicksort' && distribution === 'duplicates') {
      return 'quadratic';
    }
    return 'nlogn';
  }
  function expectedRatio(cls, n) {
    if (cls === 'linear') return 2;
    if (cls === 'quadratic') return 4;
    return 2 * (Math.log2(2 * n) / Math.log2(n));
  }
  var CLASS_LABEL = {
    linear: 'O(n)',
    nlogn: 'O(n log n)',
    quadratic: 'O(n²)'
  };
  function growthRow(algorithm, distribution, baseN, seed) {
    var small = sort(algorithm, generate(distribution, baseN, seed));
    var large = sort(algorithm, generate(distribution, 2 * baseN, seed));
    var cls = expectedClass(algorithm, distribution);
    var expected = expectedRatio(cls, baseN);
    var ratio = small.comparisons > 0
      ? large.comparisons / small.comparisons : NaN;
    var deviation = (ratio - expected) / expected;
    return {
      algorithm: algorithm,
      distribution: distribution,
      baseN: baseN,
      comparisonsN: small.comparisons,
      comparisons2N: large.comparisons,
      ratio: ratio,
      expectedClass: cls,
      expectedClassLabel: CLASS_LABEL[cls],
      expectedRatio: expected,
      deviation: deviation,
      verdict: Math.abs(deviation) <= RATIO_TOLERANCE
        ? 'matches'
        : (deviation < 0 ? 'below prediction' : 'above prediction')
    };
  }
  function growthAnalysis(baseN, seed) {
    var rows = [];
    ALGORITHMS.forEach(function (algo) {
      DISTRIBUTIONS.forEach(function (dist) {
        rows.push(growthRow(algo.id, dist.id, baseN, seed));
      });
    });
    return rows;
  }

  /* ---------------- Labelled checks ----------------
   * Hand-derived expectations, run live on the page. */
  function runChecks() {
    var results = [];
    function check(id, label, expected, measured) {
      results.push({
        id: id, label: label,
        expected: String(expected), measured: String(measured),
        pass: String(expected) === String(measured)
      });
    }

    /* Every algorithm sorts a fixed mixed array with duplicates and
     * negatives to the native-sort result. */
    var mixed = [5, -3, 8, 5, 0, -3, 42, 7, 7, 1];
    var native = mixed.slice().sort(function (x, y) { return x - y; }).join(',');
    ALGORITHMS.forEach(function (algo) {
      check('sorts-' + algo.id, algo.label + ' sorts [5,-3,8,5,0,-3,42,7,7,1]',
        native, sort(algo.id, mixed).sorted.join(','));
    });

    /* Insertion on sorted n=100: exactly n-1 comparisons, 0 writes. */
    var insSorted = insertionSort(generate('sorted', 100, 42));
    check('insertion-sorted', 'Insertion on sorted n=100: comparisons = n-1, writes = 0',
      '99 / 0', insSorted.comparisons + ' / ' + insSorted.writes);

    /* Insertion on reverse n=100: comparisons = n(n-1)/2 = 4950. */
    var insReverse = insertionSort(generate('reverse', 100, 42));
    check('insertion-reverse', 'Insertion on reverse n=100: comparisons = n(n-1)/2',
      '4950', insReverse.comparisons);

    /* Timsort-lite on sorted n=1000: one run, n-1 comparisons, 0 writes. */
    var timSorted = timsortLite(generate('sorted', 1000, 42));
    check('timsort-sorted', 'Timsort-lite on sorted n=1000: comparisons = n-1, writes = 0',
      '999 / 0', timSorted.comparisons + ' / ' + timSorted.writes);

    /* Timsort-lite on reverse n=1000: one descending run, n-1
     * comparisons, floor(n/2) = 500 reversal swaps. */
    var timReverse = timsortLite(generate('reverse', 1000, 42));
    check('timsort-reverse', 'Timsort-lite on reverse n=1000: comparisons = n-1, swaps = n/2',
      '999 / 500', timReverse.comparisons + ' / ' + timReverse.swaps);

    /* Mergesort comparisons respect n * ceil(log2 n) at n=1000
     * (bound 10000) on random input, and exceed n (not adaptive
     * magic, not broken). */
    var mergeRandom = mergesort(generate('random', 1000, 42));
    check('mergesort-bound', 'Mergesort random n=1000: n < comparisons ≤ n·ceil(log2 n) = 10000',
      'within bound',
      (mergeRandom.comparisons > 1000 && mergeRandom.comparisons <= 10000)
        ? 'within bound' : 'OUTSIDE: ' + mergeRandom.comparisons);

    /* Median-of-three saves quicksort on sorted input: comparisons
     * stay O(n log n) (< 2·n·log2 n ≈ 19931 at n=1000), nowhere near
     * the n²/2 ≈ 500k of a naive first-element pivot. */
    var quickSorted = quicksort(generate('sorted', 1000, 42));
    check('quicksort-sorted', 'Quicksort (median-of-three) on sorted n=1000: comparisons < 2·n·log2 n',
      'n log n regime',
      quickSorted.comparisons < 2 * 1000 * Math.log2(1000)
        ? 'n log n regime' : 'QUADRATIC: ' + quickSorted.comparisons);

    /* ...but Lomuto degrades on many-duplicates: strictly more
     * comparisons than on random at the same n and seed. */
    var quickDup = quicksort(generate('duplicates', 1000, 42));
    var quickRandom = quicksort(generate('random', 1000, 42));
    check('quicksort-duplicates', 'Quicksort many-duplicates n=1000 costs more comparisons than random',
      'duplicates > random',
      quickDup.comparisons > quickRandom.comparisons
        ? 'duplicates > random'
        : 'NOT SO: ' + quickDup.comparisons + ' vs ' + quickRandom.comparisons);

    /* Generator determinism + shared multiset. */
    var g1 = generate('random', 200, 7);
    var g2 = generate('random', 200, 7);
    check('generator-deterministic', 'Generator: seed 7 twice = identical array',
      'identical', g1.join(',') === g2.join(',') ? 'identical' : 'DIFFERS');
    var multiset = g1.slice().sort(function (x, y) { return x - y; }).join(',');
    check('generator-multiset', 'Sorted/reverse/nearly share the random multiset (seed 7, n=200)',
      'same multiset',
      ['sorted', 'reverse', 'nearly'].every(function (d) {
        return generate(d, 200, 7).slice()
          .sort(function (x, y) { return x - y; }).join(',') === multiset;
      }) ? 'same multiset' : 'DIFFERS');

    /* Many-duplicates cardinality: at most 10 distinct values. */
    var distinct = new Set(generate('duplicates', 1000, 42)).size;
    check('duplicates-cardinality', 'Many-duplicates n=1000: distinct values ≤ 10',
      '≤ 10', distinct <= 10 ? '≤ 10' : String(distinct));

    /* Step recording replays to the sorted array (quicksort sample). */
    var sample = generate('random', 60, 42);
    var recorded = quicksort(sample, { recordSteps: true });
    check('step-replay', 'Recorded quicksort steps replay to the sorted array (n=60)',
      'replays exactly',
      replaySteps(sample, recorded.steps).join(',') === recorded.sorted.join(',')
        ? 'replays exactly' : 'MISMATCH');

    return {
      results: results,
      passed: results.filter(function (r) { return r.pass; }).length,
      total: results.length
    };
  }

  return {
    MIN_RUN: MIN_RUN,
    ALGORITHMS: ALGORITHMS,
    DISTRIBUTIONS: DISTRIBUTIONS,
    DUPLICATE_DISTINCT: DUPLICATE_DISTINCT,
    NEARLY_SWAP_FRACTION: NEARLY_SWAP_FRACTION,
    RATIO_TOLERANCE: RATIO_TOLERANCE,
    mulberry32: mulberry32,
    generate: generate,
    sort: sort,
    quicksort: quicksort,
    mergesort: mergesort,
    heapsort: heapsort,
    insertionSort: insertionSort,
    timsortLite: timsortLite,
    replaySteps: replaySteps,
    isSorted: isSorted,
    median: median,
    benchmarkCell: benchmarkCell,
    runBenchmark: runBenchmark,
    expectedClass: expectedClass,
    expectedRatio: expectedRatio,
    growthRow: growthRow,
    growthAnalysis: growthAnalysis,
    runChecks: runChecks
  };
});
