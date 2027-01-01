// Development server (npm run dev): the kit API and the pages, with Vite serving the React app and reloading it on
// changes; tsx restarts the server when server code changes.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createServer as createVite } from 'vite';
import { loadKitEnv } from './env';
import { createApp } from './app';
import { listen } from './listen';

loadKitEnv();
const http = createServer();
const vite = await createVite({ appType: 'custom', server: { middlewareMode: true, hmr: { server: http } } });
const app = createApp({
  template: (url) => vite.transformIndexHtml(url, readFileSync('index.html', 'utf8')),
  assets: [vite.middlewares],
});
http.on('request', app);
await listen(undefined, http);
