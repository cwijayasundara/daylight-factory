// ADR-025/026 implementation: [property] AC mode (V2 rung), plan-lint sensor requirement,
// attempt-aware property-evidence protection, loop-side weakening void, patch-penalty rubric rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { acModes, taskMode } from '../src/plan.ts';
import { matrix, render } from '../src/trace.ts';
import { lintPlan } from '../src/planlint.ts';
import { protectedHit, propertyWeakened } from '../src/guard.ts';
import { cli, tmp, put, events, PLUGIN, MIN_YAML } from './helpers.ts';

const SPEC = '- **AC-1** [property] sort never loses elements.\n- **AC-2** [test] GET /notes returns 200.\n- **AC-3** [run] The container answers /health.\n';
const T = (id: string, acs: string[], o: object = {}) => ({ id, title: id, acs, paths: ['src/'], deps: [], ...o }) as any;

test('acModes: [property] is a mode; taskMode treats a property-only task as tdd', () => {
  const m = acModes(SPEC);
  assert.deepEqual(m.get('AC-1'), { mode: 'property' });
  assert.equal(taskMode(T('a', ['AC-1']), m), 'tdd');
  assert.equal(taskMode(T('b', ['AC-1', 'AC-2']), m), 'tdd');
});

test('trace: a [property] AC passes from an AC-named property test and is marked as generated-input evidence', () => {
  const rows = matrix(SPEC, [{ name: 'property: sort never loses elements (AC-1)', pass: true }]);
  const r1 = rows.find((r) => r.ac === 'AC-1')!;
  assert.equal(r1.result, 'PASS');
  assert.equal((r1 as any).property, true);
  assert.match(render(rows), /PASS \(property\)/);
  const none = matrix(SPEC, []).find((r) => r.ac === 'AC-1')!;
  assert.equal(none.result, 'NO TEST'); // never a silent pass
});

test('plan lint: a planned [property] AC requires the properties sensor in sensors.required', () => {
  const tasks = [T('t1', ['AC-1', 'AC-2'])];
  const without = lintPlan(tasks, { protectedGlobs: [], spec: SPEC, requiredSensors: ['secrets'] });
  assert.ok(without.some((e) => /AC-1.*\[property\].*add "properties" to sensors\.required/.test(e)), without.join('; '));
  const withS = lintPlan(tasks, { protectedGlobs: [], spec: SPEC, requiredSensors: ['secrets', 'properties'] });
  assert.ok(!withS.some((e) => /AC-1/.test(e)), withS.join('; '));
});

test('guard: propertyWeakened matches protected property evidence paths', () => {
  assert.equal(propertyWeakened(['src/a.ts', 'tests/sort.test.ts'], ['tests/properties/**']), null);
  assert.equal(propertyWeakened(['tests/properties/sort.prop.test.ts'], ['tests/properties/**']), 'tests/properties/sort.prop.test.ts');
});

test('guard: the generator may create property evidence on attempt 1 but not weaken it from attempt 2', () => {
  const d = tmp();
  put(d, 'daylight.yaml', MIN_YAML + 'guard:\n  property_globs:\n    - "tests/properties/**"\n');
  const p = (file: string) => ({ tool_name: 'Edit', cwd: d, agent_type: 'daylight:generator', tool_input: { file_path: join(d, file) } });
  const prev = process.env.DAYLIGHT_ATTEMPT;
  process.env.DAYLIGHT_ATTEMPT = '1';
  assert.equal(protectedHit(p('tests/properties/sort.prop.test.ts'), d), null);
  process.env.DAYLIGHT_ATTEMPT = '2';
  assert.equal(protectedHit(p('tests/properties/sort.prop.test.ts'), d), 'tests/properties/sort.prop.test.ts');
  assert.equal(protectedHit(p('src/a.ts'), d), null);
  if (prev === undefined) delete process.env.DAYLIGHT_ATTEMPT; else process.env.DAYLIGHT_ATTEMPT = prev;
});

test('loop: an attempt that weakens property evidence from attempt 2 is a recorded computational failure', () => {
  const d = tmp();
  put(d, 'daylight.yaml', MIN_YAML + 'retries:\n  task: 1\nguard:\n  property_globs:\n    - "tests/properties/**"\n');
  put(d, 'spec.md', SPEC);
  put(d, 'README.md', 'x');
  spawnSync('bash', ['-c', 'git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -qm init'], { cwd: d });
  const plan = put(d, 'plan.json', JSON.stringify({ tasks: [T('t1', ['AC-1'], { tdd: false })] }));
  const evalJson = (v: string, fb: string) => JSON.stringify({ result: JSON.stringify({ verdict: v, criteria: [{ id: 'c1', result: v, cite: 'src/a.ts:1' }], feedback: fb }), usage: { input_tokens: 5, output_tokens: 5 } });
  const stub = put(d, '../stub-pw-' + Math.random().toString(36).slice(2), '#!/bin/bash\n' +
    'if [[ "$*" == *daylight:evaluator* ]]; then\n' +
    '  if [[ -f "$STUB_CNT" ]]; then echo ' + JSON.stringify(evalJson('pass', '')) + ';\n' +
    '  else touch "$STUB_CNT"; echo ' + JSON.stringify(evalJson('fail', 'fix src/a.ts')) + '; fi\n' +
    'else\n' +
    '  if [[ "${DAYLIGHT_ATTEMPT:-1}" == "1" ]]; then mkdir -p src tests/properties; echo x > src/a.ts; echo t > tests/properties/p.prop.test.ts;\n' +
    '  else echo y >> tests/properties/p.prop.test.ts; fi\n' +
    '  echo \'{"result":"done","usage":{"input_tokens":10,"output_tokens":5}}\'\n' +
    'fi');
  spawnSync('chmod', ['+x', stub]);
  const r = cli(['inner', 'run', '--plan', plan, '--spec', d + '/spec.md'], { cwd: d, env: { DAYLIGHT_CLAUDE: stub, DAYLIGHT_RUN: 'r1', STUB_CNT: d + '/.stub-cnt' } });
  if (r.code !== 0) throw new Error('inner run failed: ' + r.err.slice(-600));
  const evs = events(d).map((e: any) => e.kind);
  assert.ok(evs.includes('x_property_weakened'), 'expected x_property_weakened in ' + JSON.stringify(evs));
  const v = events(d).find((e: any) => e.kind === 'verdict' && (e as any).computational?.length);
  assert.ok(v, 'a verdict must carry the computational weakening failure');
  const esc = readFileSync(join(d, '.daylight/escalations/t1.md'), 'utf8');
  assert.match(esc, /property evidence|generator/);
});

test('evaluator rubric carries the patch-penalty rule: narrowing must cite which inputs change and how few', () => {
  const rubric = readFileSync(join(PLUGIN, 'skills/evaluator-rubric/SKILL.md'), 'utf8');
  assert.match(rubric, /which inputs change/i);
  assert.match(rubric, /how few/i);
});
