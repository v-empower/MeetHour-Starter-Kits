// Settings: the process environment first (Docker's env_file, the shell), then, without Docker, this folder's .env and
// the kit folder's .env one level up (next to docker-compose.yml), the way docker compose reads it. Tests (NODE_ENV=test)
// read the process environment only.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

let fromFiles: Record<string, string> | null = null;

/** KEY=value lines (quotes, "export", comments), as docker compose reads an env file. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) v = v.slice(1, -1).replace(/\\(["\\$])/g, '$1');
    else if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v;
  }
  return out;
}

function readEnvFile(path: string): Record<string, string> {
  return existsSync(path) ? parseEnvFile(readFileSync(path, 'utf8')) : {};
}

/** A setting, trimmed; '' when it is not set. */
export function setting(name: string): string {
  const fromProcess = process.env[name];
  if (fromProcess !== undefined && fromProcess.trim() !== '') return fromProcess.trim();
  if (process.env.NODE_ENV === 'test') return '';
  fromFiles ??= { ...readEnvFile(join(process.cwd(), '..', '.env')), ...readEnvFile(join(process.cwd(), '.env')) };
  return (fromFiles[name] ?? '').trim();
}

/** The folder the app runs in (web/ in a kit): kit/catalog.json, kit.config.json, views/, public/ and data/ are here. */
export function appRoot(): string {
  return setting('KIT_ROOT') || process.cwd();
}
