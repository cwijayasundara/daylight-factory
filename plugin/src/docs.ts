// Reuses: the Res shape of sensors.ts and the plan file of plan.ts. Glue: every app Daylight builds ships run-ready docs
// (README.md, ARCHITECTURE.md and a blank .env_template), checked by script, not by a reviewer.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, basename, extname } from 'node:path';
import { srcFiles } from './lib/files.ts';
import type { Task } from './plan.ts';

export const ENV_TEMPLATE = '.env_template';
export const DOC_FILES = ['README.md', 'ARCHITECTURE.md', ENV_TEMPLATE];
interface Res { name: string; ok: boolean; messages: string[] }

// Process plumbing, not app configuration: never asked for in .env_template
const IGNORE = new Set(['PATH', 'HOME', 'USER', 'PWD', 'SHELL', 'TMPDIR', 'HOSTNAME', 'CI', 'NODE_TEST_CONTEXT', 'PYTEST_CURRENT_TEST']);
const READS = [
  /(?:environ(?:\.get)?|getenv)\s*[[(]\s*['"]([A-Z][A-Z0-9_]*)['"]/g, // Python os.environ[...], os.environ.get(...), os.getenv(...)
  /process\.env\.([A-Z][A-Z0-9_]*)|process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]/g, // Node
  /env::var(?:_os)?\(\s*"([A-Z][A-Z0-9_]*)"/g, // Rust
];
const COMPOSE = ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'];
const read = (cwd: string, f: string) => (existsSync(join(cwd, f)) ? readFileSync(join(cwd, f), 'utf8') : undefined);
const hasDocker = (cwd: string) => ['Dockerfile', ...COMPOSE].some((f) => existsSync(join(cwd, f)));

/** Environment variables the code reads directly or docker-compose interpolates. Indirect reads (a loop over field names) are not visible here. */
export function envReads(cwd: string): string[] {
  const out = new Set<string>();
  for (const f of srcFiles(cwd)) for (const re of READS) for (const m of readFileSync(f, 'utf8').matchAll(re)) out.add(m[1] ?? m[2]);
  for (const c of COMPOSE) for (const m of (read(cwd, c) ?? '').matchAll(/\$\{([A-Z][A-Z0-9_]*)/g)) out.add(m[1]);
  return [...out].filter((v) => !IGNORE.has(v)).sort();
}

const headings = (t: string) => [...t.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => m[1].toLowerCase());
const sections = (file: string, t: string, want: [string, RegExp][]) =>
  want.filter(([, re]) => !headings(t).some((h) => re.test(h))).map(([name]) => file + ': no "' + name + '" section -> add a heading for it');

function templateKeys(t: string, msgs: string[]): string[] {
  const keys: string[] = [];
  t.split('\n').forEach((l, i) => {
    const s = l.trim(); if (!s || s.startsWith('#')) return;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(s);
    if (!m) msgs.push(ENV_TEMPLATE + ':' + (i + 1) + ' is not NAME= -> one variable per line, comments start with #');
    else { keys.push(m[1]); if (m[2].trim()) msgs.push(ENV_TEMPLATE + ':' + (i + 1) + ' ' + m[1] + ' has a value -> leave every value blank (real values go in .env, which is never committed)'); }
  });
  return keys;
}

export function docsCheck(cwd: string): Res {
  const msgs: string[] = [], docker = hasDocker(cwd);
  for (const f of DOC_FILES) if (read(cwd, f) === undefined) msgs.push(f + ' is missing -> write it at the repository root');
  const env = read(cwd, ENV_TEMPLATE), keys = env === undefined ? [] : templateKeys(env, msgs);
  if (env !== undefined) for (const v of envReads(cwd)) if (!keys.includes(v)) msgs.push(ENV_TEMPLATE + ': ' + v + ' is read by the app but not listed -> add "' + v + '=" with a comment saying what it is');
  const readme = read(cwd, 'README.md');
  if (readme !== undefined) {
    msgs.push(...sections('README.md', readme, [['Prerequisites', /prerequisite|requirement/], ['Setup', /set ?up|install|getting started|configur/], ['Run', /\brun|usage|start/], ['Test', /test/], ...(docker ? [['Deploy', /deploy|docker|container/] as [string, RegExp]] : [])]));
    if (!readme.includes(ENV_TEMPLATE)) msgs.push('README.md: does not mention ' + ENV_TEMPLATE + ' -> tell the reader to copy it to .env and fill it in');
    for (const k of keys) if (!new RegExp('\\b' + k + '\\b').test(readme)) msgs.push('README.md: variable ' + k + ' (from ' + ENV_TEMPLATE + ') is not documented -> describe it in the configuration section');
  }
  const arch = read(cwd, 'ARCHITECTURE.md');
  if (arch !== undefined) {
    msgs.push(...sections('ARCHITECTURE.md', arch, [['Overview', /overview|summary|introduction/], ['Components', /component|module|structure|layout/], ['Data flow', /flow|sequence|lifecycle|how it works|pipeline/], ['Configuration', /config|environment|setting/], ...(docker ? [['Deployment', /deploy|docker|runtime|operation/] as [string, RegExp]] : []), ['Decisions', /decision|adr|trade-?off/]]));
    for (const f of srcFiles(cwd).map((x) => relative(cwd, x)).filter((x) => /^(src|app|lib)\//.test(x))) {
      const mod = basename(f, extname(f));
      if (['__init__', '__main__', 'index', 'mod'].includes(mod) || arch.includes(f)) continue;
      if (!new RegExp('\\b' + mod + '\\b').test(arch)) msgs.push('ARCHITECTURE.md: module ' + mod + ' (' + f + ') is not described -> say what it is responsible for');
    }
  }
  return { name: 'docs', ok: !msgs.length, messages: msgs };
}

/** The final task of the plan (the one nothing else waits for, last in file order) writes the docs; persisted so the scope check sees the paths. */
export function markDocsTask(planFile: string): Task[] {
  const plan = JSON.parse(readFileSync(planFile, 'utf8')), tasks: Task[] = plan.tasks;
  const sinks = tasks.filter((t) => !tasks.some((o) => o.deps.includes(t.id)));
  const owner = sinks[sinks.length - 1] ?? tasks[tasks.length - 1]; if (!owner) return tasks;
  for (const t of tasks) delete t.docs;
  owner.docs = true; owner.paths = [...owner.paths, ...DOC_FILES.filter((f) => !owner.paths.includes(f))];
  owner.deps = [...owner.deps, ...sinks.filter((t) => t !== owner && !owner.deps.includes(t.id)).map((t) => t.id)]; // it documents the whole app, so it runs after every other task
  writeFileSync(planFile, JSON.stringify(plan, null, 2));
  return tasks;
}

export const docsInstruction = () => `

## Run-ready docs (you own them: this is the last task, and a script checks them before you pass)
Write or update these at the repository root, describing the app as it now exists:
- \`${ENV_TEMPLATE}\`: every environment variable the app or docker-compose reads, one \`NAME=\` per line with the value left blank, and a # comment above each one saying what it is, whether it is required and its default. Never put a real value in it. List variables the code reads indirectly too (for example, settings built from field names).
- \`README.md\`: sections Prerequisites (tools and versions), Setup (copy ${ENV_TEMPLATE} to .env and fill it in; install), Configuration (every variable in ${ENV_TEMPLATE}), Run (exact commands, URL and port), Test (the test command), Deploy (build, start, health check, smoke test, logs, stop) and Troubleshooting. Use only commands you ran and saw work.
- \`ARCHITECTURE.md\`: Overview, Components (every module under src/ and what it is responsible for), Data flow (a mermaid diagram), Configuration, Deployment, Decisions (summarise and link the ADRs in the design docs) and Testing.`;
