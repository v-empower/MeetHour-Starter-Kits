// The kit server as an Express app: the kit API (/api/kit/*), the webhook receivers, the built Vue app's files, and
// every page URL answered with index.html filled in for this kit (server/pages.ts).
//   dev: Vite in middleware mode serves the Vue app with hot reload (npm run dev)
//   production: the built app in dist/client (npm run build, npm start, Docker)
import express from 'express';
import type { Server } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { kitApi, meetHourWebhook, stripeWebhook } from './api';
import { renderPage } from './pages';

export interface AppOptions {
  /** Serve the Vue app through Vite (hot reload) instead of dist/client. */
  dev?: boolean;
  /** The HTTP server, so Vite's hot reload shares its port. */
  httpServer?: Server;
}

export async function createApp({ dev = false, httpServer }: AppOptions = {}) {
  const root = process.cwd();
  const app = express();
  app.disable('x-powered-by');
  // Behind a reverse proxy on this machine or a private network (Docker): use its X-Forwarded-Proto / -Host.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');

  // Raw bodies: the webhooks sign the exact bytes, and the kit API parses JSON itself (bad JSON = an empty body).
  const raw = express.raw({ type: () => true, limit: '1mb' });
  app.post('/api/webhooks/meethour', raw, meetHourWebhook);
  app.post('/api/webhooks/stripe', raw, stripeWebhook);
  app.use('/api/kit', raw, kitApi);
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'not_found', message: 'No such kit API route.' }); });

  let template: (url: string) => Promise<string>;
  if (dev) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true, hmr: httpServer ? { server: httpServer } : undefined }, appType: 'custom' });
    app.use(vite.middlewares);
    template = (url) => vite.transformIndexHtml(url, readFileSync(join(root, 'index.html'), 'utf8'));
  } else {
    const client = join(root, 'dist/client');
    const built = existsSync(join(client, 'index.html'));
    if (!built) console.warn('dist/client is missing: run npm run build (pages are served without the built app).');
    app.use(express.static(built ? client : join(root, 'public'), {
      index: false,
      // Vite's files have a content hash in their name: they never change.
      setHeaders: (res, path) => { if (path.includes(`${join('dist', 'client', 'assets')}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); },
    }));
    const html = readFileSync(built ? join(client, 'index.html') : join(root, 'index.html'), 'utf8');
    template = async () => html;
  }

  app.use(async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    // A missing file (favicon.ico, an old asset): a plain 404, not a whole page.
    if (/\.[a-z0-9]+$/i.test(req.path)) return void res.status(404).type('text').send('Not found');
    if (req.path.length > 1 && req.path.endsWith('/')) {
      // /book/ → /book (one leading slash, so the redirect always stays on this site).
      const i = req.originalUrl.indexOf('?');
      return void res.redirect(308, `/${req.path.replace(/^\/+|\/+$/g, '')}${i >= 0 ? req.originalUrl.slice(i) : ''}`);
    }
    try {
      const { status, html } = renderPage(await template(req.originalUrl), req.path);
      res.status(status).type('html').set('Cache-Control', 'no-store').send(html);
    } catch (e) {
      next(e);
    }
  });
  return app;
}
