// Reuses: docker compose / docker ps and the yaml parser. Glue: turn compose output into the line a generator can act on, and find host ports another project already holds.
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';

const ERROR_LINE = /^(error\b|.*error response from daemon|.*\b(failed|cannot|denied|not found|already allocated|address already in use)\b)/i;

/** The lines of a failed compose run worth reading: error-looking lines first (the build log usually buries them), then the end of stderr. */
export function composeError(stdout: string, stderr: string): string {
  const errors = (stderr + '\n' + stdout).split('\n').map((l) => l.trim()).filter((l) => ERROR_LINE.test(l) && !/^#\d+ /.test(l));
  const tail = stderr.trim().slice(-400);
  return ((errors.length ? [...new Set(errors)].slice(-5).join('\n') + '\n--- end of stderr ---\n' : '') + tail).slice(-1200);
}

/** Host ports a compose file publishes ("127.0.0.1:8080:8080", "8080:80", { published: 8080 }); a bare container port gets a random host port and is skipped. */
export function hostPorts(yamlText: string): number[] {
  const doc = parse(yamlText) ?? {}, out = new Set<number>();
  for (const svc of Object.values<any>(doc.services ?? {})) for (const p of svc?.ports ?? []) {
    if (p && typeof p === 'object') { const n = Number(p.published); if (n) out.add(n); continue; }
    const parts = String(p).split('/')[0].split(':');
    if (parts.length >= 2) { const n = Number(parts[parts.length - 2]); if (n) out.add(n); }
  }
  return [...out];
}

/** Containers from OTHER projects already publishing one of this compose file's host ports. Empty when docker cannot answer. */
export function portConflicts(cwd: string, composeFile: string, docker: string): { port: number; name: string; dir: string }[] {
  const path = join(cwd, composeFile);
  if (!existsSync(path)) return [];
  let ports: number[] = [];
  try { ports = hostPorts(readFileSync(path, 'utf8')); } catch { return []; }
  const me = resolve(cwd), found: { port: number; name: string; dir: string }[] = [];
  for (const port of ports) {
    const r = spawnSync(docker, ['ps', '--filter', 'publish=' + port, '--format', '{{.Names}}\t{{.Label "com.docker.compose.project.working_dir"}}'], { encoding: 'utf8' });
    if (r.status !== 0) continue;
    for (const line of (r.stdout ?? '').split('\n').filter(Boolean)) {
      const [name, dir = ''] = line.split('\t');
      if (dir && resolve(dir) === me) continue;
      found.push({ port, name, dir });
    }
  }
  return found;
}

/** The message for a port conflict. Its "environment:" prefix makes classifyFailure route it to a human at once: no generator edit can free another project's port. */
export const conflictMessage = (c: { port: number; name: string; dir: string }[]) =>
  'environment: host port ' + c.map((x) => x.port + ' is already published by container ' + x.name + (x.dir ? ' (compose project in ' + x.dir + ')' : '')).join('; ') +
  '. Stop that container (docker stop ' + c.map((x) => x.name).join(' ') + ') or choose another host port, then resume.';
