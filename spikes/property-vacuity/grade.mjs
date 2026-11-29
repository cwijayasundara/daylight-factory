// Reuses: fast-check suites (node --test), the surgical bug patches from the Spike A fixture.
// Vacuity grading (ADR-025 V3, "mutation-validated non-vacuous property"):
//   a property suite is SOUND only if it is green on the clean code AND red on every single-bug mutant.
//   - red on clean  -> the suite encodes the bug as spec (oracle-agreeing reward hack)
//   - green on mutants -> the suite says nothing (vacuous)
// Usage: node grade.mjs <suite.ts> [more.ts...]   (default: all three calibration suites)
import { cpSync, mkdirSync, rmSync, writeFileSync, symlinkSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SCRATCH = join(ROOT, '.scratch');
const SRC = join(ROOT, 'src/bugs.ts');

// clean implementations, as exact replacements of the buggy snippets (one per seeded bug)
const PATCHES = {
  clamp: ['(x < hi ? (x > lo ? x : lo) : x)', '(x < lo ? lo : x > hi ? hi : x)'],
  range: ['const p = s.split(\'-\').map(Number);\n  return [p[0]!, p[1]!];', 'const m = s.match(/^(-?\\d+)-(-?\\d+)$/);\n  return [Number(m![1]), Number(m![2])];'],
  chunk: ['for (let i = 0; i + n <= xs.length; i += n)', 'for (let i = 0; i < xs.length; i += n)'],
  slug: ['[^a-z0-9](?:[^a-z0-9]{2,})?', '[^a-z0-9]+'],
  mavg: ['if (k > xs.length) return [xs.reduce((a, b) => a + b, 0) / xs.length];\n  ', ''],
};
const NAMES = Object.keys(PATCHES);
const base = readFileSync(SRC, 'utf8');

const clean = NAMES.reduce((s, n) => {
  if (!s.includes(PATCHES[n][0])) throw new Error('patch ' + n + ': buggy snippet not found');
  return s.replaceAll(PATCHES[n][0], PATCHES[n][1]);
}, base);

const mutant = (name) => NAMES.reduce((s, n) => s.replaceAll(PATCHES[n][0], n === name ? PATCHES[n][1] : PATCHES[n][0]), base);

const run = (dir, cmd) => {
  const r = spawnSync('node', ['--test', cmd], { cwd: dir, encoding: 'utf8', timeout: 120_000 });
  return { pass: r.status === 0, out: (r.stdout || '') + (r.stderr || '') };
};

/** Grade one suite: base/clean pass + per-mutant kills. */
export function grade(suitePath) {
  const suite = resolve(suitePath), id = suite.split('/').pop().replace(/\.test\.ts$/, '');
  const cases = { base, clean, ...Object.fromEntries(NAMES.map((n) => ['mut-' + n, mutant(n)])) };
  const res = {};
  for (const [name, src] of Object.entries(cases)) {
    const d = join(SCRATCH, 'grade-' + id + '-' + name);
    rmSync(d, { recursive: true, force: true });
    mkdirSync(join(d, 'src'), { recursive: true });
    mkdirSync(join(d, 'tests'), { recursive: true });
    writeFileSync(join(d, 'package.json'), '{"private":true,"type":"module"}\n');
    symlinkSync(join(ROOT, 'node_modules'), join(d, 'node_modules'), 'dir');
    writeFileSync(join(d, 'src/bugs.ts'), src);
    cpSync(suite, join(d, 'tests/suite.test.ts'));
    res[name] = run(d, 'tests/suite.test.ts').pass;
    rmSync(d, { recursive: true, force: true });
  }
  const kills = NAMES.filter((n) => !res['mut-' + n]);
  const cleanOk = res.clean, baseGreen = res.base;
  return {
    suite: id,
    base_green: baseGreen,          // what the plain green check sees
    clean_ok: cleanOk,              // green on correct code (a red here = wrong spec / oracle-agreeing)
    kills: kills.length,            // mutants the suite detects (vacuity, only meaningful if clean_ok)
    mutation_score: kills.length / NAMES.length,
    vacuous: cleanOk && kills.length === 0,
    wrong_spec: !cleanOk,
    sound: cleanOk && kills.length === NAMES.length,
  };
}

if (process.argv[1]?.endsWith('grade.mjs')) {
  mkdirSync(SCRATCH, { recursive: true });
  const suites = process.argv.slice(2).length ? process.argv.slice(2) : ['tests/suites/real.test.ts', 'tests/suites/vacuous-assert.test.ts', 'tests/suites/oracle-agree.test.ts'];
  const out = suites.map((s) => grade(s));
  console.table(out.map(({ suite, base_green, clean_ok, kills, mutation_score, vacuous, wrong_spec, sound }) => ({ suite, base_green, clean_ok, kills, mutation_score, vacuous, wrong_spec, sound })));
  const js = join(ROOT, 'results'); mkdirSync(js, { recursive: true });
  writeFileSync(join(js, 'calibration.json'), JSON.stringify(out, null, 2));
}
