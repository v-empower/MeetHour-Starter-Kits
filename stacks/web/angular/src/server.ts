// The kit's server (Node + Express): the kit API (/api/kit/*), the Meet Hour and Stripe webhooks, the built browser
// files and theme photos, and every page rendered by Angular on the server, so the HTML already carries the theme
// colours and texts. `npm run serve` (and the Docker image) runs the built copy: node dist/server/server.mjs.
import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import express, { type Request } from 'express';
import { join } from 'node:path';
import { loadKitEnv } from './server/env';
import { kitApi, meetHourWebhook, stripeWebhook } from './server/api';
import { pageRequestContext } from './server/page';

loadKitEnv();

const browserDistFolder = join(import.meta.dirname, '../browser');
const app = express();
const angularApp = new AngularNodeAppEngine();
let listenPort: number | null = null;

/**
 * This server's own address, never the Host header: 127.0.0.1 and the port it listens on; under `ng serve` (which may
 * listen on ::1 only) the address and port the request came in on.
 */
function selfOrigin(req: Request): string {
  if (listenPort) return `http://127.0.0.1:${listenPort}`;
  const address = (req.socket.localAddress ?? '127.0.0.1').replace(/^::ffff:/, '');
  return `http://${address.includes(':') ? `[${address}]` : address}:${req.socket.localPort}`;
}

app.disable('x-powered-by');
app.use('/api/kit', kitApi(selfOrigin));
app.use('/api/webhooks/meethour', meetHourWebhook());
app.use('/api/webhooks/stripe', stripeWebhook());

// Built files (names with a content hash) are cached for a year; theme photos and the rest for an hour.
app.use(express.static(browserDistFolder, {
  index: false,
  redirect: false,
  setHeaders: (res, path) => res.setHeader('Cache-Control', /-[A-Z0-9]{8}\.(js|css)$/.test(path) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'),
}));

/**
 * Pages are rendered as if requested from this server's own address. Angular checks the Host header against
 * allowedHosts (angular.json) to keep server-side HTTP calls from following a forged host; the kit's pages make no such
 * calls while rendering, and people reach the kit by many names (localhost, a LAN address, your domain).
 */
function pageRequest(req: Request): globalThis.Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || name === 'host' || name === 'forwarded' || name.startsWith('x-forwarded-') || name.startsWith(':')) continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  // Always GET: Node drops the body of a HEAD answer by itself.
  return new Request(`http://127.0.0.1:${listenPort ?? req.socket.localPort}${req.originalUrl}`, { method: 'GET', headers });
}

app.use((req, res, next) => {
  angularApp
    .handle(pageRequest(req), pageRequestContext())
    .then((response) => {
      if (!response) return next();
      response.headers.set('Cache-Control', 'no-store');
      return writeResponseToNodeResponse(response, res);
    })
    .catch(next);
});

// Started directly (node dist/server/server.mjs, the Docker image): listen on PORT (4200) on every interface.
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = Number(process.env['PORT'] || 4200);
  const host = process.env['HOST'] || '0.0.0.0';
  app.listen(port, host, (error) => {
    if (error) throw error;
    listenPort = port;
    console.log(`Meet Hour starter kit on http://localhost:${port}`);
  });
}

/** Request handler used by the Angular CLI (ng serve, and the build's route extraction). */
export const reqHandler = createNodeRequestHandler(app);
