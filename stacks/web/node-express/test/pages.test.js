// Every page renders with the theme and the use case's texts, and gives public/js/*.js its #kit-data.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, fill, theme, useCase, vars } from '../src/kit.js';
import { payments } from '../src/service.js';
import { icon } from '../src/icon.js';
import { tokens } from '../src/theme.js';
import { scriptJson } from '../src/pages.js';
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
  return { ...r, has: (/** @type {string} */ s) => assert.ok(r.text.includes(s), `${path} should have ${s}`), data: kitData(r.text) };
};
function kitData(/** @type {string} */ text) {
  const m = text.match(/<script type="application\/json" id="kit-data">(.*?)<\/script>/s);
  return m ? JSON.parse(m[1]) : null;
}

describe('pages', () => {
  for (const key of Object.keys(JSON.parse(JSON.stringify((() => { setup(); const k = catalog().useCases; cleanup(); return k; })())))) {
    it(`render for the ${key} use case`, async () => {
      process.env.KIT_USE_CASE = key;
      const u = useCase();
      const t = theme();
      const home = await page('/');
      assert.equal(home.status, 200);
      assert.equal(home.headers.get('content-type'), 'text/html; charset=utf-8');
      for (const s of [t.texts.text1, t.texts.features_title, t.texts.video_title, `${fill(u.copy.cta)} →`]) home.has(html(s));
      for (const s of ['How it works', 'url(/themes/clinic.jpg)', 'Demo mode: sample data and a 10-minute test meeting', 'class="feather feather-', '/css/kit.css?v=', '/js/kit.js?v=', '<title>Clinic</title>']) home.has(s);
      const sells = u.payment?.mode === 'products';
      const shop = sells ? { copy: u.copy.shop, pay: u.copy.pay, provider: 'test', icon: key === 'fundraising' ? 'heart' : 'shopping-bag', iconSvg: icon(key === 'fundraising' ? 'heart' : 'shopping-bag') } : null;
      // Use cases that sell show the shop on the home page (public/js/shop.js).
      assert.deepEqual(home.data, sells ? { shop } : null);
      assert.equal(home.text.includes('<section class="section" id="shop">'), sells);
      assert.equal(home.text.includes('/js/shop.js?v='), sells);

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
        payments: payments(), payCopy: u.copy.pay, demoNote: u.copy.demo.booked });

      const visit = await page('/visit/b_abc?t=x');
      visit.has(`Getting your ${u.session.noun} ready…`);
      visit.has('/js/visit.js?v=');
      assert.deepEqual(visit.data, { id: 'b_abc', role: 'guest', copy: u.copy.visit, vars: vars(), shop });
      assert.equal(visit.text.includes('/js/shop.js?v='), sells);

      const host = await page('/host');
      host.has('<title>Host dashboard · Clinic</title>');
      host.has('id="host"');
      host.has('/js/host.js?v=');
      assert.deepEqual(host.data, {
        title: fill(u.copy.host.title), flow: u.flow, admit: Boolean(u.admit), copy: u.copy.host, vars: vars(), timezone: 'UTC', hint: 'demo',
        hostLabel: u.hostLabel, guestLabel: u.guestLabel, session: u.session, live: false, colors: { primary: t.colors.primary, dark: t.colors.dark, accent: t.colors.accent },
        sells, observer: Boolean(u.observer), planBadge: u.plan === 'webinar' ? u.copy.plan.webinar : null, shopCopy: u.copy.shop, payCopy: u.copy.pay, observerCopy: u.copy.observer,
        scheduledLabel: 'Scheduled on Meet Hour',
      });

      const session = await page('/host/session/s_abc');
      session.has('Starting…');
      assert.deepEqual(session.data, { id: 's_abc', role: 'host', hostLabel: u.hostLabel, vars: vars(), copy: {}, observerCopy: u.copy.observer });

      // White-label kits drop the Meet Hour line.
      assert.equal(home.text.includes('Video meetings by <a href="https://meethour.io"'), !u.whiteLabel);
    });
  }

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
    for (const path of ['/nowhere', '/visit/b.x', '/host/session/a%20b', '/js/missing.js']) {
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
    for (const file of ['css/kit.css', 'js/kit.js', 'js/book.js', 'js/waiting.js', 'js/visit.js', 'js/host.js']) assert.equal((await app.request('GET', `/${file}`)).status, 200, file);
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
});
