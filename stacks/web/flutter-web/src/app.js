// The Express app: static files (kit.css, theme photos), the kit API and webhooks under /api, the Flutter web build
// (main.dart.js, canvaskit/, assets/) and the pages: every page address answers the Flutter app's index.html, which
// renders the page in the browser from /api/kit/* (src/pages.js).
import { join } from 'node:path';
import express from 'express';
import { root } from './kit.js';
import { apiRouter } from './api.js';
import { appDir, notFoundPage, pageRouter } from './pages.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  app.use(express.static(join(root, 'public'), { index: false, redirect: false }));
  app.use('/api', apiRouter());
  // The Flutter build. Its index.html is a template (src/pages.js fills it in for each page), never served as is.
  const flutter = express.static(appDir(), { index: false, redirect: false });
  app.use((req, res, next) => (req.path === '/index.html' ? next() : flutter(req, res, next)));
  app.use(pageRouter());
  app.use(notFoundPage);

  // Anything that went wrong outside the kit API's own error answers.
  app.use((/** @type {any} */ err, /** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res, /** @type {import('express').NextFunction} */ next) => {
    if (res.headersSent) return next(err);
    const status = Number(err?.status ?? err?.statusCode) || 500;
    if (status >= 500) console.error(err);
    if (req.path.startsWith('/api/')) {
      return res.status(status).set('Cache-Control', 'no-store').json(status >= 500
        ? { error: 'server', message: 'Something went wrong. Please try again.' }
        : { error: 'http', message: err?.expose && err.message ? err.message : 'The request could not be handled.' });
    }
    return res.status(status).type('text').send(status >= 500 ? 'Something went wrong. Please try again.' : 'The request could not be handled.');
  });
  return app;
}
