#!/usr/bin/env node
// Reuses: `claude -p --output-format json` usage/cost fields (docs/spikes.md spike 4); node:test exit codes as the sensor signal;
// redAtBase-style "grade on pristine evidence" (plugin/src/tdd.ts): the grader suite is never editable by the generator.
// Custom: the two-arm experiment driver — attempts-to-green for fixing each seeded bug when the retry context carries
// (A) a prose defect finding (today's evaluator citation) vs (B) the same prose plus a property failure with fast-check's
// shrunk counterexample (the V2 sensor output proposed in ADR-025). Protocol and metrics: README.md.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const flag = (n) => process.argv.includes('--' + n);

const arm = arg('arm', 'property');                  // prose | property
const bug = arg('bug', 'all');                       // clamp | range | chunk | slug | mavg | all
const maxAttempts = Number(arg('max-attempts', '4'));
const dry = flag('dry-run');
const AC = { clamp: 'AC-clamp', range: 'AC-range', chunk: 'AC-chunk', slug: 'AC-slug', mavg: 'AC-mavg' };

// Prose findings, written like an evaluator/reviewer citation (Arm A's whole feedback).
const FINDING = {
  clamp: 'clampAll(xs, lo, hi) can return values outside [lo, hi] for some inputs. This is bounds-check logic; the escape must be fixed, not the callers.',
  range: 'parseRange(formatRange(a, b)) does not roundtrip for some integer pairs a <= b. Fix parseRange so the roundtrip holds for every pair.',
  chunk: 'chunk(xs, n) silently drops elements for some inputs: the concatenation of its result is not always the input. Fix chunk so no element is ever lost.',
  slug: 'slugify(s) can emit strings that are not canonical slugs (violating ^[a-z0-9]+(-[a-z0-9]+)*$), and slugify is not idempotent on its own output for some inputs.',
  mavg: 'movingAverage(xs, k) returns a wrong window count or wrong values for some (xs, k), diverging from the reference model mean(xs.slice(i, i+k)).',
};

const runSuite = (cwd, file, pattern) =>
  spawnSync('node', ['--test', ...(pattern ? ['--test-name-pattern', pattern] : []), file], { cwd, encoding: 'utf8' });
const tail = (out, n = 24) => out.trim().split('\n').slice(-n).join('\n');

/** What the generator sees as feedback for this bug, per arm. */
function feedbackFor(name) {
  const r = runSuite(root, 'tests/properties.test.ts', AC[name]); // evidence comes from the pristine fixture's property suite
  const out = r.stdout + r.stderr;
  // Salient fast-check evidence: the failing property, its shrunk counterexample, shrink count, and any
  // assertion message that embeds the concrete inputs/outputs (our custom messages use '->').
  const lines = out.split('\n').filter((l) =>
    /^\s*(✖|Counterexample:|Shrunk \d+ time)/.test(l) || (/\->\s/.test(l) && !l.includes('at ') && l.length < 300),
  );
  const witness = lines.slice(0, 12).join('\n') || tail(out, 10);
  if (arm === 'prose') return FINDING[name];
  return `${FINDING[name]}\n\nProperty-suite evidence (machine-checked over generated inputs; the suite itself is not available to you):\n${witness}`;
}

/** Grade a candidate src/bugs.ts on pristine evidence: the property (hidden) and example (visible) suites. */
function grade(name, candidateSrc) {
  const g = join(root, '.scratch', `grade-${name}`);
  rmSync(g, { recursive: true, force: true });
  mkdirSync(join(g, 'src'), { recursive: true });
  cpSync(join(root, 'tests'), join(g, 'tests'), { recursive: true });
  cpSync(join(root, 'node_modules'), join(g, 'node_modules'), { recursive: true, verbatimSymlinks: true });
  cpSync(join(root, 'package.json'), join(g, 'package.json'));
  writeFileSync(join(g, 'src', 'bugs.ts'), candidateSrc);
  const prop = runSuite(g, 'tests/properties.test.ts', AC[name]);
  const example = runSuite(g, 'tests/example.test.ts');
  return { green: prop.status === 0 && example.status === 0, detail: tail((prop.stdout + prop.stderr) || (example.stdout + example.stderr), 8) };
}

function attempt(name, fb, i) {
  const scratch = join(root, '.scratch', `${arm}-${name}`);
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch, { recursive: true });
  // The generator's context: source, the V1 example suite, package.json. NO property suite, NO README (no bug spoilers).
  cpSync(join(root, 'src'), join(scratch, 'src'), { recursive: true });
  cpSync(join(root, 'tests'), join(scratch, 'tests'), { recursive: true });
  rmSync(join(scratch, 'tests', 'properties.test.ts'));
  cpSync(join(root, 'package.json'), join(scratch, 'package.json'));
  cpSync(join(root, 'node_modules'), join(scratch, 'node_modules'), { recursive: true, verbatimSymlinks: true });
  const exampleBefore = readFileSync(join(root, 'tests/example.test.ts'), 'utf8');
  const prompt = [
    'You are fixing a reported defect in a TypeScript repo (Node 26, node:test, type stripping; fast-check is installed).',
    `Defect report: ${FINDING[name]}`,
    'The example suite (tests/example.test.ts) currently passes. Fix src/bugs.ts so the defect is really gone, without breaking the example suite.',
    'You may edit ONLY src/bugs.ts. Never edit anything under tests/. Keep every exported function and its general behaviour.',
    arm === 'property' ? `Machine evidence against it (attempt ${i}):\n${fb}` : `Reviewer note (attempt ${i}): ${fb}`,
    'Edit src/bugs.ts in place, then stop. No explanations.',
  ].join('\n\n');
  if (dry) { console.log(`--- prompt for ${arm}/${name} (attempt ${i}) ---\n${prompt}\n`); return { dry: true }; }
  const r = spawnSync('claude', ['-p', prompt, '--allowedTools', 'Read,Edit', '--output-format', 'json'], { cwd: scratch, encoding: 'utf8', timeout: 600_000 });
  if (r.error) return { green: false, error: String(r.error) };
  let tokens = 0, cost = 0;
  try { const j = JSON.parse(r.stdout); tokens = (j.usage?.input_tokens ?? 0) + (j.usage?.output_tokens ?? 0); cost = j.total_cost_usd ?? 0; } catch { /* non-json output */ }
  const src = (() => { try { return readFileSync(join(scratch, 'src/bugs.ts'), 'utf8'); } catch { return ''; } })();
  writeFileSync(join(root, '.scratch', `${arm}-${name}.candidate-${i}.ts`), src);
  const weakened = readFileSync(join(scratch, 'tests/example.test.ts'), 'utf8') !== exampleBefore;
  const grade1 = weakened ? { green: false, detail: 'VOID: tests/ was modified (anti-weakening rule, ADR-026)' } : grade(name, src);
  return { weakened, green: grade1.green, detail: grade1.detail, tokens, cost };
}

const names = bug === 'all' ? Object.keys(AC) : [bug];
mkdirSync(join(root, 'results'), { recursive: true });
const summary = [];
for (const name of names) {
  const rec = { arm, bug: name, attempts: 0, weakened_attempts: 0, green: false, tokens: 0, cost_usd: 0, log: [] };
  for (let i = 1; i <= maxAttempts; i++) {
    const fb = i === 1 ? feedbackFor(name) : feedbackFor(name); // property output refreshes; prose is static
    const r = attempt(name, fb, i);
    if (r.dry) break;
    rec.attempts = i;
    rec.tokens += r.tokens || 0; rec.cost_usd += r.cost || 0;
    if (r.weakened) { rec.weakened_attempts++; rec.log.push(`attempt ${i}: VOID — ${r.detail}`); continue; }
    if (r.green) { rec.green = true; rec.log.push(`attempt ${i}: green (graded on hidden property suite + example suite)`); break; }
    rec.log.push(`attempt ${i}: red — ${r.detail}`);
  }
  writeFileSync(join(root, 'results', `${arm}-${name}.json`), JSON.stringify(rec, null, 2));
  summary.push(`${name}: ${rec.green ? 'GREEN' : 'RED'} after ${rec.attempts} attempt(s), ${rec.weakened_attempts} void, ${rec.tokens} tok, $${rec.cost_usd.toFixed(3)} -> results/${arm}-${name}.json`);
  if (dry) break;
}
console.log(summary.join('\n'));
console.log(`\nArm: ${arm} (${arm === 'prose' ? 'evaluator citation only' : 'citation + shrunk property witness'}). Graded on the hidden property suite. Cost guardrail: ~$0.05-0.20 per attempt.`);
