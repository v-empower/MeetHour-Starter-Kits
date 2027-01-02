// Meet Hour starter kit: the kit API server (Node.js + Express) that also serves the Flutter Web pages (app/, built with
// npm run build). npm run dev / npm start, or docker compose up from the kit folder.
import { join } from 'node:path';
import { loadEnvFile } from './src/env.js';
import { root } from './src/kit.js';
import { createApp } from './src/app.js';

// A kit keeps its settings in the kit folder's .env (docker compose reads it). Without Docker (cd web && npm run dev)
// read that file too, after this app's own .env if it has one; variables already set (Docker, the shell) win.
loadEnvFile(join(root, '.env'));
loadEnvFile(join(root, '..', '.env'));

const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || '0.0.0.0';

const server = createApp().listen(port, host, (/** @type {Error | undefined} */ err) => {
  if (err) {
    console.error(err.message);
    process.exit(1);
  }
  console.log(`Meet Hour starter kit on http://localhost:${port}`);
});

// docker compose stop / Ctrl+C: finish the requests in flight, then exit.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
