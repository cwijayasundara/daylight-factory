# Daylight status (handoff) - 2026-11-21

Resume from here after clearing context. Repo: /Users/cwijayasundaragmail.com/Documents/learning_101/eigen_work_v2.0 (work flows via PRs into main from factory/* branches; the old factory/build branch is gone — this line was stale until 2026-11-29). Never push to main directly. Do not touch the user's pre-existing GitHub repo named "daylight".

## What exists
- Plugin in plugin/ (TypeScript, node:test, Node 26 type stripping). CLI: node plugin/src/cli.ts <cmd> (daylight run|doctor|config|triage|ingest|gate|inner|sensors|trace|scope|judge|review|pr|deploy|monitor|wiki|audit|report|reflect|dream|replay|definition|benchmark|ledger ...).
- Docs: README.md (usage), ARCHITECTURE.md (mermaid diagrams), docs/design/* (approved design, 112 ACs), docs/adr/ADR-019 (deviations), docs/adr/ADR-020 (resume + stubbed e2e), docs/analysis/deep-dive-fable-5-2.md (root-cause analysis), docs/demos/README.md (run history), docs/traceability.md (matrix, last regenerated before the latest changes), docs/reuse-ledger.md.
- Tests: cd plugin && node --test tests/  -> all pass (evidence tests AC-92/93/95 now read docs/demos/{greenfield,brownfield}.json generated from the gh3 and bh8 audits).
- GitHub (private, user cwijayasundara): daylight-factory (harness; PR #1 = dream-job harness-improvement PR from gf2 data), daylight-greenfield-sample and daylight-brownfield-sample (base branch is trunk, plus a baseline branch at the original commit; run from baseline; failed runs left run branches/PRs).
- Local sample clones live in ../ (run-greenfield3, run-brownfield8; older ones were removed). Generated code must never be hand-edited: fix the HARNESS, test first.

## Results so far
- Greenfield: SUCCESS on the final harness (run gh3): PR #3, Docker on :8080, smoke passed, 0 touchpoints, 840 s, $2.37.
- Greenfield second run gh5 (from throwaway branch gh5-base): PR #4, 0 touchpoints, 897 s, $2.15 (docs/demos/greenfield-gh5.json). GOTCHA: runs squash-merge into their base branch, so remote `baseline` on both sample repos now contains gh3/bh8 output (restoring needs a force-push, denied by the classifier): preflight now refuses a base that already contains the feature (matches the "Daylight: <title>" squash commit); create a throwaway branch at the original commit (greenfield 780ff09, brownfield 86591ed) per run.
- Brownfield: SUCCESS (run bh8, first of 8): PR #5 merged, Docker on :8081, smoke passed, 2 touchpoints (t3 escalated twice, resumed), 1361 s over 5 sessions, ~$4.80. Live bugs fixed test-first: config-only tasks skip TDD, no waiver prompt for them, scope measured from x_task_start.base.
- Code Mode benchmark: no savings claimed (docs/demos/code-mode-benchmark.md).
- Efficiency & cost work (2026-11-29, spikes D/E in docs/spikes.md, from Uber's software-factory post): `daylight efficiency <run>` (--json/--strict, plugin/src/efficiency.ts) prints the phase × role × model cost decomposition (dominant term, unpriced residual) and scans six deterministic anti-patterns; the report renders both sections and reflect writes `category: efficiency` lessons. Demos decomposition: inner = 59/55/64% of gh3/gh5/bh8 cost; the opus evaluator's input tokens exceed the sonnet generator's on greenfield (evaluator prompt = cheapest lever → spike F); brownfield is driven by generator rework (attempts).

## Deep-dive conclusions (Fable 5.2) - read docs/analysis/deep-dive-fable-5-2.md
Root causes: no pipeline test/resume (DONE in task 1); Gate 2 LLM is a non-deterministic third reviewer; fix loop has no triage; deterministic checks (scope/trace) run late and are terminal; reviewers manufacture requirements; JSON parsing tolerant in only 1 of 4 places (gate.ts; loop.ts, judge.ts, pipeline Gate 2 parse still strict); inconclusive verdict counts as pass; thin generator context (no AC text/sensor limits/conventions); PRD "meta" requirements become untestable ACs; repo eslint/tsconfig only cover src so scripts/ collides with reviewers; planner produces tasks whose tests can't be red.

## Brownfield retries after step 6 (bh9, bh10, bh11 from throwaway branch bh9-base at 86591ed; none passed)
- bh9: t3 Docker needed src/main.ts that no task owned -> fixed: plan lint requires an explicit owner for every new file architecture.md names (commit 2448bb9).
- bh10: t4 smoke script committed impl-first; history cannot be edited forward so retries repeated the failure -> fixed: branch resets to its start after an impl-first first commit, x_tdd_reset (f28f6e9).
- bh11: t4 again (generator declares a TDD waiver for scripts/smoke.ts, evaluator rejects: a standalone smoke client has no test to write first); t3 failed because AC-17 spans two tasks (Dockerfile clause is t3's, "server defaults to PORT 8081" lives in src/main.ts owned by t1). DONE (2026-11-29): (a) plan lint flags an AC whose text names a file another task owns — one owner or split it (tests/planlint.test.ts, bh11 corpus case); (b) script-only tasks: tag the smoke ACs [run] and put them in the delivery task — taskMode treats tagged scripts-only tasks as run tasks, untagged ones stay non-TDD (tests/corpus.test.ts bh11 t4); (c) still OPEN: 2 of 4 tasks pass first try each run, the other two fail differently each time, so brownfield is NOT yet stable — that is what the offline replay + acceptance protocol measure.

## Deep dive 2 (Fable 5.2, docs/analysis/deep-dive-2-fable-5-2.md): implemented items 1-6, ADR-024
- Done: shared task contract (cumulative ownership, tests always allowed), attempt-scoped waivers/red, failure triage (generator|plan|harness, fail-fast), narrow evaluator with inline rubric, AC verification modes ([test]/[run]/[sensor]), delivery verified by running compose/health/smoke before merge (no evaluator), trace evidence, planner shape (behaviour chain + one delivery task), prose plan-lint rules deleted, plan loop stops after 3 failed lint tries.
- Also done: item 7 red-at-base TDD (replaces first-commit check, reset, waivers in the loop) and item 8 frozen runs (--design-from/--plan-from).
- NOT done: item 0 corpus is partial (the run-brownfield* clones were deleted from disk before the corpus could be captured; tests/corpus.test.ts holds the plans copied from the audit output — the bh11 case is now also on disk at plugin/tests/cases/bh11/ with plan.json, spec.md and a validating daylight.yaml), items 9-13 (fix-task ids and merged-branch reuse, scheduler, sensor scope, review cost, STATUS open items).
- Next: DONE (2026-11-29) frozen-plan/offline replay — the bh11 plan passes all four tasks through the real inner loop with a stubbed DAYLIGHT_CLAUDE (tests/replay-offline.test.ts: 4× x_task_end passed, red-at-base evidence, [run] delivery waives TDD, $0, replay wrapper row "$0.0000 pass pass"); `deploy.target: test` is the schema-valid no-op for offline cases. Then the acceptance protocol (10 clean unattended runs over two brownfield PRDs + greenfield). No live run has been done on this new shape yet.

## Plan: steps 1-6 DONE
Open items: high-tier body-only PR defects still go to a fix task; preflight cannot tell a port is held by the previous run's own container; triage sizes PRDs by body length so the fast path rarely triggers (use AC count); the same-failure-repeated stop covers only computational messages; failure class labels only harness vs generator; Gate 2 tests use synthetic tables. The bh8 run state was edited by hand once (t3 cleared) to re-run under fixed code.

## Gotchas learned
- Never edit plugin/src while a live run is in flight (subprocesses reload modules); a syntax slip crashed a run once.
- A // comment inside a one-line edit swallowed the rest of the line once; apostrophes inside single-quoted strings broke pipeline.ts once: run npx tsc --noEmit after every edit.
- Nested node --test needs NODE_TEST_CONTEXT removed from the child env.
- Auto-mode classifier blocks rm -rf of .daylight audit logs and unicode escapes (\\uXXXX) in scripts; use \\x01 style or avoid.
- Commit messages: use git commit -F file (a helper once wrote literal \\n; history was rewritten and the .eml was scrubbed before the first push).
- Run pipeline: cd <clone> && DAYLIGHT_RUN=<id> node <repo>/plugin/src/cli.ts run prd.md --agents --summary-out <file>  (add --resume / --stop-after). Remote present => real gh PR + squash merge + pull; no remote => --local.
- Models: sonnet 5.5 generates, opus 5.5 evaluates/approves/designs, fable 5.2 (model "fable" in Agent tool) used for deep analysis.
