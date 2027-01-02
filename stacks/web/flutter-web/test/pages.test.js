// Every page address answers the Flutter app's index.html with the page's title, the theme's colours (light and dark),
// the loading screen and the page text for browsers without JavaScript; unknown addresses answer it with 404 (the app
// shows the themed "not found" page); the theme photos, kit.css and the Flutter build are served.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { catalog, fill, root, theme, useCase } from '../src/kit.js';
import { tokens } from '../src/theme.js';
import { cleanup, liveMode, setup, startApp } from './helpers.js';

/** A Flutter build: index.html as flutter build web writes it from app/web/index.html, and its script. */
const build = mkdtempSync(join(tmpdir(), 'kit-flutter-build-'));
writeFileSync(join(build, 'index.html'), readFileSync(join(root, 'app', 'web', 'index.html'), 'utf8').replace('$FLUTTER_BASE_HREF', '/'));
writeFileSync(join(build, 'main.dart.js'), '// the app');
mkdirSync(join(build, 'canvaskit'));
writeFileSync(join(build, 'canvaskit', 'canvaskit.wasm'), 'wasm');

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => {
  process.env.KIT_APP_DIR = build;
  app = await startApp();
});
after(() => {
  app.close();
  delete process.env.KIT_APP_DIR;
  rmSync(build, { recursive: true, force: true });
});
beforeEach(() => {
  setup();
  process.env.KIT_APP_DIR = build;
});
afterEach(cleanup);

const html = (/** @type {string} */ s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const page = async (/** @type {string} */ path) => {
  const r = await app.request('GET', path, { headers: { Accept: 'text/html' } });
  return { ...r, has: (/** @type {string} */ s) => assert.ok(r.text.includes(s), `${path} should have ${s}`) };
};

describe('pages', () => {
  it('answer every page address with the app, its title and the theme colours', async () => {
    for (const [path, title] of [['/', 'Clinic'], ['/book', 'Book · Clinic'], ['/visit/b_abc/waiting?t=x', 'Waiting room · Clinic'], ['/visit/b_abc?t=x', 'Video call · Clinic'],
      ['/host', 'Host dashboard · Clinic'], ['/host?tab=orders', 'Host dashboard · Clinic'], ['/host/session/s_abc?observe=1', 'Host · Clinic']]) {
      const r = await page(path);
      assert.equal(r.status, 200, path);
      assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
      assert.equal(r.headers.get('cache-control'), 'no-store');
      r.has(`<title>${title}</title>`);
      r.has('<base href="/">');
      r.has('<script src="flutter_bootstrap.js" async></script>');
      r.has(`:root{--primary:${tokens(theme()).light['--primary']}`);
      r.has('/css/kit.css?v=');
      r.has('id="kit-boot"');
      assert.ok(!r.text.includes('<!--kit:'), path);
    }
  });

  it('put the home page text in the page for browsers without JavaScript, for every use case', async () => {
    for (const key of Object.keys(catalog().useCases)) {
      process.env.KIT_USE_CASE = key;
      const u = useCase();
      const t = theme();
      const home = await page('/');
      for (const s of [t.texts.title, t.texts.text1, t.texts.text2, `${fill(u.copy.cta)} →`]) home.has(html(s));
      home.has(`href="${u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host'}"`);
      home.has('<noscript>');
      home.has('Demo mode: sample data and a 10-minute test meeting');
      home.has(`<meta name="description" content="${html(t.texts.text2)}">`);
    }
  });

  it('follow KIT_THEME, and My brand with KIT_BRAND_*', async () => {
    for (const key of ['education', 'events', 'fitness', 'legal']) {
      process.env.KIT_THEME = key;
      const home = await page('/');
      home.has(html(theme().texts.text1));
      home.has(`<title>${html(theme().name)}</title>`);
    }
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Acme Health', KIT_BRAND_PRIMARY: '#1f6feb' });
    const home = await page('/book');
    home.has('<title>Book · Acme Health</title>');
    home.has(`--primary:${tokens(theme()).light['--primary']}`);
  });

  it('carry light, system dark and switch dark colours, and the switch choice before the app starts', async () => {
    const { dark } = tokens(theme());
    const home = await page('/');
    home.has(':root[data-scheme="dark"]{--primary:');
    home.has(`--bg:${dark['--bg']}`);
    home.has('prefers-color-scheme: dark');
    home.has("localStorage.getItem('kit-scheme')");
  });

  it('drop the demo line in live mode', async () => {
    liveMode();
    const home = await page('/');
    assert.ok(!home.text.includes('Demo mode'));
  });

  it('answer unknown addresses with 404 and the app (its themed not-found page)', async () => {
    for (const path of ['/nowhere', '/visit/b.x', '/host/session/a%20b', '/index.html', '/visit/b_1/waiting/more']) {
      const r = await page(path);
      assert.equal(r.status, 404, path);
      r.has('<title>Not found · Clinic</title>');
      r.has('This page could not be found');
      r.has('flutter_bootstrap.js');
    }
  });

  it('serve the theme photos, kit.css and the Flutter build', async () => {
    const photo = await app.request('GET', '/themes/clinic.jpg');
    assert.deepEqual([photo.status, photo.headers.get('content-type')], [200, 'image/jpeg']);
    assert.equal((await app.request('GET', '/css/kit.css')).status, 200);
    const script = await app.request('GET', '/main.dart.js');
    assert.equal(script.status, 200);
    assert.equal(script.text, '// the app');
    assert.equal((await app.request('GET', '/canvaskit/canvaskit.wasm')).status, 200);
  });

  it('say how to build the pages when app/build/web is missing', async () => {
    process.env.KIT_APP_DIR = join(build, 'missing');
    const home = await page('/');
    assert.equal(home.status, 200);
    home.has('The pages are not built yet');
    home.has(html(theme().texts.text1));
  });

  it('escape page text the way React does', async () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: `Ann's "Care" <b>` });
    const home = await page('/');
    home.has('<title>Ann&#x27;s &quot;Care&quot; &lt;b&gt;</title>');
    assert.ok(!home.text.includes('<b>'));
  });
});
