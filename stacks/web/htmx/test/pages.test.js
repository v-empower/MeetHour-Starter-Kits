// Every page renders on the server with the theme and the use case's texts (the same pages and markup as the Laravel
// kit, whose kit.css and kit.js these pages use as they are), with htmx and the hx- attributes each page needs.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalog, fill, root, theme, useCase } from '../src/lib/kit.js';
import * as kit from '../src/lib/service.js';
import { tokens } from '../src/lib/theme.js';
import { escapeHtml as html } from '../src/views/html.js';
import { cleanup, fakeDemo, fakeLive, firstFreeSlot, liveMode, setup, startApp, writeKitConfig } from './helpers.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(setup);
afterEach(cleanup);

const HOST = () => ({ Cookie: `kit_host=${kit.hostCookieValue()}` });

const page = async (/** @type {string} */ path, /** @type {Record<string, string>} */ headers = {}) => {
  const r = await app.request('GET', path, { headers: { Accept: 'text/html', ...headers } });
  return { ...r, has: (/** @type {string} */ s) => assert.ok(r.text.includes(s), `${path} should have ${s}`), lacks: (/** @type {string} */ s) => assert.ok(!r.text.includes(s), `${path} should not have ${s}`) };
};

/** A booking of the use case's kind. */
async function booking() {
  const u = useCase();
  const input = u.flow === 'one_to_one' ? { startsAt: firstFreeSlot(kit) } : u.flow === 'queue' ? {} : { sessionId: kit.sessions().sessions[0].id };
  return kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', ...input });
}

describe('pages', () => {
  for (const key of Object.keys(catalog().useCases)) {
    it(`render for the ${key} use case`, async () => {
      process.env.KIT_USE_CASE = key;
      const u = useCase();
      const t = theme();
      const paid = u.payment?.mode === 'booking';
      const sells = u.payment?.mode === 'products';

      const home = await page('/');
      assert.equal(home.status, 200);
      assert.equal(home.headers.get('content-type'), 'text/html; charset=UTF-8');
      assert.equal(home.headers.get('cache-control'), 'no-store');
      for (const s of [t.texts.text1, t.texts.features_title, t.texts.video_title, `${fill(u.copy.cta)} →`]) home.has(html(s));
      for (const s of ['How it works', 'url(/themes/clinic.jpg)', 'Demo mode: sample data and a 10-minute test meeting', 'class="feather feather-', '/css/kit.css?v=',
        '/js/htmx.min.js?v=', '/js/kit.js?v=', '<title>Clinic</title>', '<meta name="htmx-config"']) home.has(s);
      home.lacks('/js/meeting.js');
      // Use cases that sell show the shop on the home page, its products rendered on the server.
      assert.equal(home.text.includes('data-shop'), sells);
      if (sells) {
        home.has('<section class="section shop-section" id="shop"');
        home.has(html(u.copy.pay?.test));
        home.has('hx-post="/shop/orders"');
        for (const p of /** @type {any[]} */ (u.products)) home.has(`data-buy="${p.id}"`);
      }
      // White-label kits drop the Meet Hour line.
      assert.equal(home.text.includes('Video meetings by <a href="https://meethour.io"'), !u.whiteLabel);

      const book = await page('/book');
      book.has('<title>Book · Clinic</title>');
      book.has('id="book-form"');
      book.has('hx-post="/book"');
      book.has(html(fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title)));
      if (u.flow === 'one_to_one') {
        book.has('hx-get="/book/picker?date=');
        assert.equal((book.text.match(/class="day"/g) ?? []).length, 7);
        book.has('<input type="hidden" name="startsAt" value="">');
      } else if (u.flow === 'group' || u.flow === 'webinar') {
        book.has('hx-get="/book/picker?session=');
        book.has(`<input type="hidden" name="sessionId" value="${kit.sessions().sessions[0].id}">`);
      } else {
        book.lacks('id="picker"');
        book.has('style="max-width: 560px"');
      }

      const { booking: b, guestToken } = await booking();
      const waiting = await page(`/visit/${b.id}/waiting?t=${guestToken}`);
      waiting.has('<title>Waiting room · Clinic</title>');
      waiting.has(`hx-headers="{&quot;X-Booking-Token&quot;:&quot;${guestToken}&quot;}"`);
      waiting.has(`hx-get="/visit/${b.id}/waiting/status?v=`);
      waiting.has('hx-trigger="every 4s"');
      waiting.has(html(u.copy.demo?.booked));
      assert.equal(waiting.text.includes(`hx-post="/visit/${b.id}/pay"`), paid);
      assert.equal(waiting.text.includes(`hx-post="/visit/${b.id}/checkin"`), Boolean(u.admit) && b.status === 'booked');
      if (paid) waiting.has(html(u.copy.pay?.test));

      const visit = await page(`/visit/${b.id}?t=${guestToken}`);
      visit.has('<title>Video call · Clinic</title>');
      visit.has(`Getting your ${html(u.session.noun)} ready…`);
      visit.has(`hx-post="/visit/${b.id}/join" hx-trigger="load"`);
      visit.has('/js/meeting.js?v=');
      assert.equal(visit.text.includes('<section class="shop-panel card" id="shop"'), sells);

      const signIn = await page('/host');
      signIn.has('<title>Host dashboard · Clinic</title>');
      signIn.has('hx-post="/host/login"');
      signIn.has('In demo mode it is <code>demo</code>.');
      signIn.has('value="demo"');

      const host = await page('/host', HOST());
      host.has(`<h1>${html(fill(u.copy.host.title))}</h1>`);
      host.has('hx-post="/host/logout"');
      for (const tab of ['today', 'settings', 'webhooks', 'contacts', 'recordings']) host.has(`hx-get="/host/tab/${tab}"`);
      assert.equal(host.text.includes('hx-get="/host/tab/orders"'), sells);
      assert.equal(host.text.includes('class="badge plan" data-plan="webinar"'), u.plan === 'webinar');
      assert.equal(host.text.includes('data-observe="'), Boolean(u.observer));
      assert.equal(host.text.includes('id="add-session"'), u.flow === 'group' || u.flow === 'webinar');
      host.has('hx-get="/host/today?v=');

      const session = await page('/host/session/s_abc', HOST());
      session.has('Starting…');
      session.has('<title>Host · Clinic</title>');
      session.has('hx-post="/host/session/s_abc/join" hx-trigger="load"');
      assert.deepEqual([(await page('/host/session/s_abc')).status, (await page('/host/session/s_abc')).headers.get('location')], [303, '/host']);

      const observe = await page('/host/session/s_abc/observe', HOST());
      if (u.observer) {
        assert.equal(observe.status, 200);
        observe.has(`<title>${html(u.copy.observer?.title)} · Clinic</title>`);
        observe.has('hx-post="/host/session/s_abc/observe"');
      } else {
        assert.equal(observe.status, 404);
      }
    });
  }

  it('opens a host tab straight from the address, only the tabs the use case has', async () => {
    for (const [useCaseKey, tab, marker] of [['telehealth', 'settings', 'id="settings-form"'], ['telehealth', 'webhooks', 'id="webhooks-panel"'], ['telehealth', 'orders', 'id="today-lists"'],
      ['live-shopping', 'orders', 'id="orders-list"'], ['telehealth', 'contacts', 'hx-get="/host/list/contacts"'], ['telehealth', 'nope', 'id="today-lists"']]) {
      process.env.KIT_USE_CASE = useCaseKey;
      const r = await page(`/host?tab=${tab}`, HOST());
      r.has(marker);
      r.has(`aria-selected="true" data-tab="${['nope', 'orders'].includes(tab) && useCaseKey === 'telehealth' ? 'today' : tab}"`);
    }
  });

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
    home.has('hx-include="#shop-buyer, #qty-2"');
    home.has('<p class="pay-note">');
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    home = await page('/');
    home.lacks('<p class="pay-note">'); // no test-payment notice with Stripe
    (await page('/host?tab=orders', HOST())).has('with Stripe Checkout.');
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

  it('say what live mode changes', async () => {
    liveMode();
    fakeLive();
    const signIn = await page('/host');
    signIn.lacks('In demo mode');
    signIn.has('autocomplete="current-password" value=""');
    const { booking: b, guestToken } = await booking();
    (await page(`/visit/${b.id}/waiting?t=${guestToken}`)).lacks('Demo mode: no Meet Hour account');
    const host = await page('/host', { 'X-Host-Code': 'live-code' });
    host.has('Live: meetings on your Meet Hour account.');
    host.has('<span class="badge">Scheduled on Meet Hour</span>');
    const settings = await page('/host?tab=settings', { 'X-Host-Code': 'live-code' });
    settings.has('<input type="radio" name="configSource" value="account" checked> My account&#x27;s Config Settings</label>');
    settings.has('<fieldset id="config-fields" style="border: 0; padding: 0; margin: 0" disabled>');
    (await page('/')).lacks('Demo mode: sample data');
    (await page('/')).lacks('· Demo mode');
  });

  it('answer unknown pages with a themed 404', async () => {
    for (const path of ['/nowhere', '/visit/b.x', '/visit/b.x/waiting', '/host/session/a%20b', '/js/missing.js', '/shop/orders']) {
      const r = await page(path);
      assert.equal(r.status, 404, path);
      r.has('This page could not be found');
      r.has('class="brand"');
      r.has('<title>Not found · Clinic</title>');
    }
  });

  it('serve the theme photos, the styles, htmx and the meeting script', async () => {
    const photo = await app.request('GET', '/themes/clinic.jpg');
    assert.deepEqual([photo.status, photo.headers.get('content-type')], [200, 'image/jpeg']);
    for (const file of ['css/kit.css', 'js/kit.js', 'js/htmx.min.js', 'js/meeting.js', 'favicon.ico']) assert.equal((await app.request('GET', `/${file}`)).status, 200, file);
    for (const file of ['kit.config.json', 'kit/catalog.json', 'package.json', 'server.js', 'src/app.js']) assert.equal((await app.request('GET', `/${file}`)).status, 404, file);
  });

  it('use the Laravel kit styles and browser helpers as they are', () => {
    // stacks/web/laravel/public is next to this stack in the starter kits repository; kits carry only this copy.
    const laravel = join(root, '..', 'laravel', 'public');
    let compared = 0;
    for (const file of ['css/kit.css', 'js/kit.js']) {
      try {
        assert.equal(readFileSync(join(root, 'public', file), 'utf8'), readFileSync(join(laravel, file), 'utf8'), file);
        compared++;
      } catch (e) {
        if (/** @type {any} */ (e).code !== 'ENOENT') throw e;
      }
    }
    assert.ok(compared === 0 || compared === 2);
  });

  it('escape page text the way React does', async () => {
    process.env.KIT_THEME = 'my-brand';
    process.env.KIT_BRAND_NAME = `Ann's "Care" <b>`;
    const home = await page('/');
    home.has('<title>Ann&#x27;s &quot;Care&quot; &lt;b&gt;</title>');
    home.lacks('<b>');
  });

  it('answer the meeting fragment with the join for the embed', async () => {
    fakeDemo();
    process.env.KIT_USE_CASE = 'booking';
    const { booking: b, guestToken } = await booking();
    const r = await app.request('POST', `/visit/${b.id}/join`, { headers: { 'HX-Request': 'true', 'X-Booking-Token': guestToken }, raw: '', form: {} });
    assert.equal(r.status, 200);
    assert.ok(r.text.includes('<div class="meeting" data-testid="meeting" data-meeting data-join="{&quot;domain&quot;:&quot;meethour.io&quot;'));
    assert.ok(r.text.includes('Demo meeting · ends '));
    assert.ok(r.text.includes(`hx-get="/visit/${b.id}/left"`));
    const wrong = await app.request('POST', `/visit/${b.id}/join`, { headers: { 'HX-Request': 'true', 'X-Booking-Token': 'nope' }, form: {} });
    assert.ok(wrong.text.includes('This booking was not found.'));
    assert.ok(wrong.text.includes('role="alert"'));
  });

  it('say why the meeting could not open when demo meetings are not available', async () => {
    process.env.KIT_USE_CASE = 'booking';
    const { booking: b, guestToken } = await booking();
    const r = await app.request('POST', `/visit/${b.id}/join`, { headers: { 'HX-Request': 'true', 'X-Booking-Token': guestToken }, form: {} });
    assert.ok(r.text.includes('Demo meetings are not available right now'));
    assert.ok(r.text.includes('(Meet Hour dashboard › Developers)'));
  });
});
