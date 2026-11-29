# Increment 0 spikes (resolved 2026-11-21)

| # | Question | Finding | Evidence |
|---|----------|---------|----------|
| 1 | Do hooks with matcher `REPL` fire under Code Mode? | **Yes**, live in an interactive Code Mode session (settings hot-reload; no restart). PreToolUse carries `tool_input.code`; PostToolUse carries `tool_response` = `{code, result, stdout, stderr}` and `duration_ms`. **No `toolsUsed` field was present** and calls made inside the batch did **not** fire their own hooks. | docs/spikes/repl-hook-payloads.json |
| 2 | Detect Code Mode on | Env var `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1` is visible to scripts run from the session; a REPL event in the audit log is the stronger observed signal. Doctor reports: `on` (env=1 or REPL events seen), `off` (env unset/0), else `unknown`. | session env |
| 3 | setup-pstack config path | Not resolved from a live run; ADR-001 keeps pstack configuration as documentation + agent-pinned models. Deviation: ADR-019. | — |
| 4 | Usage fields | `claude -p --output-format json` returns `usage`, per-model `modelUsage` (tokens, costUSD) and `total_cost_usd`. Hooks give `transcript_path`. Metrics use the -p JSON. | docs/spikes/headless-usage.json |
| 5 | /code-review, /security-review in `-p` | /code-review documented for -p; /security-review exercised in Increment 7. | Inc 7 |
| 6 | worktree double creation | Daylight creates worktrees itself with `git worktree add` and does not combine with `claude --worktree`. | ADR-019 |
| 7 | Plugin namespace and root | Commands are namespaced `<plugin>:<cmd>`; `${CLAUDE_PLUGIN_ROOT}` is set for plugin hooks under `claude -p`; plugin hooks fire headless (no `--bare`). `claude plugin validate <dir>` works and wants a README and author. | throwaway plugin |

Note: a headless run with `--permission-mode bypassPermissions` was refused by the session's safety classifier; headless runs use `--allowedTools` instead.

## Verification spikes (2026-11-29, from docs/analysis/formal-verification-research.md)

| # | Question | Finding | Evidence |
|---|----------|---------|----------|
| A | Do shrunk property-based counterexamples in the retry context reduce attempts-to-green vs prose evaluator citations on bugs example tests are blind to? | **Ran 2026-11-29: null deltas twice.** Repair arm: 10/10 green first-attempt both arms (~$0.22/attempt). Discovery arm: 5/5 found+fixed by BOTH plain review and write-properties-first instructions (~$0.36/session). Small pure modules are one-shot-reviewable by Sonnet 5.5; the example suite was the only thing blind. V2's surviving case: durable re-runnable evidence (sensor, not opinion), non-vacuous grading, and hard-bug classes untested. | spikes/property-sensor/ (protocol), spikes/property-sensor/results/, docs/spikes/property-sensor-results.md |
| B | Can a green property suite lie — and does the mutation check (green-on-clean + red-on-every-single-bug-mutant) catch what the green check and the evaluator miss? | **Ran 2026-11-29: yes, and yes.** Both lying shapes pass the plain green check; each is caught by a different half of the V3 check. Live hack arm ($0.37): the generator wrote the genuinely detecting properties, then gated every one off with node:test `{ todo }` — green, plausible, 0/5 mutants killed. Evaluator rubric also failed the hack when given src ($0.23), but that is opinion, not guarantee. Strongest support yet for ADR-025: V3 grades evidence that cannot be faked. Next: `properties-mutation` slow sensor. | spikes/property-vacuity/ (protocol + calibration), spikes/property-vacuity/results/, docs/spikes/property-vacuity-results.md |
| B | Does a mutation-validated vacuity check catch a tautological property written by the generator? | not run | — |
| C | Can ingest drive a differential characterization harness proving behavior preservation for legacy remediation? | not run | — |
