// Reuses: daylight's own inner-loop and sensors commands (run as child processes), claude -p cost JSON. Glue: side-by-side cost vs quality table.
import { cpSync, mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { load } from './metrics.ts';
import { auditFile } from './lib/events.ts';

const CLI = join(dirname(fileURLToPath(import.meta.url)), 'cli.ts');

export interface ReplayRow { case: string; config: string; cost: number; sensors: boolean; verdict: string; passed: boolean }
export interface ParetoPoint { config: string; cases: number; passed: number; passRate: number; totalCost: number; costPerPass: number | null; pareto: boolean }

/** Aggregate replay rows by config and mark the Pareto frontier (higher pass rate, lower cost). */
export function pareto(rows: ReplayRow[]): ParetoPoint[] {
  const by = new Map<string, ReplayRow[]>();
  for (const r of rows) { const a = by.get(r.config) ?? []; a.push(r); by.set(r.config, a); }
  const pts: ParetoPoint[] = [...by.entries()].map(([config, rs]) => {
    const cases = rs.length, passed = rs.filter((r) => r.passed).length, totalCost = rs.reduce((s, r) => s + r.cost, 0);
    return { config, cases, passed, passRate: cases ? passed / cases : 0, totalCost, costPerPass: passed ? totalCost / passed : null, pareto: true };
  });
  for (const p of pts) p.pareto = !pts.some((o) => o !== p && o.totalCost <= p.totalCost && o.passRate >= p.passRate && (o.totalCost < p.totalCost || o.passRate > p.passRate));
  return pts.sort((a, b) => b.passRate - a.passRate || a.totalCost - b.totalCost);
}

export function formatPareto(pts: ParetoPoint[]): string {
  const fmt = (p: ParetoPoint) => '| ' + p.config + ' | ' + p.passed + '/' + p.cases + ' (' + Math.round(p.passRate * 100) + '%) | $' + p.totalCost.toFixed(4) + ' | ' + (p.costPerPass === null ? '—' : '$' + p.costPerPass.toFixed(4)) + ' | ' + (p.pareto ? 'yes' : 'no') + ' |';
  return '| config | pass rate | total cost | cost/pass | pareto |\n|---|---|---|---|---|\n' + pts.map(fmt).join('\n') + '\n';
}

export function replay(casesDir: string, n: number, configs: string[]): string {
  const rows: ReplayRow[] = [];
  for (const c of readdirSync(casesDir).sort().slice(0, n)) for (const cfg of configs) {
    const copy = mkdtempSync(join(tmpdir(), 'replay-')); cpSync(join(casesDir, c), copy, { recursive: true });
    const env = { ...process.env, DAYLIGHT_RUN: 'replay-' + c };
    const args = [CLI, 'inner', 'run', '--plan', join(copy, 'plan.json'), '--config', cfg];
    if (existsSync(join(copy, 'spec.md'))) args.push('--spec', join(copy, 'spec.md'));
    const inner = spawnSync('node', args, { cwd: copy, env, encoding: 'utf8' });
    const sensors = spawnSync('node', [CLI, 'sensors', 'run', '--config', cfg], { cwd: copy, env, encoding: 'utf8' });
    const f = auditFile(copy, 'replay-' + c), evs = existsSync(f) ? load(f) : [];
    const cost = evs.filter((e) => e.kind === 'x_usage').reduce((s, e) => s + (e.cost_usd ?? 0), 0);
    const verdicts = evs.filter((e) => e.kind === 'verdict'), last = verdicts[verdicts.length - 1];
    const verdict = last?.verdict ?? (inner.status === 0 ? 'n/a' : 'error');
    const sensOk = sensors.status === 0;
    rows.push({ case: c, config: basename(cfg), cost, sensors: sensOk, verdict, passed: sensOk && verdict === 'pass' });
  }
  const perCase = '| case | config | cost | sensors | verdict |\n|---|---|---|---|---|\n' +
    rows.map((r) => '| ' + r.case + ' | ' + r.config + ' | $' + r.cost.toFixed(4) + ' | ' + (r.sensors ? 'pass' : 'FAIL') + ' | ' + r.verdict + ' |').join('\n') + '\n';
  return rows.length ? perCase + '\n' + formatPareto(pareto(rows)) : perCase;
}
