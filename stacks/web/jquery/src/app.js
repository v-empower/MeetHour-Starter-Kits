// The Express app: static files (jQuery, the page scripts, CSS, theme photos), the kit API and webhooks under /api, and
// the pages (plain HTML files that jQuery renders in the browser).
import { join } from 'node:path';
import express from 'express';
import { root } from './kit.js';
import { apiRouter } from './api.js';
import { notFoundPage, pageRouter } from './pages.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  app.use(express.static(join(root, 'public'), { index: false, redirect: false }));
  app.use('/api', apiRouter());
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
