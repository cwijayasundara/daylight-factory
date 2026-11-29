// Reuses: the audit JSONL only (x_usage, x_context, tool_pre, x_task_end, degraded_evaluator). Res shape follows sensors.ts; pure scans, no config, no network.
// Spike D (cost decomposition) and spike E (efficiency anti-patterns), from Uber's "Running a Software Factory Efficiently at Uber Scale":
// attribute every dollar to a phase × role × model cell with nothing left unexplained, and flag waste patterns with a remediation each.
import { readEvents } from './lib/events.ts';

interface Res { name: string; ok: boolean; messages: string[] }

export interface Cell { phase: string; role: string; model: string; calls: number; inTok: number; outTok: number; cacheRead: number; cacheWrite: number; cost: number }

/** Every x_usage event lands in exactly one phase × role × model cell. cost_usd missing (crashed/stubbed call) counts as unpriced — the unexplained residual. */
export function costCells(evs: any[]): { cells: Cell[]; total: number; unpriced: number } {
  const map = new Map<string, Cell>();
  let total = 0, unpriced = 0;
  for (const e of evs) {
    if (e.kind !== 'x_usage') continue;
    const phase = String(e.phase ?? 'session'), role = String(e.role ?? 'run'), model = String(e.model ?? 'unknown');
    const k = phase + '|' + role + '|' + model;
    const c = map.get(k) ?? { phase, role, model, calls: 0, inTok: 0, outTok: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    c.calls++;
    const u = e.usage ?? {};
    c.inTok += u.input_tokens ?? 0; c.outTok += u.output_tokens ?? 0;
    c.cacheRead += u.cache_read_input_tokens ?? 0; c.cacheWrite += u.cache_creation_input_tokens ?? 0;
    if (typeof e.cost_usd === 'number' && isFinite(e.cost_usd)) { c.cost += e.cost_usd; total += e.cost_usd; } else unpriced++;
    map.set(k, c);
  }
  return { cells: [...map.values()].sort((a, b) => b.cost - a.cost), total, unpriced };
}

export const dominant = (r: ReturnType<typeof costCells>): Cell | null => r.cells[0] ?? null;
export const share = (c: Cell, total: number) => (total ? Math.round((100 * c.cost) / total) + '%' : 'n/a');

export interface Finding { pattern: string; detail: string; fix: string }
const cap3 = (a: string[]) => a.slice(0, 3).join('; ');

/** Deterministic ledger scan: only clear-cut waste, one finding per pattern, nothing speculative. Human gate waits are not idle waste. */
export function scan(evs: any[]): Finding[] {
  const F: Finding[] = [];
  const ob = evs.filter((e) => e.kind === 'x_context' && e.over_budget);
  if (ob.length) F.push({ pattern: 'over_budget_prompt', detail: ob.length + ' generator prompt(s) over the context budget: ' + cap3(ob.map((e) => e.task + ' attempt ' + e.attempt + ' ~' + e.tokens + ' tok > ' + e.budget)), fix: 'shrink what is passed (task contract, diff cap, rubric); raise the budget only with a measured cause' });
  const counts = new Map<string, number>();
  for (const e of evs) if (e.kind === 'tool_pre' && e.summary?.input != null) { const k = e.tool + ' ' + e.summary.input; counts.set(k, (counts.get(k) ?? 0) + 1); }
  const rep = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (rep && rep[1] >= 3) F.push({ pattern: 'repeated_tool_calls', detail: 'the identical tool call was made ' + rep[1] + 'x: ' + String(rep[0]).slice(0, 160), fix: 'an ungrounded agent searches by retrying: put the answer (path, name, command) into the task contract or conventions' });
  const churn = evs.filter((e) => e.kind === 'x_task_end' && e.status === 'escalated' && (e.attempts ?? 0) >= 3);
  if (churn.length) F.push({ pattern: 'attempt_churn', detail: cap3(churn.map((e) => e.task + ' burned ' + e.attempts + ' attempts then escalated')), fix: 'each attempt is a full generator+evaluator round: split the task\'s ACs (plan lint) or fix the recurring failure class once, in the harness' });
  const cold = evs.filter((e) => e.kind === 'x_usage' && (e.usage?.cache_creation_input_tokens ?? 0) >= 20000 && !(e.usage?.cache_read_input_tokens > 0));
  if (cold.length) F.push({ pattern: 'cold_cache', detail: cold.length + ' call(s) wrote a full-price prefix cache with zero cache reads: ' + cap3(cold.map((e) => (e.phase ?? 'session') + '/' + (e.role ?? 'run') + ' ' + (e.usage?.cache_creation_input_tokens ?? 0) + ' tok')), fix: 'keep the prompt prefix stable within a phase (a changed context busts the cache) and batch sequential tasks into one session where possible' });
  const gated = (e: any) => e.kind === 'gate' || e.kind === 'x_escalation';
  const sorted = [...evs].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  let worst: { gap: number; a: any; b: any } | null = null;
  for (let i = 1; i < sorted.length; i++) { if (gated(sorted[i - 1]) || gated(sorted[i])) continue; const gap = Date.parse(sorted[i].ts) - Date.parse(sorted[i - 1].ts); if (!worst || gap > worst.gap) worst = { gap, a: sorted[i - 1], b: sorted[i] }; }
  if (worst && worst.gap > 5 * 60_000) F.push({ pattern: 'idle_gap', detail: 'the run sat idle ' + Math.round(worst.gap / 60_000) + ' min between ' + worst.a.kind + ' and ' + worst.b.kind + ' (human gate waits excluded)', fix: 'idle minutes expire the prompt cache and stretch wall-clock: run unattended stretches back-to-back' });
  const deg = evs.filter((e) => e.kind === 'degraded_evaluator');
  if (deg.length) F.push({ pattern: 'degraded_evaluator', detail: cap3(deg.map((e) => e.task + ' fell back to ' + e.to)), fix: 'the fallback graded the work: expect weaker verdicts and rerun the task when capacity returns' });
  return F;
}

export const efficiencyCheck = (file: string): Res => {
  const f = scan(readEvents(file));
  return { name: 'efficiency', ok: !f.length, messages: f.map((x) => x.pattern + ': ' + x.detail + ' -> ' + x.fix) };
};
