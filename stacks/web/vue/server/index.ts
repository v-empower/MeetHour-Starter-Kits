// The kit server: the kit API and the Vue app's pages on one port (5173).
//   npm run dev   Vite (hot reload) behind the kit API server
//   npm start     the built app (npm run build) and the kit API, as in Docker
import { createServer } from 'node:http';
import { loadKitEnv } from './env';
import { createApp } from './app';
import { mode, theme, useCase } from './lib/kit';

loadKitEnv();
const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT || 5173);
const server = createServer();
server.on('request', await createApp({ dev, httpServer: server }));
server.listen(port, process.env.LISTEN_HOST || undefined, () => {
  console.log(`Meet Hour kit (${theme().key} × ${useCase().key}, ${mode()} mode${dev ? ', dev' : ''}) on http://localhost:${port}`);
});

// docker compose stop / Ctrl+C: finish what is running and exit.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
