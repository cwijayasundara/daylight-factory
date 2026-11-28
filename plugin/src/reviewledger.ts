// Reuses: the .daylight/reviews artefacts. Glue: a once-per-intent ledger so /code-review and /security-review never run twice on the same PR (ship-style review once, then verify fixes).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

export interface ReviewEntry { kind: string; intent: string; at: string; file: string; level?: string }
export interface Ledger { reviews: Record<string, ReviewEntry>; addressed: string[] }
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const ledgerFile = (cwd: string) => join(cwd, '.daylight/reviews/ledger.json');
export const reviewKey = (intent: string, kind: string) => sha(intent + '\0' + kind).slice(0, 16);
/** Stable identity of a finding, so a fix round can mark it addressed without re-running the review. */
export const findingKey = (f: { file?: string; line?: number | string; summary?: string }) => String(f.file) + ':' + String(f.line) + ':' + sha(String(f.summary ?? '')).slice(0, 8);

export function readLedger(cwd: string): Ledger {
  try { const j = JSON.parse(readFileSync(ledgerFile(cwd), 'utf8')); return { reviews: j.reviews ?? {}, addressed: j.addressed ?? [] }; } catch { return { reviews: {}, addressed: [] }; }
}
function write(cwd: string, l: Ledger) { mkdirSync(join(cwd, '.daylight/reviews'), { recursive: true }); writeFileSync(ledgerFile(cwd), JSON.stringify(l, null, 2)); }

/** The earlier review of this kind for this intent, if its artefact is still on disk. */
export function reviewed(cwd: string, intent: string, kind: string): ReviewEntry | undefined {
  const e = readLedger(cwd).reviews[reviewKey(intent, kind)];
  return e && existsSync(e.file) ? e : undefined;
}
export function recordReview(cwd: string, e: Omit<ReviewEntry, 'at'>) {
  const l = readLedger(cwd); l.reviews[reviewKey(e.intent, e.kind)] = { ...e, at: new Date().toISOString() }; write(cwd, l);
}
export function markAddressed(cwd: string, findings: any[]) {
  const l = readLedger(cwd); l.addressed = [...new Set([...l.addressed, ...findings.map(findingKey)])]; write(cwd, l);
}
export const addressedKeys = (cwd: string) => readLedger(cwd).addressed;
