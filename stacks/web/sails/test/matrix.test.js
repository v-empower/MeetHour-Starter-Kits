// Every theme (the 22 dashboard themes and My brand) with every use case (18): 414 kits. Each renders its pages with
// the theme's texts and the use case's words, and GET /api/kit/config resolves both.
const { after, afterEach, before, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { appName, catalog, fill, theme, useCase } = require('../api/lib/kit');
const { escapeHtml: html } = require('../api/lib/pages');
const { cleanup, setup, startApp } = require('./helpers');

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
before(async () => { app = await startApp(); });
after(() => app.close());
beforeEach(setup);
afterEach(cleanup);

const dataOf = (/** @type {string} */ text) => {
  const m = text.match(/<script type="application\/json" id="kit-data">(.*?)<\/script>/s);
  return m ? JSON.parse(m[1]) : null;
};

describe('every theme × every use case', () => {
  it('has 23 themes and 18 use cases', () => {
    setup();
    assert.equal(catalog().themes.length + 1, 23);
    assert.equal(Object.keys(catalog().useCases).length, 18);
    cleanup();
  });

  const themes = (() => { setup(); const k = [...catalog().themes.map((t) => t.key), 'my-brand']; cleanup(); return k; })();
  const useCases = (() => { setup(); const k = Object.keys(catalog().useCases); cleanup(); return k; })();

  for (const themeKey of themes) {
    it(`renders ${themeKey} with all ${useCases.length} use cases`, async () => {
      let checked = 0;
      for (const useCaseKey of useCases) {
        Object.assign(process.env, { KIT_THEME: themeKey, KIT_USE_CASE: useCaseKey });
        if (themeKey === 'my-brand') Object.assign(process.env, { KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9', KIT_BRAND_ACCENT: '#f59e0b' });
        const t = theme();
        const u = useCase();
        const what = `${themeKey} × ${useCaseKey}`;

        const home = await app.request('GET', '/', { headers: { Accept: 'text/html' } });
        assert.equal(home.status, 200, what);
        for (const s of [html(t.texts.text1), html(`${fill(u.copy.cta)} →`), `<title>${html(appName())}</title>`, `url(/${t.photo})`]) assert.ok(home.text.includes(s), `${what}: ${s}`);
        assert.equal(home.text.includes('data-shop'), u.payment?.mode === 'products', what);
        assert.equal(home.text.includes('Video meetings by <a href="https://meethour.io"'), !u.whiteLabel, what);

        const config = (await app.request('GET', '/api/kit/config')).json;
        assert.deepEqual([config.theme.key, config.useCase.key, config.payments?.mode ?? null], [themeKey, useCaseKey, u.payment?.mode ?? null], what);
        assert.ok(config.theme.texts.text1, what);

        const book = await app.request('GET', '/book', { headers: { Accept: 'text/html' } });
        assert.equal(book.status, 200, what);
        assert.ok(book.text.includes(html(fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title))), what);
        assert.equal(dataOf(book.text).flow, u.flow, what);

        const waiting = dataOf((await app.request('GET', '/visit/b_1/waiting?t=x', { headers: { Accept: 'text/html' } })).text);
        assert.deepEqual([waiting.flow, waiting.admit, Boolean(waiting.pay)], [u.flow, Boolean(u.admit), u.payment?.mode === 'booking'], what);

        const visit = await app.request('GET', '/visit/b_1?t=x', { headers: { Accept: 'text/html' } });
        assert.ok(visit.text.includes(`Getting your ${html(u.session.noun)} ready…`), what);

        const host = dataOf((await app.request('GET', '/host', { headers: { Accept: 'text/html' } })).text);
        assert.deepEqual([host.title, host.hostLabel, Boolean(host.observer), Boolean(host.shop)], [fill(u.copy.host.title), u.hostLabel, Boolean(u.observer), u.payment?.mode === 'products'], what);
        checked++;
      }
      assert.equal(checked, 18);
    });
  }
});
