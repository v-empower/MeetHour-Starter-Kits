// Settings: the process environment first (Docker's env_file, the shell), then, without Docker, this folder's .env and
// the kit folder's .env one level up (next to docker-compose.yml), the way docker compose reads it. Tests
// (NODE_ENV=test) read the process environment only.
import { existsSync, readFileSync, statSync } from 'node:fs';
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

/** The folder the app runs in (web/ in a kit): kit/catalog.json, kit.config.json and data/ are here. */
export function appRoot(): string {
  return setting('KIT_ROOT') || process.cwd();
}

const files = new Map<string, { mtime: number; value: unknown }>();

/** A JSON file, read again only when it changes (kit.config.json can be edited while the app runs). */
export function readJson<T>(path: string, fallback?: T): T {
  if (!existsSync(path)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`${path} is missing. Kits come with it; in the starter kits repository run: node scripts/create-kit.mjs --in-place --stack astro`);
  }
  const mtime = statSync(path).mtimeMs;
  const hit = files.get(path);
  if (hit && hit.mtime === mtime) return hit.value as T;
  const value = JSON.parse(readFileSync(path, 'utf8')) as T;
  files.set(path, { mtime, value });
  return value;
}
