# Neural Network Playground From Scratch

**AI + DSA Projects · Project 4** — a multilayer perceptron (MLP) for 2D binary
classification, built entirely from scratch in vanilla JavaScript: seeded RNG,
weight initialisation, forward pass, **hand-derived backpropagation**, and
mini-batch SGD with momentum. No libraries, no CDN, no network calls. Press
play and watch the decision boundary bend around moons, circles, XOR, or a
spiral while loss/accuracy curves move.

**Live demo:** _to be added at deploy_

## What it proves

- **Backprop by hand, verified numerically.** Every analytic gradient is
  checked against central finite differences (`(L(w+ε) − L(w−ε)) / 2ε`,
  ε = 1e-5). Max relative error across all parameters is **1.28 × 10⁻⁹**
  (tanh + binary cross-entropy) — the implementation provably computes the
  gradient of the stated loss, not something plausible-looking.
- **The full training loop from primitives:** Xavier/He weight init, forward
  pass, chain-rule deltas, mini-batch SGD with classical momentum, stratified
  train/test splitting — with one seeded PRNG (mulberry32) driving data
  generation, splitting, initialisation and shuffling, so every run and every
  metric below is exactly reproducible from seed + config.
- **Capacity and failure, shown honestly.** The same fixed configuration that
  solves XOR (100% test accuracy) only reaches 85% on the spiral, and a
  1-unit hidden layer demonstrably cannot solve XOR (asserted in the tests).
  Failures are displayed, not tuned away per dataset.

## Features

- **Configurable MLP:** 1–2 hidden layers (1–16 units each; second layer
  optional), tanh / ReLU / sigmoid hidden activations, sigmoid output read as
  P(class 1), binary cross-entropy (default) or MSE loss.
- **Seeded synthetic datasets:** moons, circles, XOR, spiral (400 points each,
  Gaussian noise σ adjustable), stratified 75/25 train/test split; test points
  are never trained on.
- **Live training:** play / pause / step (+10 epochs) / reset, epoch counter,
  train/test loss + accuracy stats, training in small chunks per animation
  frame so the page stays responsive.
- **Decision-boundary canvas:** 60 × 60 grid of P(class 1) predictions as a
  heatmap with train points filled and held-out test points hollow.
- **Loss & accuracy curves** on a second canvas, updated per epoch.
- **Measured evaluation panel:** trains a fresh seeded network on *each*
  dataset with one stated config for a fixed 300 epochs and reports measured
  final train/test accuracy + loss, plus a live gradient check.
- Dynamic text rendered with `textContent` only; core logic is a
  dependency-free UMD module (`core.js`) shared between the page and the Node
  test suite.

## Architecture / math summary

```
2 inputs → hidden layer(s) f(W·a + b) → 1 sigmoid output p = P(y = 1)
```

- **Loss (BCE, default):** `L = −mean[y·ln p + (1−y)·ln(1−p)]`, whose output
  delta collapses to the clean `δ = (p − y) / N`.
- **Loss (MSE, selectable):** `L = mean[(p − y)²]`, output delta
  `δ = 2(p − y)·p(1−p) / N` — note the extra `p(1−p)` that makes MSE learn
  slowly when the sigmoid saturates.
- **Hidden deltas (chain rule by hand):**
  `δ_l = (W_{l+1}ᵀ δ_{l+1}) ⊙ f′(z_l)`, `∂L/∂W_l = δ_l a_{l−1}ᵀ`,
  `∂L/∂b_l = δ_l`.
- **Optimiser:** mini-batch SGD (batch 32) with classical momentum 0.9:
  `v ← 0.9v − lr·∇L`, `w ← w + v`.
- **Init:** Xavier/Glorot-uniform for tanh/sigmoid, He-uniform for ReLU,
  zero biases, all from the seeded mulberry32 stream. The default [8, 8]
  network has 105 parameters.
- **Cost:** O(P) forward+backward per point (P parameters), O(N·P) per epoch,
  O(3600·P) per boundary redraw, O(P) memory beyond the data.

## Measured metrics

Measured by running `core.js` in Node (`evaluateDataset`, the identical code
path the page's evaluation panel uses). **Exact config for every row:**
hidden layers **[8, 8]**, tanh, binary cross-entropy, learning rate 0.1,
momentum 0.9, batch size 32, **seed 42**, **300 epochs**, 400 synthetic points
split 75/25 stratified (XOR's class counts are statistical, so its split is
299/101; the others are exactly 300/100). Per-dataset noise σ: moons 0.15,
circles 0.12, XOR 0.15, spiral 0.08.

| Dataset | Initial test acc. | Train acc. | Train loss | **Test acc.** | Test loss |
|---|---|---|---|---|---|
| Moons   | 31.0% | 96.33%  | 0.0900 | **96.00%**  | 0.1871 |
| Circles | 55.0% | 100.00% | 0.0005 | **99.00%**  | 0.0469 |
| XOR     | 50.5% | 100.00% | 0.0004 | **100.00%** | 0.0079 |
| Spiral  | 46.0% | 92.67%  | 0.2069 | **85.00%**  | 0.3586 |

Reading the table honestly: moons test loss (0.1871) is *worse* than its train
loss despite 96% accuracy — with σ = 0.15 the classes overlap, and the network
grows confidently wrong on some noisy test points (visible overfitting; there
is no regularisation or early stopping to prevent it). The spiral is the hard
case at this budget: 85% test vs 92.67% train. More epochs or wider layers
solve it; the point of the fixed budget is that one config is *not* tuned per
dataset.

**Gradient check** (central finite differences, ε = 1e-5, relative error
`|analytic − numeric| / (|analytic| + |numeric| + 1e-8)`, tolerance < 1e-5):

| Network | Loss | Max relative error |
|---|---|---|
| tanh [4, 3], 31 params | BCE | 1.28 × 10⁻⁹ |
| tanh [4, 3], 31 params | MSE | 9.05 × 10⁻¹⁰ |
| sigmoid [5], 21 params | BCE | 1.65 × 10⁻⁸ |
| ReLU [4, 3], 31 params* | BCE | 5.44 × 10⁻¹⁰ |

\* ReLU biases nudged to 0.1 for the check: with zero biases a fully-dead ReLU
layer sits exactly on the non-differentiable kink at z = 0, where finite
differences legitimately disagree with any subgradient. The check verifies the
differentiable case, which is the meaningful one.

**Tests:** 28 tests, all passing (`node --test tests/core.test.js`, ~3 s —
most of it the full four-dataset evaluation test). Coverage: seeded RNG
determinism/range, Gaussian moments, dataset shapes/class balance/
reproducibility, stratified split disjointness, activation values and
derivatives vs finite differences, weight shapes/init reproducibility,
forward-pass probability range, loss definitions, gradient checks for
tanh/ReLU/sigmoid × BCE/MSE, loss decrease on XOR/moons/circles, moons test
accuracy ≥ 90% at the default config, the spiral-is-hardest ordering, whole-run
determinism, and the 1-unit-cannot-solve-XOR capacity limit.

## Honest limits

- **Toy 2D synthetic data.** Four generated point clouds with known structure.
  Nothing here speaks to real data, high dimensions, or generalisation beyond
  a held-out split of the same generator.
- **Plain SGD, no framework.** Mini-batch SGD with momentum only — no Adam, no
  learning-rate schedule, no regularisation, no GPU, no autodiff. Gradients are
  hand-derived for exactly this architecture family (dense MLP, single sigmoid
  output).
- **Seed- and config-dependent.** A different seed, fewer units, a worse
  learning rate or more noise can flip the spiral (and occasionally
  sigmoid-unit XOR) from solved to stuck. Reported metrics hold for the stated
  seed and config only.
- **Grid-sampled boundary.** The heatmap is 60 × 60 point predictions; boundary
  detail between grid cells is not shown, and curves are per-epoch snapshots.
- **Overfitting is shown, not prevented** (see the moons test loss above).

## Run it

Open `index.html` in a browser (no build step, no server needed), or serve the
folder with any static file server.

Run the tests (Node ≥ 18):

```bash
node --test tests/core.test.js
```

## Files

| File | Purpose |
|---|---|
| `index.html` | Page structure and copy |
| `styles.css` | Dark smoke theme, brand header, panels, controls |
| `app.js` | Page wiring: controls, training loop, canvas rendering, evaluation panel |
| `core.js` | UMD core: mulberry32 RNG, dataset generators, MLP (forward/backprop/SGD), gradient check, evaluation |
| `data.js` | UMD configs: dataset definitions, default network config, evaluation budget |
| `tests/core.test.js` | Node test suite (28 tests) |
