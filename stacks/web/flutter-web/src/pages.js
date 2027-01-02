// The kit's pages are one Flutter web app (app/, built into app/build/web): home, booking, waiting room, the embedded
// meeting and the host dashboard, rendered in the browser from GET /api/kit/config and the rest of the kit API. Every
// page address answers the app's index.html with what the server knows before the app starts: the page title and
// description, the theme colours (light and dark, so the first paint already has them), a loading screen, and the page
// text for browsers without JavaScript. Unknown addresses answer the same page with status 404: the app shows the
// themed "not found" page.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { appName, fill, mode, root, theme, useCase } from './kit.js';
import { themeCss } from './theme.js';

/** @typedef {import('express').Request} Request */
/** @typedef {import('express').Response} Response */

const HTML = /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' });
/** HTML-escaped text (the same escaping as React and the other kits: &#x27; and &quot;). */
export const escapeHtml = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML[c]);

const ID = '[A-Za-z0-9_-]+';

/** The page addresses of the kit, with their titles (the same as the other web stacks). */
export const PAGES = /** @type {const} */ ([
  { name: 'home', path: /^\/$/, title: '' },
  { name: 'book', path: /^\/book$/, title: 'Book' },
  { name: 'waiting', path: new RegExp(`^/visit/${ID}/waiting$`), title: 'Waiting room' },
  { name: 'visit', path: new RegExp(`^/visit/${ID}$`), title: 'Video call' },
  { name: 'host', path: /^\/host$/, title: 'Host dashboard' },
  { name: 'host-session', path: new RegExp(`^/host/session/${ID}$`), title: 'Host' },
]);

/** Where the Flutter web build is: KIT_APP_DIR, else app/build/web (flutter build web in app/). */
export function appDir() {
  return process.env.KIT_APP_DIR?.trim() || join(root, 'app', 'build', 'web');
}

/** @type {{ file: string, mtime: number, html: string } | null} */
let cached = null;

/** The app's index.html: the build's, or app/web/index.html (the template) while the app is not built yet. */
export function shell() {
  const built = join(appDir(), 'index.html');
  const file = existsSync(built) ? built : join(root, 'app', 'web', 'index.html');
  const mtime = statSync(file).mtimeMs;
  if (!cached || cached.file !== file || cached.mtime !== mtime) cached = { file, mtime, html: readFileSync(file, 'utf8') };
  return { html: cached.html, built: file === built };
}

/** Root-relative URL of a file in public/, with its modification time so browsers fetch a changed file again. */
export function asset(/** @type {string} */ path) {
  try {
    return `/${path}?v=${Math.floor(statSync(join(root, 'public', path)).mtimeMs / 1000)}`;
  } catch {
    return `/${path}`;
  }
}

/** What goes into <!--kit:head-->: title, description, theme colours, the light / dark choice, kit.css. */
function head(/** @type {string} */ title) {
  const t = theme();
  const name = appName();
  return [
    `<title>${escapeHtml(title ? `${title} · ${name}` : name)}</title>`,
    `<meta name="description" content="${escapeHtml(t.texts?.text2 || t.summary)}">`,
    // Light by default, dark with the system setting, and the switch's choice (data-scheme, kept by the app) over both.
    `<style>${themeCss(t)}\n.kit-boot{min-height:100vh;display:grid;place-items:center;padding:24px;text-align:center}.kit-boot .brand-mark{margin:0 auto 14px}</style>`,
    "<script>try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}</script>",
    `<link rel="stylesheet" href="${asset('css/kit.css')}">`,
  ].join('\n    ');
}

/** What goes into <!--kit:body-->: the loading screen (the app removes it) and the page text without JavaScript. */
function body(/** @type {string} */ page, /** @type {boolean} */ built) {
  const t = theme();
  const u = useCase();
  const name = escapeHtml(appName());
  const cta = u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host';
  const loading = built ? 'Loading…' : 'The pages are not built yet: run <code>flutter build web</code> in <code>app/</code> (see README.md).';
  const text = page === 'home'
    ? `<div class="kicker">${escapeHtml(t.texts.title)}</div><h1>${escapeHtml(t.texts.text1)}</h1><p>${escapeHtml(t.texts.text2)}</p>`
      + `<p><a class="btn" href="${cta}">${escapeHtml(fill(u.copy.cta))} →</a></p>`
    : page === '404'
      ? '<h1>This page could not be found</h1><p class="muted">The link may be old or mistyped.</p><p><a class="btn" href="/">Back to home</a></p>'
      : `<h1>${escapeHtml(appName())}</h1>`;
  return [
    `<div id="kit-boot" class="kit-boot" role="status"><div><span class="brand-mark" aria-hidden="true">${t.logo ? `<img src="${escapeHtml(t.logo)}" alt="">` : ''}</span>`
      + `<p class="brand-name">${name}</p><p class="muted">${loading}</p></div></div>`,
    `<noscript><style>.kit-boot{display:none}</style><div class="page"><div class="wrap">${text}`
      + `<p class="muted">This page needs JavaScript.${mode() === 'demo' ? ' Demo mode: sample data and a 10-minute test meeting.' : ''}</p></div></div></noscript>`,
  ].join('\n  ');
}

/** The page: index.html with the kit's head and body filled in. */
export function render(/** @type {Response} */ res, /** @type {string} */ page, /** @type {string} */ title, status = 200) {
  const { html, built } = shell();
  const out = html.replace('<!--kit:head-->', () => head(title)).replace('<!--kit:body-->', () => body(page, built));
  res.status(status).set('Cache-Control', 'no-store').type('html').send(out);
}

export function pageRouter() {
  const router = express.Router();
  router.get(/.*/, (req, res, next) => {
    const page = PAGES.find((p) => p.path.test(req.path));
    if (!page) return next();
    return render(res, page.name, page.title);
  });
  return router;
}

/** Unknown pages: the app's themed 404. */
export function notFoundPage(/** @type {Request} */ req, /** @type {Response} */ res) {
  return render(res, '404', 'Not found', 404);
}
