// The pages, rendered with Astro's container API: the same content and order as the Laravel and Next.js kits, the
// page data public/js/*.js reads (#kit-data), and the use case features (payment step, shop, observer, plan badge).
import { describe, expect, it } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import NotFoundPage from '../src/pages/404.astro';
import Book from '../src/pages/book.astro';
import Host from '../src/pages/host/index.astro';
import HostSession from '../src/pages/host/session/[id].astro';
import Observe from '../src/pages/host/session/[id]/observe.astro';
import Home from '../src/pages/index.astro';
import Visit from '../src/pages/visit/[id].astro';
import Waiting from '../src/pages/visit/[id]/waiting.astro';
import * as KitEndpoint from '../src/pages/api/kit/[...path].ts';
import { catalog, fill } from '../src/lib/server/kit';
import { BASE, escapeHtml, pageData, render, reset, useKit } from './helpers';

useKit();

describe('home', () => {
  it('shows the theme\'s banner, texts and sections, the call to action and the credits', async () => {
    const t = catalog().themes.find((x) => x.key === 'clinic')!;
    const u = catalog().useCases.telehealth;
    const { status, html } = await render(Home);
    expect(status).toBe(200);
    expect(html).toContain('<title>Clinic</title>');
    expect(html).toContain('background-image: url(/themes/clinic.jpg)');
    expect(html).toContain('Demo mode: sample data and a 10-minute test meeting');
    for (const text of [t.texts.title, t.texts.text1, t.texts.features_title, t.texts.video_title, u.summary, `${fill(u.copy.cta)} →`]) expect(html).toContain(escapeHtml(text));
    expect(html).toContain('href="/book"');
    expect(html).toContain('Video meetings by <a href="https://meethour.io"');
    expect(html.indexOf('id="how"')).toBeGreaterThan(html.indexOf(escapeHtml(t.texts.features_title)));
    expect(html).toContain('/css/kit.css');
    expect(html).toContain('/js/kit.js');
    expect(html).not.toContain('data-shop');
    expect(html).toContain('@media (prefers-color-scheme: dark)');
    expect(html).toContain('data-theme-toggle');
  });
  it('shows the shop for use cases that sell, with the test payment note', async () => {
    reset({ KIT_USE_CASE: 'live-shopping' });
    const { html } = await render(Home);
    expect(html).toContain('data-shop');
    expect(html).toContain('id="kit-shop"');
    expect(html).toContain(escapeHtml(catalog().useCases['live-shopping'].copy.pay!.test));
    expect(html).toContain(`data-buy="${catalog().useCases['live-shopping'].products![0].id}"`);
    expect(html).toContain('/js/shop.js');
  });
  it('drops the "Video meetings by Meet Hour" line for white-label kits', async () => {
    reset({ KIT_USE_CASE: 'white-label' });
    expect((await render(Home)).html).not.toContain('Video meetings by');
  });
});

describe('booking page', () => {
  it('shows free times for one-to-one, a timetable for classes and webinars, and the queue form', async () => {
    let html = (await render(Book, '/book')).html;
    expect(html).toContain('data-slots');
    expect(html).toContain('Times in UTC.');
    expect(pageData(html)).toMatchObject({ flow: 'one_to_one', timezone: 'UTC', vars: { noun: catalog().useCases.telehealth.session.noun } });
    reset({ KIT_USE_CASE: 'classroom' });
    html = (await render(Book, '/book')).html;
    expect(html).toContain('data-sessions');
    expect(html).not.toContain('data-slots');
    reset({ KIT_USE_CASE: 'support' });
    html = (await render(Book, '/book')).html;
    expect(html).not.toContain('data-sessions');
    expect(html).toContain('max-width: 560px');
    expect(html).toMatch(/<input class="input" id="email"[^>]*type="email"[^>]*autocomplete="email">/);
    expect(html).toContain('/js/book.js');
  });
});

describe('waiting room and meeting pages', () => {
  it('gives the waiting room its texts, the demo note and, for paid bookings, the payment step data', async () => {
    let r = await render(Waiting, '/visit/b_1/waiting', { id: 'b_1' });
    expect(r.status).toBe(200);
    let data = pageData(r.html);
    expect(data).toMatchObject({ id: 'b_1', admit: true, flow: 'one_to_one', pay: null, payments: null, demoNote: catalog().useCases.telehealth.copy.demo!.booked });
    expect(data.copy.done).toBe(catalog().useCases.telehealth.copy.book.done);
    reset({ KIT_USE_CASE: 'paid-sessions' });
    r = await render(Waiting, '/visit/b_1/waiting', { id: 'b_1' });
    data = pageData(r.html);
    expect(data.pay).toEqual(catalog().useCases['paid-sessions'].copy.pay);
    expect(data.payments).toMatchObject({ provider: 'test', mode: 'booking', price: 2500 });
    expect(data.icons.pay).toContain('feather-credit-card');
  });
  it('embeds the meeting on the visit page (with the shop under it for use cases that sell)', async () => {
    let r = await render(Visit, '/visit/b_1', { id: 'b_1' });
    expect(r.html).toContain('<div id="visit">');
    expect(pageData(r.html)).toMatchObject({ id: 'b_1', role: 'guest' });
    expect(r.html).toContain('/js/visit.js');
    reset({ KIT_USE_CASE: 'live-shopping' });
    r = await render(Visit, '/visit/b_1', { id: 'b_1' });
    expect(r.html).toContain('class="shop-panel card"');
    expect(r.html.indexOf('/js/shop.js')).toBeLessThan(r.html.indexOf('/js/visit.js'));
  });
  it('answers 404 for an id that cannot exist', async () => {
    expect((await render(Visit, '/visit/a%20b', { id: 'a b' })).status).toBe(404);
    expect((await render(Waiting, '/visit/a.b/waiting', { id: 'a.b' })).status).toBe(404);
  });
});

describe('host pages', () => {
  it('gives the dashboard its texts, the demo hint and the use case features', async () => {
    let data = pageData((await render(Host, '/host')).html);
    expect(data).toMatchObject({ flow: 'one_to_one', admit: true, hint: 'demo', live: false, plan: 'developer', planBadge: null, paidBookings: false, shop: null, observer: null, scheduledLabel: catalog().useCases.telehealth.copy.demo!.scheduled });
    expect(data.title).toBe(fill(catalog().useCases.telehealth.copy.host.title));
    reset({ KIT_USE_CASE: 'live-shopping' });
    data = pageData((await render(Host, '/host')).html);
    expect(data.planBadge).toBe(catalog().useCases['live-shopping'].copy.plan!.webinar);
    expect(data.shop).toEqual(catalog().useCases['live-shopping'].copy.shop);
    reset({ KIT_USE_CASE: 'paid-sessions' });
    data = pageData((await render(Host, '/host')).html);
    expect([data.paidBookings, data.payProvider]).toEqual([true, 'test']);
    reset({ KIT_USE_CASE: 'quality-review' });
    expect(pageData((await render(Host, '/host')).html).observer).toEqual(catalog().useCases['quality-review'].copy.observer);
  });
  it('joins as host, and observes only in use cases with the silent observer', async () => {
    expect(pageData((await render(HostSession, '/host/session/s_1', { id: 's_1' })).html)).toMatchObject({ id: 's_1', role: 'host' });
    expect((await render(Observe, '/host/session/s_1/observe', { id: 's_1' })).status).toBe(404);
    reset({ KIT_USE_CASE: 'quality-review' });
    const r = await render(Observe, '/host/session/s_1/observe', { id: 's_1' });
    expect(r.status).toBe(200);
    expect(pageData(r.html)).toMatchObject({ id: 's_1', role: 'observer', observer: catalog().useCases['quality-review'].copy.observer });
    expect(pageData(r.html).icons.observer).toContain('feather-eye-off');
  });
  it('the not-found page', async () => {
    const r = await render(NotFoundPage, '/nope');
    expect(r.html).toContain('This page could not be found');
    expect(r.html).toContain('<title>Not found · Clinic</title>');
  });
});

describe('the Astro endpoint', () => {
  it('routes /api/kit/* to the kit API', async () => {
    const container = await AstroContainer.create();
    const res = await container.renderToResponse(KitEndpoint as any, { routeType: 'endpoint', request: new Request(`${BASE}/api/kit/health`), params: { path: 'health' } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, theme: 'clinic', useCase: 'telehealth' });
  });
});
