# Daylight plugin

Daylight is a lights-on software factory harness for Claude Code. It composes existing plugins (Superpowers, pstack, mattpocock skills), hooks and subagents, and adds only plumbing: configuration, an append-only audit log, gates, sensors and reports.

## Setup
1. Install from a local marketplace: `claude plugin marketplace add <repo>` then `claude plugin install daylight@daylight-local`.
2. Run `npm ci` in the plugin directory, then `daylight doctor` to check your environment.
3. Create `daylight.yaml` in your repo (or run `/daylight:init`; `gates` and `deploy.target` are required — set `deploy.mode: job` for scheduled/batch agents or `service` for long-running daemons).

Every run writes a hash-chained audit log (`.daylight/audit/<run>.jsonl`) and automatically renders an offline HTML report to `.daylight/reports/<run>.html` (including expandable verdict findings and escalations). `brainstorm` and `design` support `WebFetch`/`WebSearch` for grounding external URLs/SDKs while keeping `generator`, `evaluator`, and `judge` offline and deterministic.

Run `/daylight:ship --help` or `/daylight:run --help` for usage.
