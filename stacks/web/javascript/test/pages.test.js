// The server's side of the pages (src/pages.js): each page URL answers its HTML file with this kit's <head> lines (title,
// description, theme colours, the config), unknown addresses the themed 404, and the browser files are served.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalog, root, theme } from '../src/kit.js';
import { tokens } from '../src/theme.js';
import { scriptJson } from '../src/pages.js';
import { cleanup, liveMode, setup, startApp } from './helpers.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(setup);
afterEach(cleanup);

const page = (/** @type {string} */ path) => app.request('GET', path, { headers: { Accept: 'text/html' } });
/** The config a page carries (<script type="application/json" id="kit-config">). */
const pageConfig = (/** @type {string} */ text) => JSON.parse(/<script type="application\/json" id="kit-config">(.*?)<\/script>/s.exec(text)?.[1] ?? 'null');
const script = (/** @type {string} */ text) => /import \{ start \} from '\/js\/pages\/([\w-]+)\.js';/.exec(text)?.[1];

describe('pages', () => {
  it('answer every page address with its HTML file, titled "<page> · <app>", and its script', async () => {
    for (const [path, title, name] of [['/', 'Clinic', 'home'], ['/book', 'Book · Clinic', 'book'], ['/visit/b_1/waiting?t=x', 'Waiting room · Clinic', 'waiting'],
      ['/visit/b_1?t=x', 'Video call · Clinic', 'visit'], ['/host', 'Host dashboard · Clinic', 'host'], ['/host?tab=settings', 'Host dashboard · Clinic', 'host'],
      ['/host/session/s_1', 'Host · Clinic', 'host-session']]) {
      const r = await page(path);
      assert.equal(r.status, 200, path);
      assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.ok(r.text.includes(`<title>${title}</title>`), path);
      assert.equal(script(r.text), name, path);
      assert.ok(r.text.includes('<link rel="stylesheet" href="/css/kit.css">'));
      assert.ok(!r.text.includes('<!--kit-head-->'));
    }
  });

  it('carry the answer of GET /api/kit/config, the description and the theme colours for light and dark', async () => {
    const r = await page('/');
    const api = await app.request('GET', '/api/kit/config');
    assert.deepEqual(pageConfig(r.text), api.json);
    const t = theme();
    assert.ok(r.text.includes(t.texts.text1), 'the hero text is in the page (the theme check finds it)');
    assert.ok(r.text.includes(`<meta name="description" content="${t.texts.text2}">`));
    const { light, dark } = tokens(t);
    assert.ok(r.text.includes(`:root{--primary:${light['--primary']}`));
    assert.ok(r.text.includes(`:root[data-scheme="dark"]{--primary:${dark['--primary']}`));
    assert.ok(r.text.includes('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"])'));
    assert.ok(r.text.includes("localStorage.getItem('kit-scheme')"), 'the kept light / dark choice applies before the first paint');
  });

  it('follow KIT_THEME and KIT_USE_CASE for every theme', async () => {
    for (const key of [...catalog().themes.map((x) => x.key), 'my-brand']) {
      process.env.KIT_THEME = key;
      process.env.KIT_USE_CASE = 'webinar';
      const r = await page('/');
      const c = pageConfig(r.text);
      assert.equal(c.theme.key, key);
      assert.equal(c.useCase.key, 'webinar');
      assert.ok(r.text.includes(theme().texts.text1.slice(0, 24)), key);
    }
  });

  it('serve the observer page only to use cases with a silent observer', async () => {
    assert.equal((await page('/host/session/s_1/observe')).status, 404);
    process.env.KIT_USE_CASE = 'quality-review';
    const r = await page('/host/session/s_1/observe');
    assert.equal(r.status, 200);
    assert.ok(r.text.includes('<title>Observing · Clinic</title>'));
    assert.equal(script(r.text), 'host-session');
  });

  it('answer unknown addresses with the themed 404', async () => {
    for (const path of ['/nowhere', '/visit/b.x', '/host/session/a%20b', '/js/missing.js', '/visit/b_1/waiting/more']) {
      const r = await page(path);
      assert.equal(r.status, 404, path);
      assert.ok(r.text.includes('This page could not be found'), path);
      assert.ok(r.text.includes('<title>Not found · Clinic</title>'), path);
      assert.equal(script(r.text), 'not-found');
      assert.equal(pageConfig(r.text).theme.key, 'clinic');
    }
  });

  it('never give the host code to a page in live mode', async () => {
    liveMode();
    const r = await page('/host');
    assert.equal(pageConfig(r.text).hostCodeHint, null);
    assert.ok(!r.text.includes('live-code'));
  });

  it('escape the title and keep the config inside its script element', async () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: `Ann's "Care" </script><b>` });
    const r = await page('/');
    assert.ok(r.text.includes('<title>Ann&#x27;s &quot;Care&quot; &lt;/script&gt;&lt;b&gt;</title>'));
    assert.equal(pageConfig(r.text).appName, `Ann's "Care" </script><b>`);
    const out = scriptJson({ name: '</script><script>alert(1)</script>', amp: 'a & b', line: '\u2028' });
    assert.ok(!out.includes('<') && !out.includes('>') && !out.includes('\u2028'));
    assert.deepEqual(JSON.parse(out), { name: '</script><script>alert(1)</script>', amp: 'a & b', line: '\u2028' });
  });

  it('serve the styles, the page scripts and the theme photos', async () => {
    const photo = await app.request('GET', '/themes/clinic.jpg');
    assert.deepEqual([photo.status, photo.headers.get('content-type')], [200, 'image/jpeg']);
    const css = await app.request('GET', '/css/kit.css');
    assert.deepEqual([css.status, css.headers.get('cache-control')], [200, 'no-cache']);
    const scripts = ['kit.js', 'feather.js', 'layout.js', 'meeting.js', 'payment.js', 'shop.js', 'host-settings.js', ...readdirSync(join(root, 'public/js/pages')).map((f) => `pages/${f}`)];
    for (const file of scripts) {
      const r = await app.request('GET', `/js/${file}`);
      assert.equal(r.status, 200, file);
      assert.match(String(r.headers.get('content-type')), /javascript/, file);
    }
    // Every page file names a script that exists.
    for (const file of readdirSync(join(root, 'pages'))) {
      const name = script(readFileSync(join(root, 'pages', file), 'utf8'));
      assert.ok(name && scripts.includes(`pages/${name}.js`), file);
    }
  });

  it('use live Meet Hour addresses only', () => {
    const staging = ['meethour', 'org'].join('.'); // (spelled out, this file would name it)
    for (const dir of ['src', 'public/js', 'public/js/pages', 'pages', 'test']) {
      for (const file of readdirSync(join(root, dir)).filter((f) => /\.(js|html)$/.test(f))) {
        assert.ok(!readFileSync(join(root, dir, file), 'utf8').includes(staging), `${dir}/${file}`);
      }
    }
  });
});
