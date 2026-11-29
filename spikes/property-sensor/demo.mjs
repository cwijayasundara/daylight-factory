// Reuses: node:test CLI exit codes as the sensor signal (the way sensors.ts runs configured commands).
// Custom: a one-screen summary of the fixture's static result — the spike's "before the model runs" evidence.
import { spawnSync } from 'node:child_process';

const run = (f) => {
  const r = spawnSync('node', ['--test', f], { encoding: 'utf8' });
  const out = r.stdout + r.stderr;
  const pass = /ℹ pass (\d+)/.exec(out)?.[1] ?? '?';
  const fail = /ℹ fail (\d+)/.exec(out)?.[1] ?? '?';
  return { out, pass, fail, ok: r.status === 0 };
};

const ex = run('tests/example.test.ts');
const pr = run('tests/properties.test.ts');
const bugs = [...new Set([...pr.out.matchAll(/✖ (property: .+?) \(/g)].map((m) => m[1]))];
const cex = [...new Set([...pr.out.matchAll(/ {2}Counterexample: (.+)/g)].map((m) => m[1].trim()))];

console.log('Spike A fixture: five seeded silent bugs in src/bugs.ts\n');
console.log(`V1 example suite : ${ex.pass}/${Number(ex.pass) + Number(ex.fail)} pass${ex.ok ? '' : ''} — blind to all ${cex.length} bugs (this is what a [test]-only AC proves)`);
console.log(`V2 property suite: ${pr.fail} failures — each names a bug with a shrunk counterexample:\n`);
bugs.forEach((b, i) => console.log(`  ✖ ${b.replace('property: ', '')}\n      counterexample: ${cex[i] ?? '(see output above)'}`));
console.log('\nArm experiment: see README.md (run.mjs measures attempts-to-green per feedback style).');
