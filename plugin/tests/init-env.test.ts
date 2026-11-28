import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, put, cli } from './helpers.ts';

test('daylight init: the scaffolded .gitignore keeps .env files out of git but allows .env.example', () => {
  const d = tmp();
  put(d, '.env', 'OPENAI_API_KEY=x\n'); put(d, '.env.example', 'OPENAI_API_KEY=\n');
  spawnSync('git', ['init', '-q'], { cwd: d });
  const r = cli(['init', '--stack', 'python', '--gates', '0'], { cwd: d });
  assert.equal(r.code, 0, r.err + r.out);
  const ignored = (f: string) => spawnSync('git', ['check-ignore', '-q', f], { cwd: d }).status === 0;
  assert.ok(ignored('.env'), readFileSync(join(d, '.gitignore'), 'utf8'));
  assert.ok(ignored('.env.local'));
  assert.ok(!ignored('.env.example'));
});
