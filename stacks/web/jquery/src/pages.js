// The kit's pages are plain HTML files in pages/; jQuery renders everything in their <body> in the browser
// (public/js/*.js) from GET /api/kit/config and the kit API. The server sends the page for each address and fills in its
// <head>: the title with the app name, the description, the share preview (the theme's headline, text and photo) and the
// theme colours for light and dark, so the first paint already has the theme. Unknown addresses get the themed 404.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { appName, fill, root, theme, useCase } from './kit.js';
import { origin } from './api.js';
import { themeCss } from './theme.js';

/** @typedef {import('express').Request} Request */
/** @typedef {import('express').Response} Response */

const ID = '[A-Za-z0-9_-]+';

/**
 * Address → page file. title: the page title when it is not the file's own <title> (null: no such page for this use
 * case, the 404 answers).
 * @type {{ pattern: RegExp, file: string, title?: () => string | null }[]}
 */
export const PAGES = [
  { pattern: /^\/$/, file: 'home' },
  { pattern: /^\/book\/?$/, file: 'book' },
  { pattern: new RegExp(`^/visit/${ID}/waiting/?$`), file: 'waiting' },
  { pattern: new RegExp(`^/visit/${ID}/?$`), file: 'visit' },
  { pattern: /^\/host\/?$/, file: 'host' },
  { pattern: new RegExp(`^/host/session/${ID}/?$`), file: 'host-session' },
  // Observe silently (quality review): the host's session page as the read-only observer.
  { pattern: new RegExp(`^/host/session/${ID}/observe/?$`), file: 'host-session', title: () => (useCase().observer ? fill(useCase().copy.observer?.title ?? 'Observing') : null) },
];

const HTML = /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' });
export const escapeHtml = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML[c]);

/** The page file as written (read each time, so an edited page shows on the next reload). */
function template(/** @type {string} */ file) {
  return readFileSync(join(root, 'pages', `${file}.html`), 'utf8');
}

/** What the server adds to a page's <head>. */
export function head(/** @type {Request} */ req) {
  const t = theme();
  const text = t.texts?.text2 || t.summary;
  const photo = /^https?:\/\//.test(t.photo ?? '') ? t.photo : `${origin(req)}/${String(t.photo ?? '').replace(/^\/+/, '')}`;
  return [
    `<meta name="description" content="${escapeHtml(text)}">`,
    `<meta property="og:site_name" content="${escapeHtml(appName())}">`,
    `<meta property="og:title" content="${escapeHtml(t.texts?.text1 || appName())}">`,
    `<meta property="og:description" content="${escapeHtml(text)}">`,
    `<meta property="og:image" content="${escapeHtml(photo)}">`,
    // Light by default, dark with the system setting, and the switch's choice (data-scheme on <html>) over both.
    `<style>${themeCss(t).replace(/</g, '\\3c ')}</style>`,
  ].join('\n    ');
}

/** A page file filled in for this request: "<page title> · <app name>" and the head. */
export function renderPage(/** @type {Request} */ req, /** @type {string} */ file, /** @type {string | undefined} */ title) {
  const name = appName();
  // Replacer functions: theme texts may hold "$&" and the like, which a replacement string would expand.
  return template(file)
    .replace(/<title>([^<]*)<\/title>/, (_, own) => {
      const page = title ?? own.trim();
      return `<title>${escapeHtml(page ? `${page} · ${name}` : name)}</title>`;
    })
    .replace('<!-- kit:head -->', () => head(req));
}

function send(/** @type {Request} */ req, /** @type {Response} */ res, /** @type {string} */ file, /** @type {string | undefined} */ title, status = 200) {
  res.status(status).set('Cache-Control', 'no-store').type('html').send(renderPage(req, file, title));
}

export function pageRouter() {
  const router = express.Router();
  router.get(/.*/, (req, res, next) => {
    const page = PAGES.find((p) => p.pattern.test(req.path));
    if (!page) return next();
    const title = page.title ? page.title() : undefined;
    if (title === null) return next();
    return send(req, res, page.file, title);
  });
  return router;
}

/** Unknown addresses: the themed 404 page. */
export function notFoundPage(/** @type {Request} */ req, /** @type {Response} */ res) {
  send(req, res, 'not-found', undefined, 404);
}
