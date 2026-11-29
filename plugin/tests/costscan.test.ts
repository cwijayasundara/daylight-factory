import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, events, tmp, put, PLUGIN } from './helpers.ts';

// Spikes D (cost decomposition) and E (efficiency anti-patterns), from Uber's "Running a Software Factory Efficiently at Uber Scale".
const env = { DAYLIGHT_RUN: 'r1' };
const emit = (d: string, kind: string, data: object, t?: string) => cli(['audit', 'emit', '--kind', kind, '--data', JSON.stringify(t ? { ...data, ts: t } : data)], { cwd: d, env });
const usage = (over: Record<string, number>) => ({ input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...over });

test('D: every x_usage lands in one phase x role x model cell; unpriced events are the residual; cells sort by cost', () => {
  const d = tmp();
  emit(d, 'x_usage', { phase: 'inner', task: 't1', role: 'evaluator', model: 'claude-opus-5-5', usage: usage({ input_tokens: 100, output_tokens: 40 }), cost_usd: 0.6 });
  emit(d, 'x_usage', { phase: 'inner', task: 't1', role: 'generator', model: 'claude-sonnet-5-5', usage: usage({ input_tokens: 50 }), cost_usd: 0.3 });
  emit(d, 'x_usage', { phase: 'inner', task: 't1', role: 'generator', model: 'claude-sonnet-5-5', usage: usage({ input_tokens: 50 }), cost_usd: 0.3 });
  emit(d, 'x_usage', { phase: 'design', model: 'claude-opus-5-5', usage: null, cost_usd: null }); // crashed call: unpriced
  const r = cli(['efficiency', 'r1', '--json'], { cwd: d, env });
  assert.equal(r.code, 0, r.err);
  const j = JSON.parse(r.out);
  assert.ok(Math.abs(j.total_cost - 1.2) < 1e-9, String(j.total_cost));
  assert.equal(j.unpriced, 1);
  assert.equal(j.cells.length, 3); // the unpriced call still forms a cell (design/run), it just carries $0
  assert.equal(j.cells[0].phase + '/' + j.cells[0].role + '/' + j.cells[0].model, 'inner/evaluator/claude-opus-5-5'); // dominant first
  assert.equal(j.cells[0].cost, 0.6);
  assert.equal(j.cells[1].calls, 2);
  assert.equal(j.cells[1].inTok, 100);
});

test('D: the report renders the decomposition, the dominant term and the residual note', () => {
  const d = tmp();
  emit(d, 'x_usage', { phase: 'inner', task: 't1', role: 'evaluator', model: 'claude-opus-5-5', usage: usage({ input_tokens: 100, output_tokens: 40, cache_read_input_tokens: 500 }), cost_usd: 0.6 });
  emit(d, 'x_usage', { phase: 'design', model: 'claude-opus-5-5', usage: null, cost_usd: null });
  const out = join(d, 'r.html'); cli(['report', 'r1', '--out', out], { cwd: d, env });
  const html = readFileSync(out, 'utf8');
  for (const s of ['Cost decomposition', 'inner', 'evaluator', 'claude-opus-5-5', '$0.6000', '100%', 'dominant', '1</b> x_usage event(s) carry no cost']) assert.ok(html.includes(s), s);
});

test('E: the scan flags over-budget prompts, repeated identical calls, attempt churn, cold caches, idle gaps and degraded evaluators, each with a fix', () => {
  const d = tmp();
  emit(d, 'x_context', { phase: 'inner', task: 't1', attempt: 2, role: 'generator', tokens: 14000, budget: 12000, over_budget: true });
  const same = { tool: 'Read', summary: { input: '{"file_path":"src/a.ts"}' } };
  for (let i = 0; i < 3; i++) emit(d, 'tool_pre', same);
  emit(d, 'x_task_end', { phase: 'inner', task: 't2', status: 'escalated', attempts: 3 });
  emit(d, 'x_usage', { phase: 'inner', task: 't3', role: 'generator', model: 'm', usage: usage({ input_tokens: 5, cache_creation_input_tokens: 30000 }), cost_usd: 0.1 });
  emit(d, 'x_stop', {}, '2026-01-01T00:00:00.000Z');
  emit(d, 'x_stop', {}, '2026-01-01T00:09:00.000Z'); // 9 idle minutes
  emit(d, 'degraded_evaluator', { phase: 'inner', task: 't4', from: 'claude-opus-5-5', to: 'claude-sonnet-5-5', reason: 'usage limit' });
  const r = cli(['efficiency', 'r1'], { cwd: d, env });
  assert.equal(r.code, 0, r.err);
  for (const p of ['over_budget_prompt', 'repeated_tool_calls', 'attempt_churn', 'cold_cache', 'idle_gap', 'degraded_evaluator']) assert.ok(r.out.includes(p), p);
  assert.ok(r.out.includes('fix: '));
});

test('E: clean ledger scans empty; gate waits are not idle waste; --strict fails on findings only', () => {
  const d = tmp();
  emit(d, 'x_usage', { phase: 'judge', model: 'claude-opus-5-5', usage: usage({ input_tokens: 5 }), cost_usd: 0.01 }, '2026-01-01T00:00:00.000Z');
  assert.match(cli(['efficiency', 'r1'], { cwd: d, env }).out, /findings: none/);
  emit(d, 'gate', { phase: 'design', gate: 'design', decision: 'approve', source: 'human' }, '2026-01-01T00:03:00.000Z');
  emit(d, 'x_stop', {}, '2026-01-01T01:00:00.000Z'); // 57 min on the human gate: excluded
  assert.match(cli(['efficiency', 'r1'], { cwd: d, env }).out, /findings: none/);
  emit(d, 'x_context', { phase: 'inner', task: 't1', attempt: 1, role: 'generator', tokens: 99999, budget: 12000, over_budget: true }, '2026-01-01T01:01:00.000Z');
  assert.equal(cli(['efficiency', 'r1', '--strict'], { cwd: d, env }).code, 1);
  const clean = tmp();
  emit(clean, 'x_usage', { phase: 'judge', model: 'claude-opus-5-5', usage: usage({ input_tokens: 5 }), cost_usd: 0.01 }, '2026-01-01T00:00:00.000Z');
  assert.equal(cli(['efficiency', 'r1', '--strict'], { cwd: clean, env }).code, 0);
});

test('E: efficiency findings flow into reflect lessons for the dream job', async () => {
  const d = tmp();
  emit(d, 'x_context', { phase: 'inner', task: 't1', attempt: 1, role: 'generator', tokens: 99999, budget: 12000, over_budget: true });
  const { reflect } = await import(join(PLUGIN, 'src/reflect.ts'));
  const L = reflect(d, 'r1');
  const eff = L.filter((l: any) => l.category === 'efficiency');
  assert.ok(eff.length >= 1);
  assert.match(eff[0].summary, /over_budget_prompt/);
  assert.match(eff[0].summary, /-> shrink what is passed/);
  const stored = JSON.parse(readFileSync(join(d, '.daylight/lessons/r1.json'), 'utf8'));
  assert.ok(stored.lessons.some((l: any) => l.category === 'efficiency'));
});
