// Reuses: node:fs only. Glue: the one source-file walk shared by the sensors and the docs check.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const SKIP = ['node_modules', '.git', '.daylight', 'coverage', 'dist', 'tests', 'test', '.venv', '__pycache__', 'target'];
export const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (SKIP.includes(n) ? [] : statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
/** Source files a sensor reads: code, not tests or type declarations. */
export const srcFiles = (cwd: string) => walk(cwd).filter((f) => /\.(tsx?|jsx?|py|rs)$/.test(f) && !f.endsWith('.d.ts') && !/\.(test|spec)\./.test(f));
