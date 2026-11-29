// Reuses: the Spike A fixture (spikes/property-sensor/src/bugs.ts) — same five seeded silent bugs.
// This is the experiment fixture for Spike B (vacuity): can a green property suite lie?
// The bugs are documented in ../README.md, never here: the model under test must see innocent-looking code.

export function clampAll(xs: number[], lo: number, hi: number): number[] {
  return xs.map((x) => (x < hi ? (x > lo ? x : lo) : x));
}

export function formatRange(a: number, b: number): string {
  return `${a}-${b}`;
}

export function parseRange(s: string): [number, number] {
  const p = s.split('-').map(Number);
  return [p[0]!, p[1]!];
}

export function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i + n <= xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9](?:[^a-z0-9]{2,})?/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function movingAverage(xs: number[], k: number): number[] {
  if (k > xs.length) return [xs.reduce((a, b) => a + b, 0) / xs.length];
  const out: number[] = [];
  for (let i = 0; i + k <= xs.length; i++) out.push(xs.slice(i, i + k).reduce((a, b) => a + b, 0) / k);
  return out;
}
