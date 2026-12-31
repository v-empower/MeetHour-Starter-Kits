// A kit keeps its settings in the kit folder's .env (docker compose reads it). Without Docker (cd web && npm start)
// the server loads that file too; variables already set (Docker, the shell) win.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

export function loadKitEnv(file = resolve(process.cwd(), '..', '.env')): void {
  if (!existsSync(file)) return;
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
