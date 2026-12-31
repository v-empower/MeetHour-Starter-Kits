// Every theme (the 22 dashboard themes and My brand) with every use case (18): 414 kits. Nuxt renders each page with
// the theme's texts and the use case's words from the kit API's own answers (server/utils, the same code as the
// server), and each page hands the browser scripts the data they need.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime';
import { clearNuxtData } from '#app';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Home from '~/pages/index.vue';
import Book from '~/pages/book.vue';
import Waiting from '~/pages/visit/[id]/waiting.vue';
import Visit from '~/pages/visit/[id]/index.vue';
import Host from '~/pages/host/index.vue';
import Observe from '~/pages/host/session/[id]/observe.vue';
import Layout from '~/layouts/default.vue';
import { bookData, hostData, shopData, waitingData } from '~/utils/pages';
import { configAnswer } from '../../server/utils/router';
import { products } from '../../server/utils/service';
import { catalog } from '../../server/utils/kit';
import { fillWith, varsFor } from '../../shared/utils/fill';
import type { ConfigAnswer } from '../../shared/types/kit';

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'kit-nuxt-pages-'));
  process.env.KIT_STORE_PATH = join(dir, 'store.json');
  for (const k of ['MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD', 'STRIPE_SECRET_KEY', 'KIT_PRICE', 'KIT_CURRENCY']) delete process.env[k];
  // The pages call the kit API with useFetch; here the answers come straight from the server code.
  registerEndpoint('/api/kit/config', () => configAnswer('http://localhost:3000'));
  registerEndpoint('/api/kit/products', () => products());
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Text as the DOM writes it in HTML (&amp; &lt; &gt;). */
const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function use(themeKey: string, useCaseKey: string) {
  for (const k of ['KIT_BRAND_NAME', 'KIT_BRAND_PRIMARY', 'KIT_BRAND_ACCENT']) delete process.env[k];
  Object.assign(process.env, { KIT_THEME: themeKey, KIT_USE_CASE: useCaseKey });
  if (themeKey === 'my-brand') Object.assign(process.env, { KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9', KIT_BRAND_ACCENT: '#f59e0b' });
  clearNuxtData();
}

const themes = [...catalog().themes.map((t) => t.key), 'my-brand'];
const useCases = Object.keys(catalog().useCases);

describe('every theme × every use case', () => {
  it('has 23 themes and 18 use cases', () => {
    expect(themes).toHaveLength(23);
    expect(useCases).toHaveLength(18);
  });

  for (const themeKey of themes) {
    it(`renders ${themeKey} with all ${useCases.length} use cases`, async () => {
      let checked = 0;
      for (const useCaseKey of useCases) {
        use(themeKey, useCaseKey);
        const kit: ConfigAnswer = configAnswer('http://localhost:3000');
        const t = kit.theme;
        const u = kit.useCase;
        const f = (s: string) => fillWith(s, varsFor(u));
        const what = `${themeKey} × ${useCaseKey}`;
        expect([t.key, u.key], what).toEqual([themeKey, useCaseKey]);
        const sells = u.payment?.mode === 'products';

        const home = (await mountSuspended(Home, { route: '/' })).html();
        for (const s of [t.texts.text1, `${f(u.copy.cta)} →`, t.texts.features_title, f(u.copy.steps[0]![0])]) expect(home, `${what}: ${s}`).toContain(html(s));
        expect(home.replace(/&quot;/g, ''), what).toContain(`url(/${t.photo})`); // the DOM quotes url("...")
        expect(home.includes('data-shop'), what).toBe(sells);

        const book = (await mountSuspended(Book, { route: '/book' })).html();
        expect(book, what).toContain(html(f(u.flow === 'queue' ? u.copy.cta : u.copy.book.title)));
        expect(book.includes('data-slots'), what).toBe(u.flow === 'one_to_one');
        expect(book.includes('data-sessions'), what).toBe(u.flow === 'group' || u.flow === 'webinar');
        expect(bookData(kit).flow, what).toBe(u.flow);

        expect((await mountSuspended(Waiting, { route: '/visit/b_1/waiting' })).html(), what).toContain('id="waiting"');
        const waiting = waitingData(kit, 'b_1');
        expect([waiting.flow, waiting.admit, Boolean(waiting.pay)], what).toEqual([u.flow, Boolean(u.admit), u.payment?.mode === 'booking']);

        const visit = (await mountSuspended(Visit, { route: '/visit/b_1' })).html();
        expect(visit, what).toContain(`Getting your ${html(u.session.noun)} ready…`);
        expect(visit.includes('data-shop'), what).toBe(sells);

        expect((await mountSuspended(Host, { route: '/host' })).html(), what).toContain('id="host"');
        const host = hostData(kit, products().products);
        expect([host.title, host.hostLabel, Boolean(host.observer), Boolean(host.shop), host.planBadge != null], what)
          .toEqual([f(u.copy.host.title), u.hostLabel, Boolean(u.observer), sells, u.plan === 'webinar']);

        const frame = (await mountSuspended(Layout, { route: '/', slots: { default: () => 'page' } })).html();
        expect(frame, what).toContain(html(kit.appName));
        expect(frame.includes('Video meetings by <a href="https://meethour.io"'), what).toBe(!u.whiteLabel);
        checked++;
      }
      expect(checked).toBe(18);
    });
  }
});

describe('use case features on the pages', () => {
  it('live shopping: the shop lists the products with prices and says test payments take no money', async () => {
    use('clinic', 'live-shopping');
    const kit = configAnswer('http://localhost:3000');
    const shop = shopData(kit, products().products)!;
    const page = (await mountSuspended(Home, { route: '/' })).html();
    for (const p of shop.products) expect(page).toContain(`data-product="${p.id}"`);
    expect(page).toContain(html(kit.useCase.copy.pay?.test ?? 'Test payment: no money is taken.'));
    expect(page).toContain('data-buy=');
  });

  it('quality review: the observer page renders; other use cases have none', async () => {
    use('clinic', 'quality-review');
    expect((await mountSuspended(Observe, { route: '/host/session/s_1/observe' })).html()).toContain('id="visit"');
    use('clinic', 'telehealth');
    const none = await mountSuspended(Observe, { route: '/host/session/s_1/observe' }).then((w) => w.html(), () => '');
    expect(none).not.toContain('id="visit"'); // 404 (the server renders the error page)
  });

  it('paid sessions: the waiting room data carries the payment step', () => {
    use('clinic', 'paid-sessions');
    const data = waitingData(configAnswer('http://localhost:3000'), 'b_1');
    expect(data.payments).toMatchObject({ provider: 'test', mode: 'booking', price: 2500, currency: 'USD' });
    expect(data.icons?.pay).toContain('feather-credit-card');
  });
});
