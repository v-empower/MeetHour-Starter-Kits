// Every theme (the 22 dashboard themes and My brand) with every use case (18): 414 kits. Each renders its pages with
// the theme's texts and the use case's words, and GET /api/kit/config resolves both.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appName, catalog, fill, theme, useCase } from '$lib/server/kit';
import * as pages from '$lib/server/pages';
import { tokens } from '$lib/theme';
import Home from '../src/routes/+page.svelte';
import Book from '../src/routes/book/+page.svelte';
import Waiting from '../src/routes/visit/[id]/waiting/+page.svelte';
import Visit from '../src/routes/visit/[id]/+page.svelte';
import Host from '../src/routes/host/+page.svelte';
import { cleanup, html, kitData, renderPage, request, setup } from './helpers';

beforeEach(() => setup());
afterEach(cleanup);

const themes = (() => { setup(); const keys = [...catalog().themes.map((t) => t.key), 'my-brand']; cleanup(); return keys; })();
const useCases = (() => { setup(); const keys = Object.keys(catalog().useCases); cleanup(); return keys; })();

describe('every theme × every use case', () => {
  it('has 23 themes and 18 use cases', () => {
    expect(themes).toHaveLength(23);
    expect(useCases).toHaveLength(18);
  });

  for (const themeKey of themes) {
    it(`renders ${themeKey} with all ${useCases.length} use cases`, async () => {
      let checked = 0;
      for (const useCaseKey of useCases) {
        Object.assign(process.env, { KIT_THEME: themeKey, KIT_USE_CASE: useCaseKey });
        if (themeKey === 'my-brand') Object.assign(process.env, { KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9', KIT_BRAND_ACCENT: '#f59e0b' });
        const t = theme();
        const u = useCase();
        const what = `${themeKey} × ${useCaseKey}`;

        const home = renderPage(Home, pages.home());
        for (const s of [html(t.texts.text1), html(`${fill(u.copy.cta)} →`), `<title>${html(appName())}</title>`, `url(/${t.photo})`, `--primary:${tokens(t).light['--primary']}`]) {
          expect(home.html.includes(s), `${what}: ${s}`).toBe(true);
        }
        expect(home.body.includes('data-shop'), what).toBe(u.payment?.mode === 'products');
        expect(home.body.includes('Video meetings by <a href="https://meethour.io"'), what).toBe(!u.whiteLabel);

        const config = (await request('GET', '/api/kit/config')).json;
        expect([config.theme.key, config.useCase.key, config.payments?.mode ?? null], what).toEqual([themeKey, useCaseKey, u.payment?.mode ?? null]);
        expect(config.theme.texts.text1, what).toBeTruthy();

        const book = renderPage(Book, pages.book());
        expect(book.body.includes(html(fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title))), what).toBe(true);
        expect(kitData(book.body).flow, what).toBe(u.flow);

        const waiting = kitData(renderPage(Waiting, pages.waiting('b_1')).body);
        expect([waiting.flow, waiting.admit, Boolean(waiting.pay)], what).toEqual([u.flow, Boolean(u.admit), u.payment?.mode === 'booking']);

        const visit = renderPage(Visit, pages.visit('b_1'));
        expect(visit.body.includes(`Getting your ${html(u.session.noun)} ready…`), what).toBe(true);
        expect(visit.body.includes('id="kit-shop"'), what).toBe(u.payment?.mode === 'products');

        const host = kitData(renderPage(Host, pages.host()).body);
        expect([host.title, host.hostLabel, Boolean(host.observer), Boolean(host.shop)], what).toEqual([fill(u.copy.host.title), u.hostLabel, Boolean(u.observer), u.payment?.mode === 'products']);
        checked++;
      }
      expect(checked).toBe(18);
    });
  }
});
