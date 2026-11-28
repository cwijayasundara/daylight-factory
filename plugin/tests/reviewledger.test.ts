import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { capture } from '../src/review.ts';
import { findingKey, markAddressed, addressedKeys, readLedger } from '../src/reviewledger.ts';
import { gate2 } from '../src/pr-decision.ts';
import { auditFile } from '../src/lib/events.ts';

/** A fake `claude` that counts its invocations in calls.txt and prints a fixed review. */
function fixture(exit = 0) {
  const d = mkdtempSync(join(tmpdir(), 'rl-')), stub = join(d, 'claude.sh');
  writeFileSync(stub, '#!/bin/sh\necho x >> "' + d + '/calls.txt"\necho \'{"result":"No findings."}\'\nexit ' + exit + '\n');
  chmodSync(stub, 0o755);
  const calls = () => (existsSync(join(d, 'calls.txt')) ? readFileSync(join(d, 'calls.txt'), 'utf8').trim().split('\n').length : 0);
  const events = () => (existsSync(auditFile(d)) ? readFileSync(auditFile(d), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  process.env.DAYLIGHT_CLAUDE = stub;
  return { d, calls, events };
}
test.afterEach(() => { delete process.env.DAYLIGHT_CLAUDE; });

test('review ledger: a second capture of the same kind for the same intent does not call the model again', () => {
  const f = fixture();
  assert.equal(capture(f.d, 'code-review', 'medium', 'daylight/run-x').status, 0);
  const again: any = capture(f.d, 'code-review', 'medium', 'daylight/run-x');
  assert.equal(f.calls(), 1);
  assert.equal(again.skipped, true);
  assert.ok(f.events().some((e) => e.kind === 'x_review_skipped' && e.review === 'code-review'));
});
test('review ledger: code-review and security-review are tracked separately, once each', () => {
  const f = fixture();
  capture(f.d, 'code-review', 'medium', 'b'); capture(f.d, 'security-review', 'medium', 'b');
  capture(f.d, 'code-review', 'medium', 'b'); capture(f.d, 'security-review', 'medium', 'b');
  assert.equal(f.calls(), 2);
});
test('review ledger: a different intent (branch) is reviewed afresh', () => {
  const f = fixture();
  capture(f.d, 'code-review', 'medium', 'branch-a'); capture(f.d, 'code-review', 'medium', 'branch-b');
  assert.equal(f.calls(), 2);
});
test('review ledger: force reruns the review and logs it', () => {
  const f = fixture();
  capture(f.d, 'code-review', 'medium', 'b'); capture(f.d, 'code-review', 'medium', 'b', { force: true });
  assert.equal(f.calls(), 2);
});
test('review ledger: a review whose model call failed is not recorded, so a retry is allowed', () => {
  const f = fixture(1);
  capture(f.d, 'code-review', 'medium', 'b'); capture(f.d, 'code-review', 'medium', 'b');
  assert.equal(f.calls(), 2);
  assert.deepEqual(Object.keys(readLedger(f.d).reviews), []);
});
const bug = { file: 'src/a.py', line: 3, repro: 'pytest -k a', summary: 'crash on empty input' };
test('gate2: a blocking finding marked addressed no longer blocks; an unaddressed one still does', () => {
  const ev: any = { matrix: [{ ac: 'AC-1', result: 'PASS' }], sensorsOk: true, scopeErrors: [], judge: 'pass', reviews: { 'code-review': '```json\n' + JSON.stringify([bug]) + '\n```', 'security-review': 'No findings.' } };
  assert.equal(gate2(ev).decision, 'reject');
  assert.equal(gate2({ ...ev, addressed: [findingKey(bug)] }).decision, 'approve');
  assert.equal(gate2({ ...ev, addressed: [findingKey({ ...bug, line: 99 })] }).decision, 'reject');
});
test('review ledger: markAddressed is idempotent and survives re-reading', () => {
  const f = fixture();
  markAddressed(f.d, [bug]); markAddressed(f.d, [bug]);
  assert.deepEqual(addressedKeys(f.d), [findingKey(bug)]);
});
