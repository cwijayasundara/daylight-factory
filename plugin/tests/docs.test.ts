import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, put, cli, MIN_YAML } from './helpers.ts';
import { docsCheck, envReads, markDocsTask, docsInstruction, DOC_FILES } from '../src/docs.ts';
import { resolveConfig, validate } from '../src/config.ts';

const README = '# app\n\n## Prerequisites\n- uv\n\n## Setup\ncp .env_template .env\n\n## Configuration\n| FOO | the foo |\n| BAR | the bar |\n\n## Run\nuv run app\n\n## Test\nuv run pytest\n\n## Deploy\ndocker compose up -d\n';
const ARCH = '# Architecture\n\n## Overview\nx\n\n## Components\n- server: http\n- store: data\n\n## Data flow\nx\n\n## Configuration\nx\n\n## Deployment\nx\n\n## Decisions\nx\n';
const good = () => {
  const d = tmp();
  put(d, 'src/app/server.py', 'import os\nPORT = os.environ.get("FOO")\n');
  put(d, 'src/app/store.ts', 'export const b = process.env.BAR;\n');
  put(d, 'src/app/__init__.py', '');
  put(d, 'Dockerfile', 'FROM python:3.14-slim\n');
  put(d, 'README.md', README); put(d, 'ARCHITECTURE.md', ARCH);
  put(d, '.env_template', '# the foo (required)\nFOO=\n# the bar\nBAR=\n');
  return d;
};

test('docs: an app with no README, ARCHITECTURE.md or .env_template fails and names all three', () => {
  const r = docsCheck(tmp());
  assert.equal(r.ok, false);
  for (const f of DOC_FILES) assert.ok(r.messages.some((m) => m.startsWith(f + ' is missing')), f);
});
test('docs: a complete set passes', () => {
  const r = docsCheck(good());
  assert.deepEqual(r.messages, []); assert.equal(r.ok, true);
});
test('docs: .env_template must be blank: a value is cited by line', () => {
  const d = good(); put(d, '.env_template', 'FOO=\nBAR=sk-real\n');
  assert.ok(docsCheck(d).messages.some((m) => m.startsWith('.env_template:2 ') && /blank/.test(m)));
});
test('docs: every variable the code or compose file reads must be in .env_template', () => {
  const d = good();
  put(d, 'scripts/x.py', 'import os\nos.getenv("BAZ")\nos.environ["QUX"]\n');
  put(d, 'docker-compose.yml', 'services:\n  a:\n    user: "${APP_UID:-1}"\n');
  assert.deepEqual(envReads(d), ['APP_UID', 'BAR', 'BAZ', 'FOO', 'QUX']);
  const m = docsCheck(d).messages.join('\n');
  for (const v of ['BAZ', 'QUX', 'APP_UID']) assert.match(m, new RegExp('\\.env_template: ' + v + ' '));
});
test('docs: README needs the run sections, a deploy section when there is a Dockerfile, and every template variable', () => {
  const d = good(); put(d, 'README.md', '# app\n\n## Run\nuv run app\n');
  const m = docsCheck(d).messages.join('\n');
  for (const s of ['Prerequisites', 'Setup', 'Test', 'Deploy']) assert.match(m, new RegExp('README.md: no "' + s));
  assert.match(m, /README.md: does not mention \.env_template/);
  assert.match(m, /README.md: variable FOO /);
});
test('docs: common heading wording counts ("1. Configure" is a setup section, "Requirements" lists prerequisites)', () => {
  const d = good(); put(d, 'README.md', README.replace('## Prerequisites', '## Requirements').replace('## Setup', '## 1. Configure'));
  assert.deepEqual(docsCheck(d).messages, []);
});
test('docs: ARCHITECTURE.md needs its sections and must cover every source module', () => {
  const d = good(); put(d, 'src/app/ledger.py', 'x = 1\n'); put(d, 'ARCHITECTURE.md', '# A\n\n## Overview\nserver store\n');
  const m = docsCheck(d).messages.join('\n');
  for (const s of ['Components', 'Data flow', 'Configuration', 'Deployment', 'Decisions']) assert.match(m, new RegExp('ARCHITECTURE.md: no "' + s));
  assert.match(m, /ARCHITECTURE.md: module ledger \(src\/app\/ledger.py\) is not described/);
  assert.doesNotMatch(m, /module __init__/);
});
test('docs: the last task of the plan owns the docs (paths added, idempotent)', () => {
  const d = tmp(), f = put(d, 'plan.json', JSON.stringify({ tasks: [
    { id: 't1', title: 'a', acs: ['AC-1'], paths: ['src/'], deps: [] },
    { id: 't3', title: 'deliver', acs: ['AC-3'], paths: ['Dockerfile'], deps: ['t1', 't2'] },
    { id: 't2', title: 'b', acs: ['AC-2'], paths: ['src/'], deps: ['t1'] },
  ] }));
  markDocsTask(f); markDocsTask(f);
  const t = JSON.parse(readFileSync(f, 'utf8')).tasks;
  assert.equal(t.find((x: any) => x.docs)?.id, 't3');
  assert.equal(t.filter((x: any) => x.docs).length, 1);
  assert.deepEqual(t[1].paths, ['Dockerfile', ...DOC_FILES]);
});
test('docs: with parallel final tasks, the docs owner waits for the others so it sees every module', () => {
  const d = tmp(), f = put(d, 'plan.json', JSON.stringify({ tasks: [
    { id: 't1', title: 'a', acs: ['AC-1'], paths: ['src/a/'], deps: [] },
    { id: 't2', title: 'b', acs: ['AC-2'], paths: ['src/b/'], deps: [] },
  ] }));
  const t = markDocsTask(f);
  assert.deepEqual([t[1].docs, t[1].deps], [true, ['t1']]);
});
test('docs: the generator instruction names the three files and the blank-value rule', () => {
  const s = docsInstruction();
  for (const f of DOC_FILES) assert.ok(s.includes(f), f);
  assert.match(s, /blank/);
});
test('docs: required by default; daylight.yaml may turn it off', () => {
  const d = tmp(); put(d, 'daylight.yaml', MIN_YAML);
  assert.equal(resolveConfig(d).docs.required, true);
  assert.deepEqual(validate({ docs: { required: false } }).filter((e) => /docs/.test(e)), []);
});
test('docs: daylight sensors run --only docs runs the check from the CLI', () => {
  const d = tmp(); put(d, 'daylight.yaml', MIN_YAML);
  const r = cli(['sensors', 'run', '--only', 'docs'], { cwd: d, env: { DAYLIGHT_RUN: 'r1' } });
  assert.notEqual(r.code, 0); assert.match(r.out + r.err, /README.md is missing/);
});
