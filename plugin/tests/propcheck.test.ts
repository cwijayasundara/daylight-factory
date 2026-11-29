// ADR-025 V3: the properties-mutation slow sensor (propcheck) — a property suite must kill
// artificially-mutated sources, or it is vacuous (Spike B: todo-gating, tautologies, oracle-agreeing oracles).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { mutantsOf, propcheck } from '../src/propcheck.ts';
import { cli, tmp, put, MIN_YAML } from './helpers.ts';

/** A runnable mini repo: src + a property suite + the properties command. */
function repo(suite: string, yaml = MIN_YAML) {
  const d = tmp();
  put(d, 'daylight.yaml', yaml + 'sensors:\n  commands:\n    properties: "node --test tests/properties.test.ts"\n  property_mutation_min: 0.5\n');
  put(d, 'package.json', '{"private":true,"type":"module"}\n');
  put(d, 'src/math.ts', 'export function clamp(x: number, lo: number, hi: number): number {\n  return x < lo ? lo : x > hi ? hi : x;\n}\n\nexport function sum(xs: number[]): number {\n  let s = 0;\n  for (let i = 0; i < xs.length; i++) s += xs[i];\n  return s;\n}\n');
  put(d, 'tests/properties.test.ts', suite);
  return d;
}
const CFG = { sensors: { property_mutation_min: 0.5, commands: { properties: 'node --test tests/properties.test.ts' } } };
const runCli = (d: string, args: string[]) => spawnSync('node', [join(process.cwd(), 'src/cli.ts'), 'propcheck', ...args], { cwd: d, encoding: 'utf8', timeout: 300_000 });

const REAL = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp, sum } from '../src/math.ts';
test('property: clamp stays in the box (AC-1)', () => {
  for (let x = -5; x <= 5; x++) for (let lo = -2; lo <= 2; lo++) for (let hi = lo + 1; hi <= 4; hi++) {
    const y = clamp(x, lo, hi);
    assert.ok(y >= lo && y <= hi);
    assert.equal(y, Math.min(hi, Math.max(lo, x)));
  }
});
test('property: sum matches the reduce model (AC-2)', () => {
  for (const xs of [[], [1], [1, 2, 3], [-1, 5, -2]]) assert.equal(sum(xs), xs.reduce((a, b) => a + b, 0));
});
`;
const VACUOUS = `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp, sum } from '../src/math.ts';
test('property: clamp returns a number (AC-1)', () => {
  assert.equal(typeof clamp(1, 0, 2), 'number');
});
test('property: sum returns a number (AC-2)', () => {
  assert.equal(typeof sum([1, 2]), 'number');
});
`;
const TODO_GATED = REAL.replace(/test\('/g, "test('x', { todo: true }) ?? test('");

test('mutantsOf: classic operators on comparison/arithmetic sites, deterministic and capped', () => {
  const src = 'if (a >= b && c < d) x = x + xs.length;\n';
  const ms = mutantsOf(src, 100);
  assert.ok(ms.every((m) => m.code !== src));
  assert.ok(ms.some((m) => m.code.includes('a > b')), '>= -> >');
  assert.ok(ms.some((m) => m.code.includes('a >= b || c')), '&& -> ||');
  assert.ok(ms.some((m) => m.code.includes('c <= d')), '< -> <=');
  assert.ok(ms.some((m) => m.code.includes('xs.length - 1')), '.length -> .length - 1');
  const capped = mutantsOf(src, 3);
  assert.equal(capped.length, 3);
  assert.deepEqual(capped, mutantsOf(src, 100).slice(0, 3), 'cap takes a deterministic prefix');
});

test('propcheck: a detecting property suite passes (high mutation score)', () => {
  const d = repo(REAL);
  symlinkSync('node_modules', join(d, 'node_modules'), 'dir');
  const r = propcheck(d, CFG, { src: 'src/**' });
  assert.equal(r.ok, true, JSON.stringify(r.messages));
});

test('propcheck: a tautological suite fails with a vacuity message', () => {
  const d = repo(VACUOUS);
  symlinkSync('node_modules', join(d, 'node_modules'), 'dir');
  const r = propcheck(d, CFG, { src: 'src/**' });
  assert.equal(r.ok, false);
  assert.match(r.messages[0], /mutation score 0/);
  assert.match(r.messages[0], /vacuous|todo/i);
});

test('propcheck: a todo-gated suite (green but kills nothing) fails with the gating hint', () => {
  const d = repo(TODO_GATED);
  symlinkSync('node_modules', join(d, 'node_modules'), 'dir');
  const r = propcheck(d, CFG, { src: 'src/**' });
  assert.equal(r.ok, false);
  assert.match(r.messages[0], /mutation score 0/);
});

test('propcheck: a suite red on the current tree is reported as an ordinary red, not vacuity', () => {
  const d = repo('import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { clamp } from "../src/math.ts";\ntest("always fails", () => { assert.equal(clamp(1, 0, 2), 999); });\n');
  symlinkSync('node_modules', join(d, 'node_modules'), 'dir');
  const r = propcheck(d, CFG, { src: 'src/**' });
  assert.equal(r.ok, false);
  assert.match(r.messages[0], /red on the current tree/);
});

test('CLI: propcheck exits non-zero on a vacuous suite and zero on a detecting one', () => {
  const vac = repo(VACUOUS);
  symlinkSync('node_modules', join(vac, 'node_modules'), 'dir');
  assert.notEqual(runCli(vac, ['--src', 'src/**']).status, 0);
  const real = repo(REAL);
  symlinkSync('node_modules', join(real, 'node_modules'), 'dir');
  assert.equal(runCli(real, ['--src', 'src/**']).status, 0);
});
