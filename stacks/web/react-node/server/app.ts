// The kit's HTTP server: the kit API and webhooks (server/api.ts), the React app's files, and every page (server/html.ts).
import express, { type Express, type RequestHandler } from 'express';
import { kitApi } from './api';
import { renderPage } from './html';

export interface Frontend {
  /** The React app's index.html (development: transformed by Vite for each request). */
  template(url: string): Promise<string>;
  /** The React app's files (production: dist/client; development: Vite), before the pages. */
  assets: RequestHandler[];
}

export function createApp(frontend: Frontend): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind a reverse proxy on the same machine or network (Docker, Kubernetes): https from X-Forwarded-Proto.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(kitApi());
  for (const handler of frontend.assets) app.use(handler);
  app.use(async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    // /book/ → /book, like the Next.js kit.
    if (req.path.length > 1 && req.path.endsWith('/')) {
      const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      return res.redirect(308, `/${req.path.replace(/^\/+|\/+$/g, '')}${query}`);
    }
    try {
      const { status, html } = renderPage(await frontend.template(req.originalUrl), req.originalUrl);
      res.status(status).set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).send(html);
    } catch (e) {
      next(e);
    }
  });
  return app;
}

/** Production: the built React app in dist/client (hashed files cached for a year; index.html is only a template). */
export function staticFiles(dir: string): RequestHandler {
  const files = express.static(dir, {
    index: false,
    setHeaders: (res, path) => { if (/[\\/]assets[\\/]/.test(path)) res.set('Cache-Control', 'public, max-age=31536000, immutable'); },
  });
  return (req, res, next) => (req.path === '/index.html' ? next() : files(req, res, next));
}
