// Every page renders with the theme and the use case's texts, and gives assets/js/*.js its #kit-data (the same page data
// as the Laravel kit, whose browser scripts these are).
const { after, afterEach, before, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { catalog, fill, root, theme, useCase, vars } = require('../api/lib/kit');
const { payments } = require('../api/lib/service');
const { icon } = require('../api/lib/icon');
const { tokens } = require('../api/lib/theme');
const { escapeHtml, scriptJson } = require('../api/lib/pages');
const { cleanup, liveMode, setup, startApp, writeKitConfig } = require('./helpers');

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(setup);
afterEach(cleanup);

const html = escapeHtml;
const page = async (/** @type {string} */ path) => {
  const r = await app.request('GET', path, { headers: { Accept: 'text/html' } });
  return { ...r, has: (/** @type {string} */ s) => assert.ok(r.text.includes(s), `${path} should have ${s}`), data: jsonOf(r.text, 'kit-data'), shop: jsonOf(r.text, 'kit-shop') };
};
function jsonOf(/** @type {string} */ text, /** @type {string} */ id) {
  const m = text.match(new RegExp(`<script type="application/json" id="${id}">(.*?)</script>`, 's'));
  return m ? JSON.parse(m[1]) : null;
}
const useCaseKeys = JSON.parse(readFileSync(join(root, 'kit', 'catalog.json'), 'utf8')).useCases;

describe('pages', () => {
  for (const key of Object.keys(useCaseKeys)) {
    it(`render for the ${key} use case`, async () => {
      process.env.KIT_USE_CASE = key;
      const u = useCase();
      const t = theme();
      const paid = u.payment?.mode === 'booking';
      const sells = u.payment?.mode === 'products';
      const pay = paid ? { pay: u.copy.pay, payments: payments(), icons: { pay: icon('credit-card', 22) } } : { pay: null, payments: null };

      const home = await page('/');
      assert.equal(home.status, 200);
      assert.equal(home.headers.get('content-type'), 'text/html; charset=utf-8');
      assert.equal(home.headers.get('cache-control'), 'no-store');
      for (const s of [t.texts.text1, t.texts.features_title, t.texts.video_title, `${fill(u.copy.cta)} →`]) home.has(html(s));
      for (const s of ['How it works', 'url(/themes/clinic.jpg)', 'Demo mode: sample data and a 10-minute test meeting', 'class="feather feather-', '/css/kit.css?v=', '/js/kit.js?v=', '<title>Clinic</title>']) home.has(s);
      assert.equal(home.data, null); // the home page has no page data; the shop has its own
      // Use cases that sell show the shop on the home page (assets/js/shop.js), its products rendered on the server.
      assert.equal(home.text.includes('data-shop'), sells);
      assert.equal(home.text.includes('/js/shop.js?v='), sells);
      assert.deepEqual(home.shop, sells ? { copy: u.copy.shop, pay: u.copy.pay, provider: 'test', vars: vars() } : null);
      if (sells) {
        home.has('<section class="section shop-section" id="shop"');
        home.has(html(u.copy.pay.test));
        for (const p of /** @type {any[]} */ (u.products)) home.has(`data-product="${p.id}"`);
      }

      const book = await page('/book');
      book.has('<title>Book · Clinic</title>');
      book.has('id="book-form"');
      book.has(html(fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title)));
      book.has('/js/book.js?v=');
      assert.deepEqual(book.data, { flow: u.flow, copy: u.copy.book, vars: vars(), timezone: 'UTC' });

      const waiting = await page('/visit/b_abc/waiting?t=x');
      waiting.has('id="waiting"');
      waiting.has('/js/waiting.js?v=');
      waiting.has('<title>Waiting room · Clinic</title>');
      assert.deepEqual(waiting.data, { id: 'b_abc', admit: Boolean(u.admit), flow: u.flow, copy: { ...u.copy.waiting, done: u.copy.book.done ?? '', doneText: u.copy.book.doneText ?? '' }, vars: vars(), timezone: 'UTC',
        demoNote: u.copy.demo.booked, ...pay });

      const visit = await page('/visit/b_abc?t=x');
      visit.has(`Getting your ${u.session.noun} ready…`);
      visit.has('/js/visit.js?v=');
      assert.deepEqual(visit.data, { id: 'b_abc', role: 'guest', copy: u.copy.visit, vars: vars(), timezone: 'UTC', ...pay });
      assert.equal(visit.text.includes('<section class="shop-panel card" id="shop"'), sells);
      assert.equal(visit.text.includes('/js/shop.js?v='), sells);

      const host = await page('/host');
      host.has('<title>Host dashboard · Clinic</title>');
      host.has('id="host"');
      host.has('/js/host.js?v=');
      assert.deepEqual(host.data, {
        title: fill(u.copy.host.title), flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, vars: vars(), timezone: 'UTC', hint: 'demo',
        hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session, live: false, colors: { primary: t.colors.primary, dark: t.colors.dark, accent: t.colors.accent },
        plan: u.plan, planBadge: u.plan === 'webinar' ? u.copy.plan.webinar : null, paidBookings: paid, pay: u.copy.pay, payProvider: u.payment ? 'test' : null,
        shop: sells ? u.copy.shop : null, observer: u.observer ? u.copy.observer : null, scheduledLabel: 'Scheduled on Meet Hour',
      });

      const session = await page('/host/session/s_abc');
      session.has('Starting…');
      session.has('<title>Host · Clinic</title>');
      assert.deepEqual(session.data, { id: 's_abc', role: 'host', hostLabel: u.hostLabel, vars: vars(), copy: {} });

      const observe = await page('/host/session/s_abc/observe');
      if (u.observer) {
        assert.equal(observe.status, 200);
        observe.has(`<title>${html(u.copy.observer.title)} · Clinic</title>`);
        assert.deepEqual(observe.data, { id: 's_abc', role: 'observer', hostLabel: u.hostLabel, vars: vars(), copy: {}, observer: u.copy.observer, icons: { observer: icon('eye-off', 20) } });
      } else {
        assert.equal(observe.status, 404);
      }

      // White-label kits drop the Meet Hour line.
      assert.equal(home.text.includes('Video meetings by <a href="https://meethour.io"'), !u.whiteLabel);
    });
  }

  it('show the shop products with their prices, pictures from kit.config.json, and the Stripe provider', async () => {
    writeKitConfig({ theme: 'clinic', useCase: 'live-shopping', products: [{ id: 'x1', name: 'Poster <b>', description: 'A3 print', price: 900, image: 'https://cdn.example.com/p.png' }, { id: 'x2', name: 'Tea', price: 1250, currency: 'eur' }, { id: 'x3', name: 'Yen', price: 500, currency: 'JPY' }] });
    let home = await page('/');
    home.has('<img src="https://cdn.example.com/p.png" alt="">');
    home.has('<h3>Poster &lt;b&gt;</h3>');
    home.has('<strong class="price">$9.00</strong>');
    home.has('<strong class="price">€12.50</strong>');
    home.has('<strong class="price">¥500</strong>');
    home.has('aria-label="Quantity: Tea"');
    home.has('<option value="10">10</option>');
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    home = await page('/');
    assert.equal(home.shop.provider, 'stripe');
    assert.ok(!home.text.includes('<p class="pay-note">')); // no test-payment notice with Stripe
    assert.equal((await page('/host')).data.payProvider, 'stripe');
  });

  it('follow KIT_THEME', async () => {
    for (const key of ['education', 'events', 'fitness', 'legal']) {
      process.env.KIT_THEME = key;
      const t = theme();
      const home = await page('/');
      home.has(`url(/themes/${key}.jpg)`);
      home.has(html(t.texts.text1));
      home.has(`<title>${html(t.name)}</title>`);
      home.has(`<meta name="description" content="${html(t.texts.text2 || t.summary)}">`);
    }
  });

  it('carry the theme colours for light and dark, and the scheme switch', async () => {
    const { light, dark } = tokens(theme());
    const home = await page('/');
    home.has(`:root{--primary:${light['--primary']}`);
    home.has(':root[data-scheme="dark"]{--primary:');
    home.has(`--bg:${dark['--bg']}`);
    home.has('prefers-color-scheme: dark');
    home.has("localStorage.getItem('kit-scheme')");
    home.has('data-theme-toggle aria-label="Use dark mode"');
  });

  it('have header links that follow the use case', async () => {
    let home = await page('/');
    home.has('href="/book">Book a video visit</a>');
    home.has('href="/host">Clinician</a>');
    home.has('href="/book">Book a video visit →</a>');
    home.has('<a class="skip" href="#main">Skip to content</a>');
    home.has('aria-label="Clinic, home"');
    process.env.KIT_USE_CASE = 'webinar';
    home = await page('/');
    home.has('href="/host">Organiser</a>');
  });

  it('give the scripts what live mode changes', async () => {
    liveMode();
    const host = await page('/host');
    assert.equal(host.data.hint, null);
    assert.equal(host.data.live, true);
    assert.equal((await page('/visit/b_1/waiting')).data.demoNote, null); // live mode schedules at booking
    assert.ok(!(await page('/')).text.includes('Demo mode: sample data'));
    assert.ok(!(await page('/')).text.includes('· Demo mode'));
  });

  it('answer unknown pages with a themed 404', async () => {
    for (const path of ['/nowhere', '/visit/b.x', '/host/session/a%20b', '/js/missing.js', '/favicon.ico']) {
      const r = await page(path);
      assert.equal(r.status, 404, path);
      r.has('This page could not be found');
      r.has('class="brand"');
      r.has('<title>Not found · Clinic</title>');
    }
  });

  it('serve the theme photos, the styles and the scripts', async () => {
    const photo = await app.request('GET', '/themes/clinic.jpg');
    assert.deepEqual([photo.status, photo.headers.get('content-type')], [200, 'image/jpeg']);
    for (const file of ['css/kit.css', 'js/kit.js', 'js/book.js', 'js/waiting.js', 'js/visit.js', 'js/host.js', 'js/shop.js']) assert.equal((await app.request('GET', `/${file}`)).status, 200, file);
  });

  it('use the Laravel kit browser files as they are', () => {
    // stacks/web/laravel/public is next to this stack in the starter kits repository; kits carry only this copy.
    const laravel = join(root, '..', 'laravel', 'public');
    let compared = 0;
    for (const file of ['css/kit.css', 'js/kit.js', 'js/book.js', 'js/waiting.js', 'js/visit.js', 'js/host.js', 'js/shop.js']) {
      try {
        assert.equal(readFileSync(join(root, 'assets', file), 'utf8'), readFileSync(join(laravel, file), 'utf8'), file);
        compared++;
      } catch (e) {
        if (/** @type {any} */ (e).code !== 'ENOENT') throw e;
      }
    }
    assert.ok(compared === 0 || compared === 7);
  });

  it('escape page text the way React does', async () => {
    process.env.KIT_THEME = 'my-brand';
    process.env.KIT_BRAND_NAME = `Ann's "Care" <b>`;
    const home = await page('/');
    home.has('<title>Ann&#x27;s &quot;Care&quot; &lt;b&gt;</title>');
    assert.ok(!home.text.includes('<b>'));
  });

  it('write page data that cannot end its script element', () => {
    const out = scriptJson({ name: '</script><script>alert(1)</script>', amp: 'a & b', line: '\u2028' });
    assert.ok(!out.includes('</script>') && !out.includes('<') && !out.includes('&'));
    assert.deepEqual(JSON.parse(out), { name: '</script><script>alert(1)</script>', amp: 'a & b', line: '\u2028' });
  });

  it('show no EJS code', async () => {
    for (const key of Object.keys(catalog().useCases)) {
      process.env.KIT_USE_CASE = key;
      for (const path of ['/', '/book', '/visit/b_1/waiting', '/visit/b_1', '/host', '/host/session/s_1']) {
        const r = await page(path);
        assert.ok(!/<%|%>/.test(r.text), `${key} ${path}`);
      }
    }
  });
});
