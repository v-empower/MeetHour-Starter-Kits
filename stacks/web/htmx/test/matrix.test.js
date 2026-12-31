// Every theme (the 22 dashboard themes and My brand) with every use case (18): 414 kits. Each renders its pages (parsed
// with jsdom) with the theme's texts and photo and the use case's words and flow, every hx- attribute on them is a real
// route, and GET /api/kit/config resolves both.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { appName, catalog, fill, theme, useCase } from '../src/lib/kit.js';
import * as kit from '../src/lib/service.js';
import { cleanup, setup, startApp } from './helpers.js';
import { hxElements, hxRequest, parse, routeExists } from './hx.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(setup);
afterEach(cleanup);

const keys = (() => {
  setup();
  const out = { themes: [...catalog().themes.map((t) => t.key), 'my-brand'], useCases: Object.keys(catalog().useCases) };
  cleanup();
  return out;
})();

async function doc(/** @type {string} */ path, /** @type {Record<string, string>} */ headers = {}) {
  const r = await app.request('GET', path, { headers: { Accept: 'text/html', ...headers } });
  assert.equal(r.status, 200, path);
  return parse(r.text);
}

const text = (/** @type {Document} */ d, /** @type {string} */ selector) => (d.querySelector(selector)?.textContent ?? '').trim();

function routesOk(/** @type {Document} */ d, /** @type {string} */ what) {
  for (const el of hxElements(d)) {
    const { method, url } = hxRequest(el);
    assert.ok(routeExists(app.routes, method, url), `${what}: ${method} ${url}`);
  }
}

describe('every theme × every use case', () => {
  it('has 23 themes and 18 use cases', () => {
    assert.equal(keys.themes.length, 23);
    assert.equal(keys.useCases.length, 18);
  });

  for (const themeKey of keys.themes) {
    it(`renders ${themeKey} with all ${keys.useCases.length} use cases`, async () => {
      let checked = 0;
      for (const useCaseKey of keys.useCases) {
        Object.assign(process.env, { KIT_THEME: themeKey, KIT_USE_CASE: useCaseKey });
        if (themeKey === 'my-brand') Object.assign(process.env, { KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9', KIT_BRAND_ACCENT: '#f59e0b' });
        rmSync(/** @type {string} */ (process.env.KIT_STORE_PATH), { force: true });
        const t = theme();
        const u = useCase();
        const what = `${themeKey} × ${useCaseKey}`;

        const home = await doc('/');
        assert.equal(text(home, 'title'), appName(), what);
        assert.equal(text(home, '.hero h1'), t.texts.text1, what);
        assert.equal(text(home, '.hero .kicker'), t.texts.title, what);
        assert.ok(home.querySelector('.hero')?.getAttribute('style')?.includes(`url(/${t.photo})`), what);
        assert.equal(text(home, '.hero .actions .btn'), `${fill(u.copy.cta)} →`, what);
        assert.equal(home.querySelectorAll('#how .card').length, u.copy.steps.length, what);
        assert.equal(Boolean(home.querySelector('[data-shop]')), u.payment?.mode === 'products', what);
        assert.equal(text(home, '.footer').includes('Video meetings by Meet Hour'), !u.whiteLabel, what);
        routesOk(home, `${what} /`);

        const config = (await app.request('GET', '/api/kit/config')).json;
        assert.deepEqual([config.theme.key, config.useCase.key, config.payments?.mode ?? null], [themeKey, useCaseKey, u.payment?.mode ?? null], what);
        if (themeKey === 'my-brand') assert.equal(config.appName, 'Bright Dental', what);

        const book = await doc('/book');
        assert.equal(text(book, '.page-head h1'), fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title), what);
        assert.equal(Boolean(book.querySelector('.days')), u.flow === 'one_to_one', what);
        assert.equal(Boolean(book.querySelector('[data-sessions]')), u.flow === 'group' || u.flow === 'webinar', what);
        routesOk(book, `${what} /book`);

        // A booking (classes, webinars, the queue: no free time to find), and its waiting room.
        const r = u.flow === 'one_to_one' ? null
          : await kit.createBooking({ name: 'Matrix Guest', email: 'matrix@example.com', ...(u.flow === 'queue' ? {} : { sessionId: kit.sessions().sessions[0]?.id }) });
        if (r) {
          const waiting = await doc(`/visit/${r.booking.id}/waiting?t=${r.guestToken}`);
          assert.equal(Boolean(waiting.querySelector('[data-pay-step]')), u.payment?.mode === 'booking', what);
          assert.equal(text(waiting, '#waiting-status aside h2'), r.session.title, what);
          routesOk(waiting, `${what} waiting`);
        }

        const visit = await doc('/visit/b_1?t=x');
        assert.equal(text(visit, '#visit'), `Getting your ${u.session.noun} ready…`, what);

        const host = await doc('/host', { Cookie: `kit_host=${kit.hostCookieValue()}` });
        assert.equal(text(host, '.page-head h1'), fill(u.copy.host.title), what);
        assert.equal(Boolean(host.querySelector('#tab-orders')), u.payment?.mode === 'products', what);
        assert.equal(Boolean(host.querySelector('[data-observe]')), Boolean(u.observer), what);
        assert.equal(text(host, '.nav a[href="/host"]'), u.hostLabel, what);
        routesOk(host, `${what} /host`);
        checked++;
      }
      assert.equal(checked, 18);
    });
  }
});
