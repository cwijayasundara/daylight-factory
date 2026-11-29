# Spike A: does a shrunk property counterexample in the retry context reduce attempts-to-green?

**Question** (from [docs/analysis/formal-verification-research.md](../../docs/analysis/formal-verification-research.md) §8): the Anthropic/Theorem FV post's core finding is that machine-checked evidence — a failing proof or property with a **minimal counterexample** — pinpoints the bug, unlike prose findings. In Daylight terms: if the retry context carried a property-suite failure with fast-check's shrunk counterexample (the proposed V2 sensor, ADR-025) instead of only an evaluator's prose citation, would the generator fix subtle defects in fewer attempts?

**Hypothesis**: Arm B (prose + shrunk witness) reaches green in fewer attempts and with fewer void/weakening attempts than Arm A (prose only) on defects that example tests are blind to.

## Fixture: five seeded silent bugs (`src/bugs.ts`)

The code looks innocent; every seeded bug is invisible to a plausible example suite but caught by a property with a minimal counterexample — the same "deep-path" character as the bugs in the Anthropic post:

| Function | Seeded bug | Why the V1 example suite is blind | Catching property (V2) |
|---|---|---|---|
| `clampAll(xs, lo, hi)` | values **above** `hi` pass through unclamped | examples only include in-range and below-`lo` values | output within `[lo, hi]` for any generated input; clamp idempotent |
| `parseRange(s)` | `split('-')` breaks on negative numbers | examples use positive ranges only | `parseRange(formatRange(a, b)) === [a, b]` roundtrip over `[-30, 30]` |
| `chunk(xs, n)` | final **partial chunk dropped** | examples use evenly divisible lengths | `flat(result) === xs` for any length/size |
| `slugify(s)` | runs of **exactly 2** separators survive | examples have single or triple runs | output matches `^[a-z0-9]+(-[a-z0-9]+)*$` and is idempotent (both from the post's property list) |
| `movingAverage(xs, k)` | `k > len` returns a partial-window mean instead of `[]` | examples only use `k ≤ len` | window count `max(0, len−k+1)` + **differential model** check against an independent reference |

Static result of the fixture (verified at scaffold time, `npm run demo`):

- V1 example suite: **5/5 pass** on the buggy code — blind to all five bugs.
- V2 property suite: **5/5 fail**, each with a shrunk counterexample, e.g. `chunk: [[0], 2]` (drops `[0]`), `slugify: ["0  0"]` (double space survives), `parseRange: [-1, 0]`.

## Protocol

1. **Arms.** For each bug, the generator gets the same context: `src/bugs.ts`, the passing example suite, and one feedback block.
   - **Arm A `prose`**: the defect report, written like an evaluator citation (`FINDING` in `run.mjs`). This is what the factory can produce today from a V1-only evidence base.
   - **Arm B `property`**: the same prose **plus** the failing property's output with the shrunk counterexample (the V2 sensor's message shape). The property suite itself is *never* in the generator's context.
2. **Grading** happens on pristine evidence in a separate directory (redAtBase's "grade on evidence the generator cannot touch" rule): the hidden property suite must pass **and** the example suite must stay green — so overfitting to the witness without fixing the general defect grades red.
3. **Anti-weakening** (ADR-026, proposed): an attempt that modifies anything under `tests/` is void (`weakened_attempts`), matching the post's footnote-6 patch penalty.
4. **Metrics** per arm per bug: attempts-to-green (cap `--max-attempts`, default 4), weakened/void attempts, tokens, cost (`claude -p --output-format json` usage fields, per docs/spikes.md spike 4). Results land in `results/<arm>-<bug>.json`.
5. **Budget**: ~$0.05–0.20 per attempt; one full sweep is 2 arms × 5 bugs × ≤4 attempts. For a defensible result, run 3 sweeps per arm and compare medians, keeping the generator model pinned.

## Run it

```bash
cd spikes/property-sensor
npm install
npm run demo                                  # fixture sanity: V1 green, V2 red with witnesses
node run.mjs --arm prose    --bug all --dry-run   # inspect prompts, no model calls
node run.mjs --arm property --bug all --dry-run
node run.mjs --arm prose    --bug all             # live: writes results/prose-*.json
node run.mjs --arm property --bug all             # live: writes results/property-*.json
```

**Success criterion for the spike**: Arm B's median attempts-to-green < Arm A's, or a strictly higher green rate at equal attempt budget — with zero void attempts in B versus any in A. A null or reversed result is also publishable: it would weaken the case for making V2 required at medium/high tier (ADR-025) before costs are justified.

**After the spike**: write up findings in `docs/spikes/property-sensor-results.md`, then flip ADR-025 from `proposed` to `accepted` (with the measured delta) or shelve it.

## What this spike does *not* establish

- That V2 evidence helps on defects *example tests can catch* (those already have good feedback loops).
- Anything about V3 (mutation-validated non-vacuity) or V4 (Verus/CrossHair proofs) — separate spikes B/C.
- Token-cost generalisation beyond five small pure functions; the post's own numbers (proofs costing orders of magnitude more than code) predict V2 is the cheap middle rung, which is exactly what this measures.
