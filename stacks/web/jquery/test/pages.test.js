// The server side of the pages: every page address answers with its HTML file, the head filled in for the kit (title
// with the app name, description, share preview, theme colours for light and dark), the scripts it loads exist, and
// unknown addresses get the themed 404. What the pages show is rendered in the browser: test/dom.test.js and
// test/matrix.test.js run them.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { root, theme } from '../src/kit.js';
import { tokens } from '../src/theme.js';
import { cleanup, liveMode, setup, startApp } from './helpers.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(setup);
afterEach(cleanup);

const html = (/** @type {string} */ s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const page = async (/** @type {string} */ path) => {
  const r = await app.request('GET', path, { headers: { Accept: 'text/html' } });
  return { ...r, has: (/** @type {string} */ s) => assert.ok(r.text.includes(s), `${path} should have ${s}`) };
};
const scripts = (/** @type {string} */ text) => [...text.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);

const PAGES = [
  ['/', '<title>Clinic</title>', ['/js/shop.js', '/js/home.js']],
  ['/book', '<title>Book · Clinic</title>', ['/js/book.js']],
  ['/visit/b_abc/waiting?t=x', '<title>Waiting room · Clinic</title>', ['/js/waiting.js']],
  ['/visit/b_abc?t=x', '<title>Video call · Clinic</title>', ['/js/shop.js', '/js/visit.js']],
  ['/host', '<title>Host dashboard · Clinic</title>', ['/js/host.js']],
  ['/host/session/s_abc', '<title>Host · Clinic</title>', ['/js/visit.js']],
];

describe('pages', () => {
  it('answer every page address with its HTML file and the kit in the head', async () => {
    const t = theme();
    for (const [path, title, own] of PAGES) {
      const r = await page(path);
      assert.equal(r.status, 200, path);
      assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
      assert.equal(r.headers.get('cache-control'), 'no-store');
      r.has(title);
      r.has(`<meta name="description" content="${html(t.texts.text2)}">`);
      r.has(`<meta property="og:title" content="${html(t.texts.text1)}">`);
      r.has(`<meta property="og:image" content="${app.base}/themes/clinic.jpg">`);
      r.has('<link rel="stylesheet" href="/css/kit.css">');
      r.has('<a class="skip" href="#main">Skip to content</a>');
      r.has('data-theme-toggle aria-label="Use dark mode"');
      assert.ok(!r.text.includes('<!-- kit:head -->'), path);
      // jQuery (vendored), the icons and the shared helpers, then the page's own scripts: every one of them is served.
      assert.deepEqual(scripts(r.text), ['/js/vendor/jquery-3.8.0.min.js', '/js/feather.js', '/js/kit.js', ...own], path);
      for (const src of scripts(r.text)) assert.ok(existsSync(join(root, 'public', src)), src);
    }
  });

  it('render nothing of the use case on the server: the body comes from GET /api/kit/config in the browser', async () => {
    const home = await page('/');
    assert.ok(!home.text.includes('class="hero"'));
    home.has('<p class="muted">Loading…</p>');
    (await page('/book')).has('<div id="book">');
    (await page('/host')).has('<div id="host">');
  });

  it('carry the theme colours for light and dark, and the scheme switch', async () => {
    const { light, dark } = tokens(theme());
    const home = await page('/');
    home.has(`:root{--primary:${light['--primary']}`);
    home.has(':root[data-scheme="dark"]{--primary:');
    home.has(`--bg:${dark['--bg']}`);
    home.has('prefers-color-scheme: dark');
    home.has("localStorage.getItem('kit-scheme')");
  });

  it('follow KIT_THEME and KIT_APP_NAME', async () => {
    for (const key of ['education', 'events', 'fitness', 'legal', 'petcare']) {
      process.env.KIT_THEME = key;
      const t = theme();
      const home = await page('/');
      home.has(`<title>${html(t.name)}</title>`);
      home.has(`<meta property="og:title" content="${html(t.texts.text1)}">`);
      home.has(`<meta name="description" content="${html(t.texts.text2 || t.summary)}">`);
      home.has(`/themes/${key}.jpg`);
    }
    process.env.KIT_APP_NAME = 'Northside Care';
    (await page('/book')).has('<title>Book · Northside Care</title>');
  });

  it('open the observer page only for use cases with the silent observer', async () => {
    let r = await page('/host/session/s_abc/observe');
    assert.equal(r.status, 404);
    r.has('This page could not be found');
    process.env.KIT_USE_CASE = 'quality-review';
    r = await page('/host/session/s_abc/observe');
    assert.equal(r.status, 200);
    r.has('<title>Observing · Clinic</title>');
    assert.deepEqual(scripts(r.text).slice(-1), ['/js/visit.js']);
  });

  it('answer unknown addresses with the themed 404', async () => {
    for (const path of ['/nowhere', '/visit/b.x', '/host/session/a%20b', '/js/missing.js', '/visit/b_1/waiting/more', '/book.html']) {
      const r = await page(path);
      assert.equal(r.status, 404, path);
      r.has('This page could not be found');
      r.has('class="brand"');
      r.has('<title>Not found · Clinic</title>');
      r.has('<script src="/js/kit.js"></script>');
    }
  });

  it('serve the theme photos, the styles, jQuery and the scripts', async () => {
    const photo = await app.request('GET', '/themes/clinic.jpg');
    assert.deepEqual([photo.status, photo.headers.get('content-type')], [200, 'image/jpeg']);
    for (const file of ['css/kit.css', 'js/vendor/jquery-3.8.0.min.js', 'js/feather.js', 'js/kit.js', 'js/home.js', 'js/book.js', 'js/waiting.js', 'js/visit.js', 'js/shop.js', 'js/host.js']) {
      const r = await app.request('GET', `/${file}`);
      assert.equal(r.status, 200, file);
      assert.match(String(r.headers.get('content-type')), file.endsWith('.css') ? /text\/css/ : /javascript/, file);
    }
    assert.ok((await app.request('GET', '/js/vendor/jquery-3.8.0.min.js')).text.startsWith('/*! jQuery v3.8.0'));
  });

  it('escape what goes into the head', async () => {
    process.env.KIT_THEME = 'my-brand';
    process.env.KIT_BRAND_NAME = `Ann's "Care" <b>`;
    const home = await page('/');
    home.has('<title>Ann&#x27;s &quot;Care&quot; &lt;b&gt;</title>');
    home.has('<meta property="og:site_name" content="Ann&#x27;s &quot;Care&quot; &lt;b&gt;">');
    assert.ok(!home.text.includes('<b>'));
  });

  it('look the same in live mode (the page reads the mode from the config)', async () => {
    liveMode();
    const home = await page('/');
    assert.equal(home.status, 200);
    home.has('<title>Clinic</title>');
    assert.equal((await app.request('GET', '/api/kit/config')).json.hostCodeHint, null);
  });
});
