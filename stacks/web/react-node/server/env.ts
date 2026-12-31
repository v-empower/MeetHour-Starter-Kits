// A kit keeps its settings in the kit folder's .env (docker compose reads it). Without Docker (cd web && npm run dev)
// the server loads that file too, then web/.env.local and web/.env; variables already set (Docker, the shell) win.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

export function loadKitEnv(dir = process.cwd()): void {
  for (const file of [resolve(dir, '..', '.env'), resolve(dir, '.env.local'), resolve(dir, '.env')]) {
    if (!existsSync(file)) continue;
    for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) {
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}
