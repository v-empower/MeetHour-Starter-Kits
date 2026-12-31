// The pages as the server renders them (page frame included): theme colours, texts, the #kit-data each script reads,
// the payment step, the shop, the observer page, and white-label credits.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isHttpError } from '@sveltejs/kit';
import { fill, theme, useCase } from '$lib/server/kit';
import * as pages from '$lib/server/pages';
import { tokens } from '$lib/theme';
import Home from '../src/routes/+page.svelte';
import Book from '../src/routes/book/+page.svelte';
import Waiting from '../src/routes/visit/[id]/waiting/+page.svelte';
import Visit from '../src/routes/visit/[id]/+page.svelte';
import Host from '../src/routes/host/+page.svelte';
import HostSession from '../src/routes/host/session/[id]/+page.svelte';
import { load as observeLoad } from '../src/routes/host/session/[id]/observe/+page.server';
import { csr } from '../src/routes/+layout.server';
import { cleanup, html, kitData, liveMode, renderPage, setup } from './helpers';

beforeEach(() => setup());
afterEach(cleanup);

const scripts = (out: string) => [...out.matchAll(/<script src="\/(js\/[\w.]+)\?v=[^"]*"><\/script>/g)].map((m) => m[1]);

describe('page frame', () => {
  it('is rendered on the server only, with the theme colours for light, system dark and the dark switch', () => {
    expect(csr).toBe(false);
    const { head, body } = renderPage(Home, pages.home());
    const { light, dark } = tokens(theme());
    expect(head).toContain(`<style>:root{--primary:${light['--primary']}`);
    expect(head).toContain(`--bg:${dark['--bg']}`);
    expect(head).toContain("localStorage.getItem('kit-scheme')");
    expect(head).toMatch(/<link rel="stylesheet" href="\/css\/kit\.css\?v=[^"]+"\/?>/);
    expect(head).toContain('<title>Clinic</title>');
    expect(head).toContain(`<meta name="description" content="${theme().texts.text2}"`);
    expect(body).toContain('aria-label="Clinic, home"');
    expect(body).toContain('class="feather feather-heart"'); // the theme icon
    expect(body).toContain('data-theme-toggle');
    expect(body).toContain('<a href="/book">Book a video visit</a>');
    expect(body).toContain('<a href="/host">Clinician</a>');
    expect(body).toContain('Demo mode');
    expect(body).toContain('Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a>');
    expect(scripts(body)).toEqual(['js/kit.js']);
  });

  it('white-label kits name no video provider; live mode drops the demo notes; a brand logo replaces the icon', () => {
    process.env.KIT_USE_CASE = 'white-label';
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Acme', KIT_BRAND_LOGO_URL: 'https://cdn.example/logo.png' });
    liveMode();
    const { body } = renderPage(Home, pages.home());
    expect(body).not.toContain('Video meetings by');
    expect(body).not.toContain('https://meethour.io');
    expect(body).toContain('Photo: Unsplash');
    expect(body).not.toContain('Demo mode');
    expect(body).toContain('<img src="https://cdn.example/logo.png" alt=""');
  });
});

describe('pages', () => {
  it('home: hero photo and texts, call to action, features, steps and the band', () => {
    const t = theme();
    const { body } = renderPage(Home, pages.home());
    expect(body).toContain(`style="background-image: url(/${t.photo})"`);
    for (const s of [t.texts.title, t.texts.text1, t.texts.text2, t.texts.features_title, t.texts.video_title, t.summary, useCase().summary]) expect(body).toContain(html(s));
    for (const [title] of [...t.texts.features, ...t.texts.videofeatures]) expect(body).toContain(html(title));
    for (const [title] of useCase().copy.steps) expect(body).toContain(html(fill(title)));
    expect(body).toContain(`<a class="btn" href="/book">${html(fill(useCase().copy.cta))} →</a>`);
    expect(body).not.toContain('data-shop');
  });

  it('home of a use case without booking pages sends people to the host dashboard', () => {
    process.env.KIT_USE_CASE = 'team-meetings';
    const u = useCase();
    expect(pages.home().cta.href).toBe(u.pages.includes('book') ? '/book' : '/host');
  });

  it('book: the form of each flow and its data for static/js/book.js', () => {
    for (const [uc, marker] of [['telehealth', 'data-days'], ['classroom', 'data-sessions'], ['webinar', 'data-sessions'], ['support', 'data-details']] as const) {
      process.env.KIT_USE_CASE = uc;
      const { body, head } = renderPage(Book, pages.book());
      expect(body, uc).toContain(marker);
      expect(body).toContain('id="book-form"');
      expect(head).toContain('<title>Book · Clinic</title>');
      expect(kitData(body)).toMatchObject({ flow: useCase().flow, timezone: 'UTC', vars: { noun: useCase().session.noun } });
      expect(scripts(body)).toEqual(['js/kit.js', 'js/book.js']);
      expect(/<input[^>]*id="email"[^>]*required/.test(body), uc).toBe(uc !== 'support');
    }
  });

  it('waiting room: admit, the demo note and the payment step data', () => {
    let data = kitData(renderPage(Waiting, pages.waiting('b_1')).body);
    expect(data).toMatchObject({ id: 'b_1', admit: true, flow: 'one_to_one', pay: null, payments: null });
    expect(data.demoNote).toBe(useCase().copy.demo!.booked);
    expect(data.copy.done).toBe(useCase().copy.book.done);
    process.env.KIT_USE_CASE = 'paid-sessions';
    data = kitData(renderPage(Waiting, pages.waiting('b_2')).body);
    expect(data).toMatchObject({ admit: false, pay: { button: 'Pay {amount}' }, payments: { provider: 'test', mode: 'booking', price: 2500 } });
    expect(data.icons.pay).toContain('feather-credit-card');
    liveMode();
    expect(kitData(renderPage(Waiting, pages.waiting('b_3')).body).demoNote).toBeNull();
  });

  it('visit: the meeting page, with the shop under it when the use case sells', () => {
    let { body, head } = renderPage(Visit, pages.visit('b_1'));
    expect(body).toContain(`Getting your ${useCase().session.noun} ready…`);
    expect(head).toContain('<title>Video call · Clinic</title>');
    expect(kitData(body)).toMatchObject({ id: 'b_1', role: 'guest', copy: useCase().copy.visit });
    expect(scripts(body)).toEqual(['js/kit.js', 'js/visit.js']);
    process.env.KIT_USE_CASE = 'live-shopping';
    ({ body } = renderPage(Visit, pages.visit('b_2')));
    expect(body).toContain('class="shop-panel card"');
    expect(body).toContain('id="kit-shop"');
    expect(scripts(body)).toEqual(['js/kit.js', 'js/visit.js', 'js/shop.js']);
  });

  it('host dashboard: its data for static/js/host.js (plan badge, payments, orders, observer, Scheduled on Meet Hour)', () => {
    let data = kitData(renderPage(Host, pages.host()).body);
    expect(data).toMatchObject({ title: 'Clinician dashboard', hint: 'demo', admit: true, live: false, plan: 'developer', planBadge: null, paidBookings: false, shop: null, observer: null, scheduledLabel: 'Scheduled on Meet Hour' });
    process.env.KIT_USE_CASE = 'live-shopping';
    data = kitData(renderPage(Host, pages.host()).body);
    expect(data).toMatchObject({ plan: 'webinar', planBadge: useCase().copy.plan!.webinar, shop: { orders: 'Orders' }, payProvider: 'test' });
    process.env.KIT_USE_CASE = 'quality-review';
    liveMode();
    data = kitData(renderPage(Host, pages.host()).body);
    expect(data).toMatchObject({ observer: { button: 'Observe silently' }, hint: null, live: true });
  });

  it('host session and the silent observer page (404 for use cases without an observer)', async () => {
    const host = renderPage(HostSession, pages.hostSession('s_1')!);
    expect(kitData(host.body)).toMatchObject({ id: 's_1', role: 'host', hostLabel: 'Clinician' });
    expect(host.head).toContain('<title>Host · Clinic</title>');
    expect(() => observeLoad({ params: { id: 's_1' } } as any)).toThrow();
    try { observeLoad({ params: { id: 's_1' } } as any); } catch (e) { expect(isHttpError(e) && e.status).toBe(404); }
    process.env.KIT_USE_CASE = 'quality-review';
    const data = await observeLoad({ params: { id: 's_2' } } as any);
    const observer = renderPage(HostSession, data as any);
    expect(kitData(observer.body)).toMatchObject({ id: 's_2', role: 'observer', observer: { visible: 'Demo: the observer is visible to others.' } });
    expect(observer.head).toContain('<title>Observing · Clinic</title>');
  });

  it('writes page data so nothing in it can end its script element', () => {
    process.env.KIT_USE_CASE = 'telehealth';
    const { body } = renderPage(Waiting, { ...pages.waiting('b_1'), page: { id: '</script><script>alert(1)</script>' } });
    expect(body).not.toContain('</script><script>alert(1)');
    expect(kitData(body).id).toBe('</script><script>alert(1)</script>');
  });
});
