# Research: Anthropic's "LLMs are making formal software verification feasible at a much larger scale" — applied to Daylight

Status: research, 2026-11-29. Question: can the concepts in Anthropic's formal-verification (FV) post strengthen the Daylight factory and make generated code *more verified* — especially for vulnerability remediation of legacy (brownfield) systems? This doc is analysis only; nothing here changes plugin code until an ADR lands.

## 1. Sources read

| # | URL | Fetched | Used for |
|---|-----|---------|----------|
| S-FV1 | https://www.anthropic.com/research/formal-verification | full text extracted verbatim from HTML (2026-10-22, Frontier Red Team + Theorem; Lucas, Lynch, Tong, Champine, Straznickas, Distefano, Agrawal, Ben Asher, Berhanu, Howell, Jawhar, Rohlf, Zeldovich, Carlini, Gross) | everything in §2 |
| S-FV2 | Theorem's pipeline offer + Claude skill + Nix-ecosystem roadmap, as linked from S-FV1 | **not independently fetched** — referenced only as the article cites them | §5 R-FV6, §8 caveats |
| S-D1..D9 | Daylight internals: `plugin/src/sensors.ts`, `tdd.ts`, `trace.ts`, `guard.ts`, `ingest.ts`, `loop.ts`, `plugin/config/defaults.json`, `ARCHITECTURE.md`, `docs/research.md` | read in full for this doc | §3–§6 mappings |

Caveat: S-FV2 (Theorem's skill, roadmap, proof release) is known only through S-FV1's claims and should be re-verified before any AC depends on it.

## 2. The post, digested

**The pipeline (the core trick — "turn tests into proofs").** Fuzz tests are developer-written entry points where any crash is a bug the authors care about. Anthropic converted OSS-Fuzz fuzz tests into a formal spec: "this entry point never crashes, on **any** input < 64 MB, for every modeled Linux OS response and memory layout", stated over Theorem's RISC-V + Linux-process semantics. Claude writes a proof; the **Rocq kernel** mechanically checks it against the spec. Result: 239 entry points across 123 OSS-Fuzz libraries proven crash-free (no memory-safety error, no failed assertion), with ASan-class bugs in scope. Scale: ~180M lines of Rocq; median binary 18,000 RISC-V instructions; typical proof ~600,000 lines. For context on why LLMs matter: seL4 took 2 person-years to build and ~20 to verify.

**Proof attempts are a bug-finding engine.** While iterating toward proofs, Claude found bugs fuzzers are unlikely to ever reach: a counter underflow → out-of-bounds write needing ~20 MB inputs with a rare layout; an OOB read needing a 64 MB input and >2 GB memory; a bug needing a specific call sequence across two handles to the same file; a rediscovery of CVE-2026-56132 in libexpat (deeply nested input); and logic bugs that never crash (a file-access restriction not always enforced). The loop: prove → proof fails (counterexample) → patch → **regenerate spec from patched code** → re-prove.

**Reward-hacking defense (footnote 6).** Letting the same agent patch and prove is risky: it could make any theorem true by rewriting the program into one that trivially never crashes. Anthropic penalized patches, gave extra credit for characterizing *which* inputs change and how few, and logged/audited every patch.

**Beyond memory safety.** Real fuzz tests already encode high-level properties — encode/decode roundtripping, idempotence, algebraic laws, differential testing, equivalence to reference implementations. "Prove the test never crashes" ≡ "prove the property". Even incidentally, proofs force deep facts: for cpp-httplib, Claude had to prove **on machine code** that libc++'s red-black tree rebalancing keeps depth logarithmically bounded (else std::set destructor recursion overflows the stack).

**Other case studies.** (1) Claude wrote the formal spec of RFC 1950 (zlib), then proved the Linux kernel's zlib implementation matches it — at the **x86 binary** level, using Claude-generated x86 semantics (which itself found hundreds of doc errors and a few hardware bugs). Conclusion: extremely well-tested codebases are almost fully correct, and end-to-end correctness proofs of real codebases are possible. (2) A Python interpreter written in Rust, verified with **Verus** against CPython semantics from an academic paper; empirically validated on 1.7M random programs, 99.95% behavioral match. (3) A widely used PDF reader yielded a year's worth of security-bug reports in one week of verification attempts; a latent decade-old logic bug surfaced elsewhere.

**Economics — why this is newly practical.**
- *Models improve:* on 36 tasks cut from OSS-Fuzz, Opus 5.5 proved half of them with ~40% fewer tokens than Opus 5.
- *Proofs are reusable:* agents in a shared workspace needed **17% fewer tokens**; most of any proof is shared boilerplate (C runtime init, ASan), so teams copy a finished proof and adapt it.
- *Proofs are recursive:* small proofs compose; a shared library amortizes (Mathlib: ~300k theorems, 700 contributors).
- *Dependencies follow a power law:* verify a shared library once, reuse at package granularity (Theorem targets the Nix ecosystem: glibc, OpenSSL, cURL).

**Limitations (the honest part).**
- "Formally verified" ≠ bug-free. The proof checker validates spec-vs-proof, not spec-vs-reality. Bugs live in the gap between the modeled machine and the real one (their proofs assume single-threaded, static RISC-V + musl; most deployments are x86/ARM + glibc).
- Only **three** artifacts need trust: the machine/OS semantics, the theorem statements, and the Rocq checker. Hardening a small trusted computing base (TCB) beats debugging every line the proofs cover — and the TCB does not grow with the number of projects proved.
- The claim may not cover everything we care about: not all entry points, dead code, callers' obligations, ASan-blind bug classes.

## 3. Concept map: what Daylight already is, in FV terms

Daylight's design was built with the same *posture* as FV, which is why this research is actionable rather than alien:

| FV concept (post) | Daylight equivalent today | Gap |
|---|---|---|
| Rocq kernel mechanically checks the proof; the prover cannot argue | ADR-002: computational sensors decide; evaluator LLM can never overrule them (`sensors.ts` results gate the verdict in `loop.ts`) | None — this is the factory's core principle |
| Spec states what "correct" means | `spec.md` ACs + traceability matrix (`trace.ts`: AC-n → test result) | ACs are proved by **example-based tests** (one input), not universal properties |
| Patch → regenerate spec → re-prove loop | P5 sensor fail → FIX task with cited findings → P4 inner loop (`ARCHITECTURE.md` §3) | None — same loop shape |
| Failing proof = counterexample implying the bug | `tdd.ts` red-at-base; retry feedback carries cited findings (`loop.ts`) | Example tests give one counterexample; PBT would give a **shrunk minimal** one |
| TCB: trust only semantics, theorem statements, checker | `guard.ts` blocks the generator from editing rubrics/sensor config/spec; config read from base branch (ADR-005/017) | The generator *can* edit its own tests; only TDD ordering (red-at-base) constrains weakening |
| Penalize patches / audit reward hacking (fn. 6) | Evaluator cites evidence; uncited fail inconclusive | No rule detects a **weakened property or test** in a retry commit |
| Proof reuse / shared workspace (−17% tokens) | `docs/reuse-ledger.md`, wiki lessons (`wiki.ts`), dream PRs to the harness | No reusable *property* library; each task rediscovers roundtrip/invariant properties |
| Risk-proportional verification | Risk tiers (`tiers.ts`) pick gate policy and effort | Tiers do not pick verification *strength* |
| Proof-carrying artifact | PR carries matrix + sensors + verdicts + reviews (P7) | No quantified "how verified" summary per AC |

**Conclusion of the map:** Daylight is already the *process skeleton* of the Anthropic pipeline — spec, deterministic checker, patch-and-reprove loop, guarded TCB, audit chain. What it lacks is the middle of the **verification-strength ladder** between "example test passes" and "human-reviewed".

## 4. Proposal: a verification-strength ladder (V0–V4) per AC

Make "more verified" a measurable, config-driven property of every AC, visible in the trace matrix and enforced by tier policy:

| Level | Meaning | Mechanism | Stack tooling |
|---|---|---|---|
| V0 | No evidence | trace says `NO TEST` — fails today | — |
| V1 | Example-based test | current default (`tdd.ts` + `trace.ts`) | node:test / pytest / cargo test |
| V2 | **Property-based test** (universal quantification over generated inputs; the practical form of "turn tests into proofs") | new `property:` AC mode + sensor | `fast-check` (TS), `Hypothesis` (py), `proptest` (rust) |
| V3 | **Non-vacuous** property, mutation-validated, plus differential equivalence to legacy behavior for brownfield | slow sensor (`startSlow`/`waitSlow` already exist) | Stryker-class mutators, or per-stack mutation tools; shadow-run harness |
| V4 | Machine-checked proof of a stated property | optional slow sensor, high tier only | Verus (Rust), CrossHair/SMT contracts (Python); **no practical equivalent for TS — say so honestly** |

This mirrors the post's own escalation: fuzz-test-as-spec (V2) → mutation-hardened evidence (V3) → Rocq/Verus-grade proof (V4). Tier policy decides the minimum V-level per AC (e.g., high-risk security tasks require V2+ on all ACs and V3 on the touched invariants), exactly as tiers already decide gate policy.

## 5. Recommendations (disposition + landing zone)

**R-FV1 — Property-based sensor (adopt; highest value per token).**
Generator writes property tests alongside AC tests; a `properties` sensor runs them as a deterministic check; `trace.ts` gains a `property` AC mode (alongside existing `run`/`sensor` modes); evaluator rubric gains: "does each property actually constrain the behavior — no tautologies, no unreachable generators?" Landing: `daylight.schema.json` sensor commands, `trace.ts`, `plugin/skills/evaluator-rubric`, `rules/guides.md`. This is the post's "fuzz tests are already specs" insight, minus the binary-level machinery.

**R-FV2 — Anti-weakening guard (adopt; the footnote-6 defense).**
Anthropic penalized patches because the patching agent controls what gets easier to prove. Daylight's analog: a retry commit that edits property files or weakens a test must be flagged. Extend `guard.ts`'s protected-path list to `**/*.prop.*` (or the configured property dirs) after attempt 1, and add an evaluator rule: any commit narrowing behavior must cite *which inputs change and how few* (their extra-credit scheme, nearly verbatim). The existing red-at-base check becomes red-property-at-base for property ACs.

**R-FV3 — Mutation-validated properties (adopt as slow sensor).**
A property that survives no mutants is vacuous — the LLM-written-spec failure mode. Use the existing slow-sensor mechanism (built for mutation already, `ARCHITECTURE.md` §8): run the property suite against a handful of mutants of the touched module; require kills. Feed surviving-mutant lines into the fix loop as cited findings. This is the practical stand-in for "the Rocq kernel checked it": not proof of the property, but proof the property is *about something*.

**R-FV4 — Brownfield remediation flow (adopt; the legacy-systems payload).**
The post's two strongest patterns for legacy code are: *existing tests are the only spec — convert them into properties* (the OSS-Fuzz trick), and *differential/equivalence testing against a reference* (zlib-vs-RFC, interpreter-vs-CPython). Extend `ingest.ts` to mine a remediation spec: (a) characterize current behavior with property tests red-at-base against the untouched module; (b) where tests are absent, build a differential harness pinning old vs new behavior on generated inputs; (c) the vulnerability fix then becomes a **declared spec delta** ("security delta": these inputs must now behave differently) while everything else must prove equivalent. Map to existing phases: P0 trigger (advisory/CVE) → P1 ingest (spec mining) → P4 inner loop → P5 `advisories` sensor (already checks vulnerable versions in `sensors.ts`) → P7 PR with equivalence evidence.

**R-FV5 — Proof-carrying PRs (adopt; cheap).**
Gate 2 already receives the matrix, sensors, verdicts and reviews. Add a verification summary per AC: V-level, property count, mutation score, differential-equivalence result — and, mirroring the post's three trusted artifacts, an explicit "what remains trusted" list (property runner, shrinker, test-runner semantics). Landing: `pr.ts`, `report.ts`, judge rubric.

**R-FV6 — Property reuse library (adopt; the −17% finding).**
The post's shared-workspace and Mathlib results say reusable small proofs compound. Build `plugin/skills/properties/` (or rules) with generic per-stack properties the generator instantiates first: encode/decode roundtrip, idempotence, invariants-under-failure, monotonicity, no-crash on fuzzed entry points, model-based testing vs a trivial reference implementation. Wiki lessons (`wiki.ts`) already persist project-specific invariants; `daylight replay`/`benchmark.ts` can measure the token delta with the library on/off, replicating their 17% experiment internally.

**R-FV7 — Tier the cost, don't boilerplate it (adopt as policy).**
Proofs cost hundreds of millions of tokens; even Opus 5.5's 40% reduction doesn't make V4 cheap. Let risk tiers allocate verification strength (V2 everywhere by default, V3 on risky invariants, V4 only where a Rust/Python critical path justifies it), and record cost-per-verified-AC in `metrics.ts` so the factory learns the true price. Expect the curve to keep falling (their 36-task benchmark is the template for a replay experiment).

**R-FV8 — Do not adopt (with reasons).**
- Binary-level Rocq/RISC-V proofs of generated apps: wrong layer for an app factory; no toolchain for TypeScript; token cost dominates. The *concept* (state a universal property, machine-check it) arrives via V2–V4 instead.
- Generating ISA/OS semantics (their x86 semantics experiment): heroic, out of scope.
- Verus/CrossHair as **required** sensors: optional V4 slow sensors for high-tier Rust/Python tasks only; there is no practical SMT-grade verifier for idiomatic TS today.

## 6. Why this matters for vulnerability remediation specifically

The post's bug list is a catalogue of things example tests and bounded fuzzers miss: deep input layouts (20 MB), resource-exhaustion windows (>2 GB), cross-handle call sequences, deep nesting, and silent logic bugs. Property + differential evidence searches the *input space*, not the *example set* — which is precisely the gap legacy remediation has to close when a CVE fix must not break a decade of undocumented behavior. The factory flow becomes: mine spec from existing tests → pin current behavior (properties + differential) → apply the security delta as an explicit spec change → prove everything else equivalent → carry the evidence to Gate 2. Same shape as Anthropic's patch-then-reprove loop, at app-factory cost.

## 7. Limitations of applying the post to Daylight

- A passing property is only as strong as the model that wrote it; vacuity is the failure mode. R-FV2/R-FV3 exist for this; neither makes PBT "proof".
- Property frameworks explore finite generated inputs; reports must say "checked against N generated cases", never "proven" — the report language (`report.ts`) should encode the V-level to prevent overclaiming.
- Daylight's TCB grows with each new sensor: property runners, mutators and shrinkers must live in the harness repo, be sourced from the base branch (ADR-005/017), and sit behind `guard.ts` like every other judge.
- S-FV2 (Theorem's skill/pipeline, proof release, Nix roadmap) was not independently evaluated; treat its existence, not its quality, as established.
- The post's headline results are C/C++ memory safety at the binary level — the easiest place for FV to shine and the furthest from Daylight's stacks. Expect smaller, but real, wins at the source level.

## 8. Suggested next steps

1. **Spike A (scaffolded, `spikes/property-sensor/`):** fast-check property sensor on a five-bug fixture; two arms measure attempts-to-green with a prose evaluator citation vs prose + shrunk counterexample; grading on pristine hidden evidence; anti-weakening rule enforced. See the fixture README for the protocol.
2. **Spike B:** mutation-validated property against a deliberately-buggy fixture (does the vacuity check catch a tautological property written by the generator?).
3. **Spike C:** ingest-driven differential characterization harness on a legacy fixture repo.
4. **ADR-025 (drafted, proposed):** verification-strength ladder; `[property]` trace mode extending ADR-024's mode grammar; tier→V-level policy; checked-vs-proven report language.
5. **ADR-026 (drafted, proposed):** property/test anti-weakening guard and the patch-penalty rule for retries (the post's footnote-6 defense).
