import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, put, cli, MIN_YAML } from './helpers.ts';
import { append, readEvents, validateLog, verify } from '../src/lib/events.ts';
import { load } from '../src/metrics.ts';

// The shape that broke run adhoc-2026-11-28-r2 (event e176): a .env.example write whose key has an empty value followed by escaped newlines and quotes.
const ENV_EXAMPLE = '# names only\nOPENAI_API_KEY=\nTAVILY_API_KEY=\nSERPER_API_KEY=abcdef123456\napi_key: "s3cr3tvalue"\n';

test('append: redacting a secret inside a logged string keeps the line valid JSON and the hash chain intact', () => {
  const f = join(tmp(), '.daylight/audit/r1.jsonl');
  append(f, { kind: 'tool_pre', tool: 'Write', summary: { input: JSON.stringify({ file_path: '.env.example', content: ENV_EXAMPLE }) } }, 'r1');
  append(f, { kind: 'phase', name: 'x' }, 'r1');
  const lines = readFileSync(f, 'utf8').trim().split('\n');
  for (const l of lines) assert.doesNotThrow(() => JSON.parse(l), l);
  const text = lines[0];
  assert.doesNotMatch(text, /abcdef123456|s3cr3tvalue/);
  assert.match(text, /REDACTED/);
  assert.deepEqual(verify(f), []);
});

test('readEvents skips a malformed line instead of throwing; metrics.load and validateLog survive it', () => {
  const f = join(tmp(), '.daylight/audit/r1.jsonl');
  append(f, { kind: 'phase', name: 'a' }, 'r1');
  appendFileSync(f, '{"id":"e2","kind":"tool_pre","x":"broken"}"}\n');
  append(f, { kind: 'phase', name: 'b' }, 'r1');
  assert.deepEqual(readEvents(f).map((e) => e.name), ['a', 'b']);
  assert.doesNotThrow(() => load(f));
  assert.ok(validateLog(f).some((m) => /line 2: not JSON/.test(m)));
});

test('trace still prints its matrix when the audit log holds a malformed line', () => {
  const d = tmp();
  put(d, 'daylight.yaml', MIN_YAML);
  const spec = put(d, 'spec.md', '- **AC-1** [test] works\n');
  put(d, '.daylight/audit/r1.jsonl', '{"id":"e1","kind":"tool_pre","x":"broken"}"}\n');
  const r = cli(['trace', '--spec', spec, '--cmd', "echo 'ok 1 - AC-1 works'"], { cwd: d, env: { DAYLIGHT_RUN: 'r1' } });
  assert.equal(r.code, 0, r.err + r.out);
  assert.match(r.out, /AC-1 .*PASS/);
});
