import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from './helpers.ts';
import { addWorktree, git } from '../src/worktree.ts';
import { append, auditFile } from '../src/lib/events.ts';

function repo() {
  const d = tmp();
  git(d, ['init', '-q', '-b', 'main']); writeFileSync(join(d, 'README.md'), 'init\n'); git(d, ['add', '-A']); git(d, ['commit', '-q', '-m', 'init']);
  return d;
}
const withRun = (run: string, fn: () => void) => { const p = process.env.DAYLIGHT_RUN; process.env.DAYLIGHT_RUN = run; try { fn(); } finally { if (p === undefined) delete process.env.DAYLIGHT_RUN; else process.env.DAYLIGHT_RUN = p; } };
/** an unmerged task branch with one commit of work, as an interrupted run leaves it */
function leaveWork(d: string, run: string) {
  withRun(run, () => {
    const wt = addWorktree(d, 't2'); append(auditFile(d), { kind: 'x_task_start', phase: 'inner', task: 't2', base: wt.base });
    writeFileSync(join(wt.path, 'work.txt'), 'old\n'); git(wt.path, ['add', '-A']); git(wt.path, ['commit', '-q', '-m', 'old run work']);
  });
}

test('addWorktree: an unmerged task branch left by an EARLIER run is reset to HEAD, not reused', () => {
  const d = repo(); leaveWork(d, 'run-old');
  writeFileSync(join(d, 'config.yaml'), 'new baseline\n'); git(d, ['add', '-A']); git(d, ['commit', '-q', '-m', 'baseline moved on']);
  withRun('run-new', () => {
    const wt = addWorktree(d, 't2');
    assert.equal(git(d, ['rev-parse', 'daylight/t2']).stdout.trim(), git(d, ['rev-parse', 'HEAD']).stdout.trim(), 'branch restarted at HEAD');
    assert.ok(!existsSync(join(wt.path, 'work.txt')), 'stale work from the old run is gone');
    assert.ok(existsSync(join(wt.path, 'config.yaml')), 'the current baseline is present');
  });
});
test('addWorktree: an unmerged task branch of the SAME run is kept so the run can resume', () => {
  const d = repo(); leaveWork(d, 'run-same');
  withRun('run-same', () => { const wt = addWorktree(d, 't2'); assert.ok(existsSync(join(wt.path, 'work.txt')), 'work of this run kept'); });
});
