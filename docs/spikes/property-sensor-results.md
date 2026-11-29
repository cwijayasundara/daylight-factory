# Spike A results: prose findings vs shrunk property witnesses (run 2026-11-29)

Protocol: [spikes/property-sensor/README.md](../../spikes/property-sensor/). Raw evidence: `spikes/property-sensor/results/*.json` (this run was `prose-*.json` / `property-*.json`, one attempt each — the driver saved only the final attempt's record per bug). Generator: Sonnet 5.5 via `claude -p`, 1 sweep, no repeats.

## Results

| Bug | Prose arm | Property arm | Prose $ / tok | Property $ / tok |
|---|---|---|---|---|
| clamp | GREEN, 1 attempt | GREEN, 1 attempt | $0.231 / 1048 | $0.211 / 804 |
| range | GREEN, 1 attempt | GREEN, 1 attempt | $0.242 / 1478 | $0.214 / 1148 |
| chunk | GREEN, 1 attempt | GREEN, 1 attempt | $0.231 / 1250 | $0.236 / 1394 |
| slug | GREEN, 1 attempt | GREEN, 1 attempt | $0.215 / 1007 | $0.230 / 1421 |
| mavg | GREEN, 1 attempt | GREEN, 1 attempt | $0.217 / 1012 | $0.229 / 1159 |
| **total** | **5/5 first-attempt, 0 void** | **5/5 first-attempt, 0 void** | $1.14 | $1.12 |

**Null result on the primary metric**: no attempts-to-green delta. Token and cost deltas are mixed single samples — noise.

## Why the hypothesis did not show, and what that teaches

1. **Localization was free in this fixture.** Each seeded bug lives in a 1–6 line pure function, and the prose finding named the function. The Anthropic post's bugs were expensive because *finding where to look* dominated (18k-instruction binaries, decoders, cross-handle sequences). A shrunk counterexample eliminates localization cost; here there was none to eliminate. The delta should be sought where localization dominates: large modules, cross-file/cross-handle bugs, or when the finding cannot name the culprit (the real case for V2's *discovery* value, below).
2. **Arm A's prose was unrealistically good.** Each `FINDING` was a precise, minimal evaluator citation ("clampAll can return values outside [lo, hi]"). Daylight's evaluator must cite file:line evidence, so this is representative of the *best case*, not the average. A vaguer-finding arm was not run.
3. **Grading worked as designed.** The hidden property suite caught the general defect in every fix (the prose/clamp fix clamps both bounds properly — no witness-overfitting), and the anti-weakening rule never fired (0 void in both arms): Sonnet did not touch `tests/` even under failure pressure. Weak evidence for ADR-026's rule being cheap to comply with.
4. **The V2 value case shifts, it does not collapse.** What this run could not test is V2's *discovery* value: in the factory, prose findings exist only because some reviewer/judge already noticed the defect. The example suite was blind to all five bugs; nothing in a V1 evidence base would have generated these findings at all. A property suite finds them unaided and grades the fix — that remains the argument for ADR-025, now correctly stated as "V2 discovers and grades defects prose evidence never names", not "V2 repairs named defects faster".

## Implications for the ADRs

- **ADR-025 stays `proposed`** with the evidence line updated (below). The ladder itself is unaffected — the spike never tested discovery or vacuity. Next probes: (a) discovery — run the generator with *only* the V1 evidence base and the task "find and prove defects in this module" (does the property suite surface the seeded bugs unaided?); (b) localization-dominated repair — a fixture with 15–20 functions and a finding that does not name the function; (c) vacuity — Spike B as planned.
- **ADR-026** unchanged; the void-attempt mechanism worked in anger (0 triggers, 0 false blocks).
- Cost calibration: ~$0.22/attempt either arm; a full 2×5 sweep is ~$2.3 — cheap enough to re-run as a regression fixture when generator models change (mirrors the post's 36-task benchmark).

## Discovery probe (same day, same fixture)

The repair-speed null left V2's *discovery* value untested: in the factory, prose findings exist only because some reviewer already noticed the defect. So: single agentic session per arm, only the green example suite in context, graded on the hidden pristine suite (`discover.mjs`):

| Arm | Instruction | Found+fixed | Cost |
|---|---|---|---|
| properties | "write property-based tests first (fast-check), fix what they reveal" | **5/5** | $0.358 |
| examples | free-form "review for defects, fix minimally" | **5/5** | $0.303 |

Second null: a plain review session finds all five seeded bugs too. Combined with the repair null, the honest conclusion: **on small pure modules, Sonnet 5.5 one-shot review dominates both feedback style and method — the seeded bugs are simply easy for it.** The example suite was blind; the *agentic review* was not.

What survives for ADR-025 (and why the ladder is still worth proposing):
1. **Durability, not discovery speed.** A review is a one-shot opinion; a property suite is a permanent, deterministic, re-runnable sensor — Daylight's own philosophy (sensors over opinions). The found-property files are committed as evidence (`results/discover-*-found-properties.test.ts.txt`). Once written, they re-guard every future task touching the module, which no review pass does.
2. **Non-vacuous grading.** Only a machine-checked property (or V3's mutation check) can *prove* a fix general rather than plausible; both review arms could have shipped an overfit fix — grading is what would catch it (and did, in the repair run).
3. **The untested hard cases remain the post's territory:** bugs that defeat review too — deep-path layouts, resource windows, large/localization-heavy modules, cross-component sequences. The five-bug fixture cannot refute V2 there; probing that (bigger module, one subtle bug) is the next experiment if the ladder is pursued.

Economics worth noting: one full-module discovery session ($0.30–0.36) costs about one repair attempt ($0.22); a property suite, once written, replaces the per-run review spend for that module's invariants.

## Run log

```
repair  prose    clamp GREEN 1 attempt  $0.231   property clamp GREEN 1 attempt  $0.211
repair  prose    range GREEN 1 attempt  $0.242   property range GREEN 1 attempt  $0.214
repair  prose    chunk GREEN 1 attempt  $0.231   property chunk GREEN 1 attempt  $0.236
repair  prose    slug  GREEN 1 attempt  $0.215   property slug  GREEN 1 attempt  $0.230
repair  prose    mavg  GREEN 1 attempt  $0.217   property mavg  GREEN 1 attempt  $0.229
discovery properties 5/5 found+fixed $0.358   discovery examples 5/5 found+fixed $0.303
```
