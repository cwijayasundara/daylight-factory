import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, put, cli } from './helpers.ts';
import { composeError, hostPorts } from '../src/compose.ts';
import { verifyDelivery } from '../src/delivery.ts';
import { classifyFailure } from '../src/contract.ts';

const BUILD_LOG = Array.from({ length: 60 }, (_, i) => '#' + i + ' [build] step ' + i + ' DONE 0.0s').join('\n') + '\n';
const DAEMON = 'Error response from daemon: failed to set up container networking: Bind for 0.0.0.0:8080 failed: port is already allocated';

test('composeError keeps the daemon error even when the build log is long and printed after it', () => {
  const m = composeError(BUILD_LOG, ' Container x Starting\n' + DAEMON + '\n');
  assert.match(m, /port is already allocated/);
  assert.ok(m.length <= 1200);
});
test('composeError falls back to the end of stderr when no line looks like an error', () => {
  assert.match(composeError('', 'a\nlast line\n'), /last line/);
});
test('hostPorts reads short and long port syntax and skips container-only ports', () => {
  const y = 'services:\n  a:\n    ports:\n      - "127.0.0.1:8080:8080"\n      - "9000:9000"\n      - "7000"\n  b:\n    ports:\n      - { target: 80, published: 18080 }\n';
  assert.deepEqual(hostPorts(y).sort(), [18080, 8080, 9000]);
  assert.deepEqual(hostPorts('services: {}\n'), []);
});

// A docker stub: "ps" reports the given holder; "compose ... up" prints a build log and optionally the daemon error.
function stub(d: string, holder: string, upFails = false) {
  const log = join(d, '../dk-log-' + Math.random().toString(36).slice(2));
  const p = put(d, '../dk-' + Math.random().toString(36).slice(2),
    '#!/bin/bash\necho "$*" >> ' + log + '\n' +
    'if [[ "$1" == "ps" ]]; then printf "%b" ' + JSON.stringify(holder) + '; exit 0; fi\n' +
    (upFails ? 'if [[ "$*" == *" up "* ]]; then for i in $(seq 1 80); do echo "#$i [build] exporting layer sha256:abcdef DONE 0.0s"; done; echo "' + DAEMON + '" >&2; exit 1; fi\n' : '') + 'exit 0\n');
  chmodSync(p, 0o755);
  return { p, args: () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []) };
}
const cfg = { deploy: { target: 'local', compose_file: 'docker-compose.yml', smoke_command: 'true' } };
const COMPOSE = 'services:\n  app:\n    build: .\n    ports:\n      - "127.0.0.1:8080:8080"\n';

test('verifyDelivery: a host port held by another project fails BEFORE up, names the container, and is an environment failure', async () => {
  const d = tmp(); put(d, 'docker-compose.yml', COMPOSE);
  const s = stub(d, 'run-greenfield5-notes-api-1\\t/elsewhere/run-greenfield5\\n');
  process.env.DAYLIGHT_DOCKER = s.p;
  try {
    const r = await verifyDelivery(d, cfg);
    assert.equal(r.ok, false);
    assert.match(r.msg, /8080/); assert.match(r.msg, /run-greenfield5-notes-api-1/);
    assert.ok(!s.args().some((a) => / up /.test(' ' + a + ' ')), 'never calls up');
    assert.equal(classifyFailure({ messages: ['delivery check failed: ' + r.msg], editable: [] }).cls, 'environment');
  } finally { delete process.env.DAYLIGHT_DOCKER; }
});
test('verifyDelivery: a container of this same compose project on the port is not a conflict', async () => {
  const d = tmp(); put(d, 'docker-compose.yml', COMPOSE);
  const s = stub(d, 'me-app-1\\t' + d + '\\n');
  process.env.DAYLIGHT_DOCKER = s.p;
  try { assert.equal((await verifyDelivery(d, cfg)).ok, true); } finally { delete process.env.DAYLIGHT_DOCKER; }
});
test('verifyDelivery: a failing up reports the daemon error, not the tail of the build log', async () => {
  const d = tmp(); put(d, 'docker-compose.yml', COMPOSE);
  const s = stub(d, '', true);
  process.env.DAYLIGHT_DOCKER = s.p;
  try { const r = await verifyDelivery(d, cfg); assert.equal(r.ok, false); assert.match(r.msg, /port is already allocated/); } finally { delete process.env.DAYLIGHT_DOCKER; }
});
test('deploy: a host port held by another project fails before up and names the holder', () => {
  const d = tmp();
  put(d, 'daylight.yaml', 'gates:\n  design: { approver: agent }\n  pr: { approver: agent }\ndeploy:\n  target: local\n  smoke_command: "true"\n');
  put(d, 'docker-compose.yml', COMPOSE);
  spawnSync('bash', ['-c', 'git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -qm init'], { cwd: d });
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: d, encoding: 'utf8' }).stdout.trim();
  const s = stub(d, 'other-app-1\\t/elsewhere\\n');
  const env = { DAYLIGHT_RUN: 'r1', DAYLIGHT_DOCKER: s.p };
  cli(['gate', 'decide', 'pr', '--decision', 'approve', '--source', 'agent', '--head', head], { cwd: d, env });
  const r = cli(['deploy', '--head', head], { cwd: d, env });
  assert.notEqual(r.code, 0); assert.match(r.err + r.out, /other-app-1/);
  assert.ok(!s.args().some((a) => / up /.test(' ' + a + ' ')));
});
