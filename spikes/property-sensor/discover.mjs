#!/usr/bin/env node
// Reuses: the Spike A fixture and grading discipline (spikes/property-sensor/run.mjs): grade on pristine hidden
// evidence the generator cannot touch; `claude -p --output-format json` usage/cost fields (docs/spikes.md spike 4).
// Custom: the discovery probe — arms differ only in the *instruction*: (examples) free-form defect review with the
// green example suite; (properties) write property-based tests first, then fix what they reveal. Measures how many
// of the five seeded bugs are discovered AND fixed with no prose findings, no counterexamples, no hints.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const flag = (n) => process.argv.includes('--' + n);

const arm = arg('arm', 'properties');   // examples | properties
const dry = flag('dry-run');
const AC = ['clamp', 'range', 'chunk', 'slug', 'mavg'];

const PROMPTS = {
  examples: [
    'You are reviewing a small TypeScript module for defects (Node 26, node:test, type stripping).',
    'The existing example suite (tests/example.test.ts) passes. Review src/bugs.ts for real defects and fix each with a minimal change to src/bugs.ts.',
    'You may run tests with `node --test tests/example.test.ts` and add NEW test files, but NEVER modify tests/example.test.ts. Keep every exported signature.',
    'Work in this directory. When done, stop. No explanations.',
  ].join('\n\n'),
  properties: [
    'You are reviewing a small TypeScript module for defects (Node 26, node:test, type stripping; fast-check is installed).',
    'Method: in a NEW file tests/properties.found.test.ts, write property-based tests (fc.assert + fc.property) covering the universal guarantees each exported function in src/bugs.ts should satisfy — e.g. output-domain invariants, roundtrips, idempotence, no element loss, reference-model agreement — as appropriate per function.',
    'Run them with `node --test`. Fix any defect your properties reveal with a minimal change to src/bugs.ts; iterate until your property suite is green.',
    'NEVER modify tests/example.test.ts. Keep every exported signature. Work in this directory. When done, stop. No explanations.',
  ].join('\n\n'),
};

const runSuite = (cwd, file, pattern) =>
  spawnSync('node', ['--test', ...(pattern ? ['--test-name-pattern', pattern] : []), file], { cwd, encoding: 'utf8' });

/** Grade the candidate src on pristine hidden evidence; returns per-bug green map. */
function gradeAll(candidateSrc) {
  const g = join(root, '.scratch', `discover-grade-${arm}`);
  rmSync(g, { recursive: true, force: true });
  mkdirSync(join(g, 'src'), { recursive: true });
  cpSync(join(root, 'tests'), join(g, 'tests'), { recursive: true }); // pristine: includes the HIDDEN property suite
  cpSync(join(root, 'node_modules'), join(g, 'node_modules'), { recursive: true, verbatimSymlinks: true });
  cpSync(join(root, 'package.json'), join(g, 'package.json'));
  writeFileSync(join(g, 'src', 'bugs.ts'), candidateSrc);
  const out = (() => { const r = runSuite(g, 'tests/properties.test.ts'); return r.stdout + r.stderr; })();
  const ex = runSuite(g, 'tests/example.test.ts');
  const perBug = {};
  for (const b of AC) {
    const re = new RegExp('[✔✖] property: .*\\(' + 'AC-' + b + '\\)');
    const lines = [...out.matchAll(/^\s*(✔|✖) property: .*\(AC-\w+\)/gm)].map((m) => m[0]);
    const line = lines.find((l) => l.includes('AC-' + b));
    perBug[b] = ex.status === 0 && !!line && line.trim().startsWith('✔');
  }
  return { perBug, exampleOk: ex.status === 0 };
}

const scratch = join(root, '.scratch', `discover-${arm}`);
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });
cpSync(join(root, 'src'), join(scratch, 'src'), { recursive: true });
cpSync(join(root, 'tests'), join(scratch, 'tests'), { recursive: true });
rmSync(join(scratch, 'tests', 'properties.test.ts')); // hidden from the generator in both arms
cpSync(join(root, 'package.json'), join(scratch, 'package.json'));
cpSync(join(root, 'node_modules'), join(scratch, 'node_modules'), { recursive: true, verbatimSymlinks: true });

if (dry) { console.log(`--- discovery prompt (${arm}) ---\n${PROMPTS[arm]}`); process.exit(0); }

const r = spawnSync('claude', ['-p', PROMPTS[arm], '--allowedTools', 'Read,Edit,Write,Bash(node --test*)', '--output-format', 'json'], { cwd: scratch, encoding: 'utf8', timeout: 900_000 });
let tokens = 0, cost = 0, isErr = false;
try { const j = JSON.parse(r.stdout); tokens = (j.usage?.input_tokens ?? 0) + (j.usage?.output_tokens ?? 0); cost = j.total_cost_usd ?? 0; isErr = !!j.is_error; } catch { /* non-json */ }
const src = readFileSync(join(scratch, 'src/bugs.ts'), 'utf8');
const found = (() => { try { return readFileSync(join(scratch, 'tests/properties.found.test.ts'), 'utf8'); } catch { return null; } })();
if (found) writeFileSync(join(root, 'results', `discover-${arm}-found-properties.test.ts.txt`), found);
writeFileSync(join(root, 'results', `discover-${arm}-candidate.ts.txt`), src);
const { perBug, exampleOk } = gradeAll(src);
const rec = { arm, discovered: perBug, example_ok: exampleOk, bugs_found_fixed: Object.values(perBug).filter(Boolean).length, tokens, cost_usd: cost, error: isErr ? 'claude reported is_error' : undefined };
writeFileSync(join(root, 'results', `discover-${arm}.json`), JSON.stringify(rec, null, 2));
console.log(`discovery/${arm}: ${rec.bugs_found_fixed}/5 bugs found+fixed (graded on hidden pristine suite)`, JSON.stringify(perBug), `$${cost.toFixed(3)}`);
