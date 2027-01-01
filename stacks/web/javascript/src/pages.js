// The kit's pages are plain HTML files in pages/ (home.html, book.html, ...). Each one loads its own script from
// public/js/pages/, which builds the page in the browser with the kit API. The server adds only the <head> lines
// that belong to this kit (the <!--kit-head--> line of each file):
//   - the page title and description;
//   - the theme colours for light and dark, so the first paint is already in the theme's colours;
//   - the answer of GET /api/kit/config (theme, use case, texts, payments) as JSON, so the page can render at once
//     without asking for it (public/js/kit.js reads it, or asks the kit API when a page has none).
// Unknown addresses get pages/404.html with HTTP 404.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import express from 'express';
import { appName, theme, useCase, root } from './kit.js';
import { themeCss } from './theme.js';
import { kitConfigAnswer } from './api.js';

/** @typedef {import('express').Request} Request */
/** @typedef {import('express').Response} Response */

const ID = /^[A-Za-z0-9_-]+$/;

const HTML = /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' });
export const escapeHtml = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML[c]);

/**
 * JSON inside <script type="application/json">: nothing in it can end the element (no "<", ">" or line separators).
 * "&" stays as it is: a script element's text is not HTML, so it is never read as an entity.
 */
export function scriptJson(/** @type {unknown} */ value) {
  return JSON.stringify(value).replace(/[<>\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** The <head> lines of one page for this kit. */
export function kitHead(/** @type {Request} */ req, /** @type {string} */ title) {
  const t = theme();
  const name = appName();
  return [
    `<title>${escapeHtml(title ? `${title} · ${name}` : name)}</title>`,
    `<meta name="description" content="${escapeHtml(t.texts?.text2 || t.summary)}">`,
    // Light by default, dark with the system setting, and the light / dark switch's choice (data-scheme) over both.
    `<style>${themeCss(t)}</style>`,
    `<script type="application/json" id="kit-config">${scriptJson(kitConfigAnswer(req))}</script>`,
  ].join('\n  ');
}

/**
 * Send pages/<file> with this kit's <head> lines.
 * @param {Request} req
 * @param {Response} res
 * @param {string} file
 * @param {string} title
 * @param {number} [status]
 */
export async function sendPage(req, res, file, title, status = 200) {
  const template = await readFile(join(root, 'pages', file), 'utf8');
  // A function as the replacement: the JSON may hold "$&" and the like, which a replacement string would expand.
  const html = template.replace('<!--kit-head-->', () => kitHead(req, title));
  res.status(status).set('Cache-Control', 'no-store').type('html').send(html);
}

/** The pages and their files. :id is a booking id (visit pages) or a session id (host pages). */
export function pageRouter() {
  const router = express.Router();
  const page = (/** @type {string} */ path, /** @type {string} */ file, /** @type {() => string | null} */ title) => {
    router.get(path, (req, res, next) => {
      if (req.params.id !== undefined && !ID.test(String(req.params.id))) return next();
      const t = title();
      if (t === null) return next(); // not a page of this use case
      sendPage(req, res, file, t).catch(next);
    });
  };

  page('/', 'home.html', () => '');
  page('/book', 'book.html', () => 'Book');
  page('/visit/:id/waiting', 'waiting.html', () => 'Waiting room');
  page('/visit/:id', 'visit.html', () => 'Video call');
  page('/host', 'host.html', () => 'Host dashboard');
  page('/host/session/:id', 'host-session.html', () => 'Host');
  // The silent observer (use cases with observer: true, quality review); the others answer 404.
  page('/host/session/:id/observe', 'host-session.html', () => (useCase().observer ? useCase().copy.observer?.title ?? 'Observing' : null));
  return router;
}

/** Unknown pages: the themed 404 page. */
export function notFoundPage(/** @type {Request} */ req, /** @type {Response} */ res, /** @type {import('express').NextFunction} */ next) {
  sendPage(req, res, '404.html', 'Not found', 404).catch(next);
}
