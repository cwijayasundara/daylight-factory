// Reuses: runCmd + Res contract (sensors.ts), globRe (tiers.ts), srcFiles (lib/files.ts), audit events (lib/events.ts).
// Custom: the properties-mutation vacuity check (ADR-025 V3, from Spike B — spikes/property-vacuity/):
// a property suite is evidence only if it kills artificially-mutated sources; a suite that is green
// everywhere (tautologies, node:test todo-gating, oracle-agreeing) kills nothing and fails here.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir, } from 'node:os';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { globRe } from './tiers.ts';
import { srcFiles } from './lib/files.ts';
import { append, auditFile } from './lib/events.ts';
import { runCmd, type Res } from './sensors.ts';

type Site = { pos: number; from: string; to: string };
const OPS: [string, string][] = [['>=', '>'], ['<=', '<'], ['>', '>='], ['<', '<='], ['&&', '||'], ['||', '&&'], ['+', '-']];

/** Operator sites in code only (strings, template literals and comments are skipped), left to right. */
function sitesOf(src: string): Site[] {
  const out: Site[] = [];
  let i = 0, mode: '' | "'" | '"' | '`' | '//' | '/*' = '';
  while (i < src.length) {
    const c = src[i], two = src.slice(i, i + 2);
    if (mode) { // inside a literal/comment: only look for the terminator
      if (mode === '//') { if (c === '\n') mode = ''; }
      else if (mode === '/*') { if (two === '*/') { mode = ''; i++; } }
      else if (c === '\\') i++;
      else if (mode === '`' && two === '${') { mode = ''; i++; } // template hole: scan as code, resume after
      else if (c === mode || (mode === '`' && c === '`')) mode = '';
      i++;
      continue;
    }
    if (two === '//') { mode = '//'; i += 2; continue; }
    if (two === '/*') { mode = '/*'; i += 2; continue; }
    if ("'\"`".includes(c)) { mode = c as any; i++; continue; }
    const op = OPS.find(([o]) => two === o || (o.length === 1 && c === o));
    if (op) {
      const [f, t] = op;
      const doubled = f.length === 1 && (src[i - 1] === f || src[i + 1] === f); // ++/-- are not arithmetic flips
      if (!doubled) out.push({ pos: i, from: f, to: t });
      i += f.length;
    }
    else if (two === '.l' && src.slice(i, i + 7) === '.length') { out.push({ pos: i, from: '.length', to: '.length - 1' }); i += 7; }
    else i++;
  }
  return out;
}

/** Single-token mutants (classic comparison/boolean/arithmetic/off-by-one operators), deterministic order, capped. */
export function mutantsOf(src: string, max: number): { line: number; from: string; code: string }[] {
  const lineOf = (pos: number) => src.slice(0, pos).split('\n').length;
  return sitesOf(src).slice(0, max).map(({ pos, from, to }) => ({ line: lineOf(pos), from, code: src.slice(0, pos) + to + src.slice(pos + from.length) }));
}

const DEFAULT_SRC_GLOB = 'src/**';
/** Run the property suite against each mutant of the source; score = killed/total. A suite that is red on the current tree is an ordinary red, reported separately. */
export function propcheck(cwd: string, cfg: any, o: { src?: string; suite?: string; min?: number; max?: number } = {}): Res {
  const s = cfg.sensors ?? {}, min = o.min ?? s.property_mutation_min ?? 0.5, cap = o.max ?? s.property_mutant_cap ?? 10;
  const cmd = o.suite ?? s.commands?.properties;
  if (!cmd) return { name: 'properties-mutation', ok: false, messages: ['no property-suite command: set sensors.commands.properties'] };
  const base = runCmd('properties', cmd, cwd);
  if (!base.ok) return { name: 'properties-mutation', ok: false, messages: ['the property suite is red on the current tree -> fix that failure first; vacuity is only graded on a green suite'] };
  const files = srcFiles(cwd).map((f) => relative(cwd, f)).filter((f) => globRe(o.src ?? s.property_src_globs ?? DEFAULT_SRC_GLOB).test(f));
  const all = files.flatMap((f) => mutantsOf(readFileSync(join(cwd, f), 'utf8'), cap).map((m) => ({ f, ...m })));
  if (!all.length) return { name: 'properties-mutation', ok: false, messages: ['no mutantable source under ' + (o.src ?? s.property_src_globs ?? DEFAULT_SRC_GLOB) + ' -> point propcheck at the code the property suite pins'] };
  const tmp = mkdtempSync(join(tmpdir(), 'propcheck-'));
  cpSync(cwd, tmp, { recursive: true, filter: (f) => !/node_modules|\/\.git\/|\.daylight|\.scratch|dist\/|build\/|coverage\//.test(f) });
  const nm = join(tmp, 'node_modules');
  if (!existsSync(nm)) { try { symlinkSync(join(cwd, 'node_modules'), nm, 'dir'); } catch { /* no node_modules in this repo */ } }
  let killed = 0;
  const survivors: string[] = [];
  for (const m of all) {
    const dst = join(tmp, m.f);
    const orig = readFileSync(dst, 'utf8');
    writeFileSync(dst, m.code);
    const r = runCmd('properties', cmd, tmp);
    writeFileSync(dst, orig);
    if (r.ok) survivors.push(m.f + ':' + m.line + ' ' + m.from + ' survived');
    else killed++;
  }
  rmSync(tmp, { recursive: true, force: true });
  const score = killed / all.length;
  const msgs: string[] = [];
  const hint = killed === 0 ? ' (vacuous: green on every mutant — tautologies, todo-gated tests, or an oracle that agrees with the implementation)' : '';
  msgs.push(`mutation score ${score} (${killed}/${all.length}) ${score >= min ? '>=' : '<'} min ${min}${hint}${score < min ? ' -> make the properties fail on mutated behaviour; an assertion that can never fail is not evidence (ADR-025)' : ''}`);
  msgs.push(...survivors.slice(0, 5));
  append(auditFile(cwd), { kind: 'sensor', phase: 'sensors', name: 'properties-mutation', ok: score >= min, slow: true, messages: [msgs[0].slice(0, 200)] });
  return { name: 'properties-mutation', ok: score >= min, messages: msgs };
}

if (process.argv[1]?.endsWith('propcheck.ts')) {
  console.log('propcheck runs via the daylight CLI: node cli.ts propcheck --src "src/**"');
}
