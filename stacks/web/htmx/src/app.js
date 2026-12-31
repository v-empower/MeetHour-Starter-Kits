// The web app: the kit API (/api/kit/*), the webhook receivers (/api/webhooks/*), the pages and their htmx fragments,
// and the files in public/ (styles, htmx, the meeting script, the theme photos). Anything else is a 404: JSON under
// /api/, the themed page elsewhere.
import { join } from 'node:path';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { serveStatic } from '@hono/node-server/serve-static';
import { root } from './lib/kit.js';
import { failure } from './lib/errors.js';
import { api, webhooks } from './routes/api.js';
import { pages } from './routes/pages.js';
import { escapeHtml } from './views/html.js';
import { notFoundPage } from './views/layout.js';

const NO_STORE = { 'Cache-Control': 'no-store' };
const isApi = (/** @type {string} */ path) => path.startsWith('/api/');

export function createApp() {
  const app = new Hono();

  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    // Guest links carry their private token (?t=): other sites get the origin only, never the address.
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  });
  app.use('*', bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) => c.json({ error: 'too_large', message: 'The request body is too large.' }, 413, NO_STORE),
  }));

  app.route('/api/kit', api);
  app.route('/api/webhooks', webhooks);
  app.route('/', pages);
  app.use('*', serveStatic({ root: join(root, 'public'), onFound: (_path, c) => { c.header('Cache-Control', 'public, max-age=3600'); } }));

  app.notFound((c) => (isApi(c.req.path)
    ? c.json({ error: 'not_found', message: 'No such kit API route.' }, 404, NO_STORE)
    : c.html(notFoundPage().value, 404, NO_STORE)));

  app.onError((e, c) => {
    const [status, body] = failure(e);
    return isApi(c.req.path)
      ? c.json(body, /** @type {any} */ (status), NO_STORE)
      : c.html(`<!DOCTYPE html><title>Error</title><p>${escapeHtml(body.message)}</p>`, /** @type {any} */ (status), NO_STORE);
  });

  return app;
}
