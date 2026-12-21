# Sorting Algorithm Benchmark

**AI + DSA Projects · Project 6** — Quicksort (median-of-three pivot),
mergesort, heapsort, insertion sort, and timsort-lite (a labelled
simplification of Timsort) implemented **from scratch** in vanilla
JavaScript, each instrumented with **exact comparison / swap / write
counters**. Bar visualizer, in-browser benchmark across five input
distributions, and an empirical complexity-verification panel that checks
doubling ratios against theory — exceptions included. No libraries, no
CDN, no network calls, no API keys.

**Live demo:** _to be added at deploy_

Built by **Adventurer** — AI & Software Engineer | LLMs, DSA & Machine
Learning | Open to Remote Roles & Relocation Abroad.
[GitHub](https://github.com/Adventureronline) ·
[LinkedIn](https://www.linkedin.com/in/adventurer-b86841457/)

## What it proves

- **Counters exact, timing honest.** Every comparison, swap and write is
  counted through shared helpers, so the numbers below reproduce on any
  machine (same seed → same counters, browser or Node; the tests pin
  them). Wall-clock milliseconds are machine-dependent and JIT/GC-noisy,
  so the benchmark reports the median of repeated runs and labels timing
  indicative — no claim rests on it.
- **Adaptivity is measured, not asserted.** At n=1000, seed 42: insertion
  sort and timsort-lite need exactly **999 comparisons** on sorted input
  (n−1, zero writes); timsort-lite also needs **999** on reverse-sorted
  (one descending run, 500 reversal swaps). Mergesort, which does not
  adapt, still needs **4,932** on sorted input; heapsort **17,583** — its
  worst distribution here is the already-sorted one.
- **The failures are in the table too.** Quicksort degrades to **56,018
  comparisons** on many-duplicates (5.4× its random cost) because Lomuto
  partition sends equal keys to one side; it also costs **17,421** on
  nearly-sorted, *more* than on random (**10,436**). Timsort-lite loses
  to mergesort on random input (**13,076 vs 8,724**) — plain insertion
  extension of short runs is comparison-hungry, which is what full
  Timsort's binary insertion and galloping fix. Insertion sort stays
  quadratic on nearly-sorted input as defined here (global displacement):
  **18,688** comparisons, ratio 3.63 when doubling.
- **Theory checked empirically.** Doubling n from 1000 to 2000 (seed 42),
  all **25 algorithm × distribution ratios match** their theoretical
  class within ±15% (max deviation 9.3%). At base 250, two rows honestly
  deviate — both nearly-sorted — and the panel flags them rather than
  rounding them into agreement.

## Features

- **Visualizer (n=10..120 bars, canvas):** algorithm + distribution
  pickers, seed input, size and speed sliders, play / pause / resume /
  step / instant / reset / new-seed. The sort is computed instantly with
  step recording; the animation replays recorded compare/swap/write
  steps with live counters that land exactly on the totals.
- **Five distributions, seeded** (mulberry32 from scratch): random
  permutation, sorted, reverse-sorted, nearly-sorted (~5% of positions
  displaced by random swaps), many-duplicates (10 distinct values). The
  first four share the multiset 1..n, so order is the only variable.
- **Benchmark panel:** all five algorithms × all five distributions at
  selectable sizes (n=100 / 500 / 1000 / 5000), exact counters plus
  median-of-repeats wall-clock ms (labelled indicative), and a log-scale
  grouped bar chart of comparisons at the largest selected size.
  Insertion sort is not capped at n=5000 — its ~6.2M random-input
  comparisons are the point.
- **Complexity verification panel:** empirical doubling ratios
  (comparisons at 2n ÷ at n) vs theoretical prediction per class —
  O(n) → 2.00, O(n log n) → 2·log₂(2n)/log₂n (≈2.20 at n=1000),
  O(n²) → 4.00 — with ±15% match tolerance and deviations flagged in
  either direction. Base n selectable (250 / 500 / 1000).
- **16 labelled checks** with hand-derived expectations, run live on the
  page.
- Dynamic text rendered with `textContent`/`createElement` only; core
  logic is a dependency-free UMD module (`core.js`) shared between the
  page and the Node test suite.

## How it works

- **Counter definitions** (in `core.js`, exact): a *comparison* is every
  element-vs-element comparison, including median-of-three selection,
  heap child selection and run detection. A *swap* exchanges two distinct
  positions (self-swaps skipped). A *write* is an assignment into the main
  array — a swap is 2 writes, an insertion shift/placement 1, a merge
  copy-back 1 per element. Auxiliary-buffer copies are not counted, so
  merge-based write counts are a lower bound on memory traffic.
- **Quicksort:** first/middle/last ordered by a 3-comparison network,
  median swapped to the end as pivot, Lomuto partition on strict
  `< pivot`. Recursing into the smaller side and looping on the larger
  bounds stack depth to O(log n) even when partitions degenerate — depth
  bounded, time not: many-duplicates still costs Θ(n²) comparisons, and
  adversarial orderings (median-of-three killers) exist. Worst case
  O(n²), stated plainly. Not stable.
- **Mergesort:** top-down, stable (left wins ties), auxiliary array,
  comparisons ≤ n·ceil(log₂ n). Never adapts: sorted input costs
  ~(n/2)·log₂ n comparisons as the left half exhausts first per merge.
- **Heapsort:** in-place binary max-heap, Floyd build, swap-max-to-end.
  O(1) extra space, not stable, not adaptive, highest comparison
  constant of the n log n group here.
- **Insertion sort:** stable, O(1) extra space, comparison count tracks
  the inversion count: n−1 sorted, n(n−1)/2 reverse.
- **Timsort-lite:** natural run detection (non-decreasing runs; strictly
  descending runs reversed — strictness preserves stability), runs
  shorter than 32 extended by insertion sort, adjacent runs merged
  pairwise (stable merge). **Not** CPython's Timsort: no galloping, no
  run-stack merge invariants, no binary insertion, no adaptive minrun.
  The simplification's cost is visible in the random-input numbers.
- **Step recording:** optional per-sort recording of compare/swap/write
  steps. Tests assert replaying the steps reproduces the sorted array
  and that recorded steps account for the counters exactly
  (writes = write-steps + 2·swap-steps).

| Algorithm | Best | Average | Worst | Stable? | Extra space |
|---|---|---|---|---|---|
| Quicksort (median-of-three, Lomuto) | O(n log n) | O(n log n) | O(n²) — adversarial, many duplicates | No | O(log n) stack |
| Mergesort | O(n log n) | O(n log n) | O(n log n) | Yes | O(n) |
| Heapsort | O(n log n) | O(n log n) | O(n log n) | No | O(1) |
| Insertion sort | O(n) sorted | O(n²) | O(n²) reverse | Yes | O(1) |
| Timsort-lite (simplified) | O(n) sorted/reverse | O(n log n) | O(n log n) | Yes | O(n) |

## Measured metrics

Measured by running `core.js` in Node (the identical code path the
page's panels use). **Exact configuration:** n=1000, seed 42, mulberry32
generators as defined above. Counters are exact and pinned by tests;
timings are deliberately not quoted here because they are
machine-dependent (the page measures median ms live on your machine).

Comparisons by algorithm × distribution:

| Algorithm | Random | Sorted | Reverse | Nearly-sorted | Many duplicates |
|---|---|---|---|---|---|
| Quicksort | 10,436 | 9,451 | 15,558 | 17,421 | 56,018 |
| Mergesort | **8,724** | 4,932 | 5,044 | 6,953 | **8,454** |
| Heapsort | 16,859 | 17,583 | 15,965 | 17,551 | 15,863 |
| Insertion | 258,825 | **999** | 499,500 | 18,688 | 220,345 |
| Timsort-lite | 13,076 | **999** | **999** | **5,924** | 12,697 |

Full counters for the headline pair (comparisons / swaps / writes):

| Algorithm | Random | Sorted |
|---|---|---|
| Quicksort | 10,436 / 5,099 / 10,198 | 9,451 / 976 / 1,952 |
| Mergesort | 8,724 / 0 / 9,976 | 4,932 / 0 / 9,976 |
| Heapsort | 16,859 / 9,063 / 18,126 | 17,583 / 9,708 / 19,416 |
| Insertion | 258,825 / 0 / 258,822 | 999 / 0 / 0 |
| Timsort-lite | 13,076 / 17 / 13,068 | 999 / 0 / 0 |

Reading it honestly: mergesort has the lowest comparison count wherever
input has no exploitable order (random, duplicates) and never blows up;
timsort-lite wins wherever order exists (sorted, reverse, nearly) and
pays for its simplified run extension where it doesn't (random);
quicksort is competitive on random/sorted but is the only n log n sort
here with a quadratic failure mode in the table (duplicates, ratio 3.81
when doubling from 1000, heading for 4); heapsort is uniformly ~1.9×
mergesort's comparisons in exchange for O(1) extra space; insertion
sort spans three orders of magnitude depending on input order, which is
exactly why it survives as a base case inside timsort-lite.

**Growth verification** (comparisons ratio, n → 2n, seed 42): at base
1000 all **25/25** rows match theory within ±15% (largest deviation:
insertion/nearly-sorted, ratio 3.627 vs 4.000 predicted, −9.3%). The
exceptions behave as theory says: insertion/sorted 2.001 (O(n)),
timsort-lite/sorted and /reverse 2.001 (O(n)), quicksort/sorted 2.211
(median-of-three keeps it O(n log n)), quicksort/duplicates 3.805
(quadratic degradation), mergesort/random 2.221 (O(n log n) predicts
2.201 at this base). At base 250, **2 rows deviate** and are flagged:
quicksort/nearly-sorted ratio 3.557 vs 2.251 predicted (+58.0%) and
insertion/nearly-sorted 3.127 vs 4.000 (−21.8%) — finite-n noise in the
small-constant quadratic and in quicksort's structured-input constant,
shown rather than hidden. At base 500 one row deviates
(quicksort/nearly-sorted, 1.728 vs 2.223, −22.3%).

**Tests:** 31 tests, all passing (`node --test tests/core.test.js`).
Coverage: correctness vs native sort for every algorithm × distribution
× sizes 0..257 plus empty/single/all-equal/negatives, input
non-mutation, exact counter identities (insertion sorted n−1 / reverse
n(n−1)/2, timsort-lite sorted/reverse n−1, mergesort bound and exact
write count at n=1024), headline counters pinned, generator determinism
/ shared multiset / nearly-sorted displacement cap / duplicates
cardinality, step-replay exactness and counter accounting, benchmark
median with an injected clock, growth classes/ratios incl. all-25-match
at base 1000 and the pinned base-250 deviation, and the 16 labelled
checks.

## Honest limits

- **Timing is indicative, counters are exact.** JIT warmup, GC pauses
  and timer resolution move wall-clock numbers, especially at small n.
  Median-of-repeats reduces but does not eliminate this; every claim
  above rests on counters.
- **Timsort-lite is a simplification,** labelled as such everywhere: no
  galloping, no run-stack invariants, plain insertion extension, fixed
  min-run 32. Its random-input loss to mergesort is a property of the
  simplification, not of Timsort.
- **Quicksort's worst case remains O(n²).** Median-of-three defeats
  sorted/reverse inputs, not adversarial ones, and Lomuto partition
  degrades on many equal keys (measured). A three-way partition would
  fix the duplicates case; its absence is deliberate and measured.
- **Nearly-sorted is one specific definition** (~5% of positions
  displaced globally by random swaps). Locally-displaced input would
  flatter insertion sort and timsort-lite differently; the definition is
  stated wherever the numbers appear.
- **Writes undercount merge traffic** (auxiliary copies excluded), and
  **small-n ratios are noisy** (base-250 deviations above). Recursion
  depth is bounded by construction; quadratic time, not stack overflow,
  is the failure mode.
- **Numeric keys, stated seeds.** Headline numbers are seed 42 at stated
  sizes; panels expose seed/size controls because single-configuration
  numbers do not generalise alone.

## Running locally

Serve the folder with any static file server, for example:

```bash
cd sorting-benchmark
python3 -m http.server 8000
# open http://localhost:8000/
```

Opening `index.html` directly from disk also works, since the page makes
no network calls.

## Tests

```bash
node --test tests/core.test.js
```

## Files

- `index.html` — page structure and copy
- `styles.css` — dark smoke theme matching the collection
- `core.js` — UMD core: seeded RNG, five instrumented sorts, generators,
  benchmark, growth verification, labelled checks
- `data.js` — shared config: visualizer/benchmark/growth defaults,
  headline configuration
- `app.js` — page wiring: step-replay visualizer, benchmark table +
  chart, growth table, checks
- `tests/core.test.js` — Node test suite (31 tests)
