// The page frame: theme colours (light and dark), header with the brand and links, footer with credits (no "Video
// meetings by Meet Hour" line for white-label kits), htmx and the shared browser helpers. Same markup as the Laravel
// kit's layout, so public/css/kit.css and public/js/kit.js work as they are.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { appName, fill, mode, root, theme, useCase } from '../lib/kit.js';
import { themeCss } from '../lib/theme.js';
import { icon } from '../lib/icon.js';
import { html, raw } from './html.js';

/** Root-relative URL of a file in public/, with its modification time so browsers fetch a changed file again. */
export function asset(/** @type {string} */ path) {
  try {
    return `/${path}?v=${Math.floor(statSync(join(root, 'public', path)).mtimeMs / 1000)}`;
  } catch {
    return `/${path}`;
  }
}

/**
 * htmx settings for every page: 422 answers (a form with its error) are swapped like 200s, 204 means "nothing changed"
 * (the polls), no page copies in localStorage, no inline script evaluation.
 */
const HTMX_CONFIG = JSON.stringify({
  responseHandling: [
    { code: '204', swap: false },
    { code: '[23]..', swap: true },
    { code: '422', swap: true },
    { code: '[45]..', swap: false, error: true },
  ],
  historyCacheSize: 0,
  allowEval: false,
  allowScriptTags: false,
});

/**
 * A whole page.
 * @param {{ title?: string, body: import('./html.js').Html, scripts?: string[] }} o scripts: more files from public/
 *   (the meeting pages add js/meeting.js)
 */
export function layout({ title = '', body, scripts = [] }) {
  const t = theme();
  const u = useCase();
  const name = appName();
  const bookLink = u.pages.includes('book') || u.flow === 'queue';
  const bookLabel = fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title);
  return html`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title ? `${title} · ${name}` : name}</title>
<meta name="description" content="${t.texts?.text2 || t.summary}">
<meta name="htmx-config" content="${HTMX_CONFIG}">
<style>${raw(themeCss(t))}</style>
<script>try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}</script>
<link rel="stylesheet" href="${asset('css/kit.css')}">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="header">
  <div class="wrap">
    <a href="/" class="brand" aria-label="${name}, home">
      <span class="brand-mark">${t.logo ? html`<img src="${t.logo}" alt="">` : raw(icon(t.icon || 'video', 20))}</span>
      <span class="brand-name">${name}</span>
    </a>
    <nav class="nav" aria-label="Main">
      <a href="/#how" class="hide-sm">How it works</a>
      ${bookLink && html`<a href="/book">${bookLabel}</a>`}
      <a href="/host">${u.hostLabel}</a>
      <button type="button" class="icon-btn" data-theme-toggle aria-label="Use dark mode" title="Use dark mode"><span aria-hidden="true">☾</span></button>
    </nav>
  </div>
</header>
<main id="main">${body}</main>
<footer class="footer">
  <div class="wrap">
    <span>© ${new Date().getFullYear()} ${name}${mode() === 'demo' ? ' · Demo mode' : ''}</span>
    ${u.whiteLabel
      ? html`<span>Photo: Unsplash</span>`
      : html`<span>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>`}
  </div>
</footer>
<script src="${asset('js/htmx.min.js')}"></script>
<script src="${asset('js/kit.js')}"></script>
${scripts.map((s) => html`<script src="${asset(s)}"></script>`)}
</body>
</html>
`;
}

/** Unknown page. */
export function notFoundPage() {
  return layout({
    title: 'Not found',
    body: html`<div class="page"><div class="wrap">
  <div class="card" style="max-width: 560px">
    <h1 style="font-size: 28px">This page could not be found</h1>
    <p class="muted">The link may be old or mistyped.</p>
    <a class="btn" href="/">Back to home</a>
  </div>
</div></div>`,
  });
}
