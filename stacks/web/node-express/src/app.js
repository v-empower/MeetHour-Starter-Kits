// The Express app: static files (CSS, scripts, theme photos), the kit API and webhooks under /api, and the pages.
import { join } from 'node:path';
import express from 'express';
import ejs from 'ejs';
import { root } from './kit.js';
import { apiRouter } from './api.js';
import { notFoundPage, pageRouter } from './pages.js';

const HTML = /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' });
export const escapeHtml = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML[c]);

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.set('views', join(root, 'views'));
  app.set('view engine', 'ejs');
  // EJS, escaping like React does (&#x27; and &quot;) so page text matches the other stacks byte for byte.
  app.engine('ejs', (file, data, done) => ejs.renderFile(file, data, { escape: escapeHtml, cache: app.enabled('view cache') }, done));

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
