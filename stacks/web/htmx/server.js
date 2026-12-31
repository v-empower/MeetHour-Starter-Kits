// Meet Hour starter kit: the htmx web app and kit API on Node.js (Hono). npm run dev / npm start, or docker compose up
// from the kit folder. Listens on HOST (0.0.0.0 in Docker; all addresses when empty) and PORT (8080).
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { loadEnvFile } from './src/lib/env.js';
import { root } from './src/lib/kit.js';

// A kit keeps its settings in the kit folder's .env (docker compose reads it). Without Docker (cd web && npm run dev)
// read that file too, after this app's own .env if it has one; variables already set (Docker, the shell) win.
loadEnvFile(join(root, '.env'));
loadEnvFile(join(root, '..', '.env'));

const { createApp } = await import('./src/app.js');

serve({ fetch: createApp().fetch, port: Number(process.env.PORT || 8080), hostname: process.env.HOST || undefined }, (info) => {
  console.log(`Meet Hour starter kit on http://localhost:${info.port}`);
});

// docker compose stop / Ctrl+C: the store writes synchronously, so leaving at once is safe.
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));
