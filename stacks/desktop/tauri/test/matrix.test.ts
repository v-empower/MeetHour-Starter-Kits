// Every theme × every use case (kit/catalog.json: the 22 dashboard themes + "My brand", the 18 use cases), light and
// dark. Per cell, two layers:
//  1. the screen models (src/lib/screens.ts): what home, booking, waiting room, payment step, shop, meeting, host
//     dashboard and silent observer show, and the theme tokens' contrast in light and dark;
//  2. the screens themselves: the app (src/app.ts) draws each screen in a DOM (happy-dom) against a kit server built
//     from the catalog for that cell, in light and dark: the theme's CSS variables, the texts, the buttons per flow,
//     paying, buying, the meeting's External API arguments, the host dashboard, Observe silently, the credit line.
// One test per cell, named "<theme> × <use case>".
import { beforeAll, describe, expect, it } from 'vitest';
import { contrast, themeVars, tokens, type Tokens } from '../src/lib/theme';
import { demoCopy, formatMoney, observerCopy, payCopy, planCopy, resolvePayments, shopCopy } from '../src/lib/features';
import { IGNORED_FLAGS, OBSERVER_OFF, meetingOptions } from '../src/lib/join';
import { hasBooking } from '../src/lib/kit';
import {
  bookModel, catalogProducts, homeModel, hostModel, observeModel, payModel, seatsLabel, shopModel, visitModel, waitingModel,
} from '../src/lib/screens';
import { startApp } from '../src/app';
import { refreshServer, setSchemeChoice, state, useDesktop } from '../src/state';
import * as storage from '../src/lib/storage';
import { BRAND, GHOST, THEMES, USE_CASES, bookingFor, fakeServer, joinFor, kitFor, serverPayments, sessionFor, settle } from './harness';

/** Every text a model shows is there and filled in: no "{noun}" left, nothing undefined. */
function expectFilled(value: unknown, path = 'model'): void {
  if (typeof value === 'string') {
    if (/\{\w+\}/.test(value)) throw new Error(`${path} has an unfilled placeholder: "${value}"`);
    if (/\bundefined\b|\bnull\b|NaN/.test(value)) throw new Error(`${path} shows "${value}"`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => expectFilled(v, `${path}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) if (k !== 'options') expectFilled(v, `${path}.${k}`);
  }
}

const nonEmpty = (...texts: (string | null | undefined)[]) => {
  for (const t of texts) expect(typeof t === 'string' && t.trim().length > 0).toBe(true);
};

const READABLE: [string, keyof Tokens, keyof Tokens, number][] = [
  ['button text', 'onPrimary', 'primary', 4.5],
  ['body text', 'text', 'bg', 7],
  ['muted text on cards', 'muted', 'card', 4.5],
  ['links', 'link', 'card', 4.5],
  ['band text', 'bandText', 'bandBg', 4.5],
  ['waiting badge', 'waitText', 'waitBg', 4.5],
  ['live badge', 'liveText', 'liveBg', 4.5],
];

const off = (v: unknown) => v === false || v === 'false' || v === 0;

// ---- The DOM ----------------------------------------------------------------------------------------------------

let app: ReturnType<typeof startApp>;
const root = () => document.getElementById('app') as HTMLElement;
const $ = (sel: string) => root().querySelector<HTMLElement>(sel);
const $$ = (sel: string) => Array.from(root().querySelectorAll<HTMLElement>(sel));
const text = () => root().textContent ?? '';
const testId = (id: string) => $(`[data-testid="${id}"]`);

async function show(path: string): Promise<void> {
  app.go(path, { replace: true });
  await settle();
}

async function click(el: HTMLElement | null): Promise<void> {
  expect(el, 'element to click').not.toBeNull();
  el!.click();
  await settle();
}

function type(el: HTMLElement | null, value: string): void {
  expect(el).not.toBeNull();
  (el as HTMLInputElement).value = value;
}

/** Nothing on screen reads "undefined", "null", "NaN" or an unfilled "{placeholder}". */
function expectCleanScreen(where: string): void {
  const t = text();
  for (const bad of [/\bundefined\b/, /\bNaN\b/, /\{\w+\}/, /\[object Object\]/]) {
    if (bad.test(t)) throw new Error(`${where} shows ${bad}: …${t.slice(Math.max(0, t.search(bad) - 60), t.search(bad) + 60)}…`);
  }
}

/** The window's CSS variables are the theme's tokens for the scheme. */
function expectThemeVars(kit: ReturnType<typeof kitFor>, scheme: 'light' | 'dark'): void {
  const vars = themeVars(kit.theme, scheme);
  const style = document.documentElement.style;
  for (const name of ['--primary', '--on-primary', '--bg', '--text', '--card', '--link', '--band-bg']) {
    expect(style.getPropertyValue(name), `${scheme} ${name}`).toBe(vars[name]);
  }
  expect(document.documentElement.dataset.scheme).toBe(scheme);
}

beforeAll(() => {
  document.body.replaceChildren();
  const el = document.createElement('div');
  el.id = 'app';
  document.body.append(el);
  app = startApp(el);
});

describe('the catalog the matrix covers', () => {
  it('has 22 themes + My brand and 18 use cases', () => {
    expect(THEMES).toHaveLength(23);
    expect(USE_CASES).toHaveLength(18);
  });
});

describe.each(THEMES)('theme %s', (themeKey) => {
  it.each(USE_CASES)(`${themeKey} × %s`, async (useCaseKey) => {
    const kit = kitFor(themeKey, useCaseKey);
    const u = kit.useCase;
    expect(kit.theme.key).toBe(themeKey);
    expect(u.key).toBe(useCaseKey);
    if (themeKey === 'my-brand') {
      expect(kit.appName).toBe(BRAND.name);
      expect(kit.theme.colors.primary).toBe(BRAND.colors.primary);
    }
    const payments = resolvePayments(u, serverPayments(u));
    const sellsBookings = u.payment?.mode === 'booking';
    const sellsProducts = u.payment?.mode === 'products';

    // ---- 1. The models ----------------------------------------------------------------------------------------

    const tk = tokens(kit.theme);
    for (const scheme of ['light', 'dark'] as const) {
      for (const [what, fg, bg, ratio] of READABLE) {
        const value = contrast(tk[scheme][fg], tk[scheme][bg]);
        if (value < ratio) throw new Error(`${scheme}: ${what} ${tk[scheme][fg]} on ${tk[scheme][bg]} is ${value.toFixed(2)}:1, needs ${ratio}:1`);
      }
    }

    const home = homeModel(kit, payments);
    expectFilled(home, 'home');
    nonEmpty(home.kicker, home.title, home.lead, home.cta, home.featuresTitle, home.videoTitle);
    expect(home.ctaTarget).toBe(hasBooking(u) ? '/book' : '/host');
    expect(home.shop).toBe(sellsProducts);
    expect(home.credit.includes('Meet Hour')).toBe(!u.whiteLabel);

    if (home.ctaTarget === '/book') {
      const book = bookModel(u);
      expectFilled({ ...book, next: undefined }, 'book');
      expect(book.picker).toBe(u.flow === 'one_to_one' ? 'slots' : u.flow === 'queue' ? 'none' : 'sessions');
      expect(book.next(bookingFor(u))).toBe(sellsBookings ? '/pay/[id]' : '/waiting/[id]');
      if (book.picker === 'sessions') expect(seatsLabel(u, 3)).not.toMatch(/\{/);
    }

    const s = sessionFor(u);
    const first = waitingModel(u, bookingFor(u), s, payments, 'demo');
    expectFilled(first, 'waiting');
    expect(first.demoNote).toBe(demoCopy(u).booked);
    expect(waitingModel(u, bookingFor(u), s, payments, 'live').demoNote).toBeNull();
    if (sellsBookings) {
      expect(first.action).toBe('pay');
      expect(first.button).toBe(`Pay ${formatMoney(u.payment!.price!, u.payment!.currency)}`);
      expect(first.testNotice).toBe(payCopy(u).test);
      const pay = payModel(u, bookingFor(u), payments, 'demo');
      expectFilled(pay, 'pay');
      expect(pay.button).toBe(`Pay ${pay.amount}`);
    } else if (u.admit) {
      expect(first.action).toBe(u.flow === 'queue' ? 'wait' : 'checkin');
      expect(waitingModel(u, bookingFor(u, { status: 'admitted' }), s, payments).autoOpen).toBe(true);
    } else {
      expect(first.action).toBe('open');
    }

    if (sellsProducts) {
      const products = catalogProducts(u);
      expect(products.length).toBeGreaterThan(0);
      const shop = shopModel(u, payments, products);
      expectFilled({ ...shop, orderButton: undefined }, 'shop');
      expect(shop.orderButton(products[0], 2)).toBe(`${shop.buy} · ${formatMoney(products[0].price * 2, products[0].currency)}`);
      expect(shop.testNotice).toBe(payCopy(u).test);
    }

    const visit = visitModel(u, payments);
    expectFilled(visit, 'visit');
    expect(visit.shopButton !== null).toBe(sellsProducts);
    const options = meetingOptions(joinFor(u));
    for (const flag of IGNORED_FLAGS) expect(flag in options.flags).toBe(false);
    expect(options.options.configOverwrite.prejoinPageEnabled).toBe(!off(u.conference?.config?.prejoinPageEnabled));
    expect(options.options.configOverwrite.toolbarButtons).toEqual(u.conference?.toolbar ?? []);

    const host = hostModel(u, payments, 'live');
    expectFilled({ ...host, showWaiting: undefined, guestLine: undefined, scheduled: undefined }, 'host');
    expect(host.scheduled({ hasMeeting: true })).toBe(demoCopy(u).scheduled);
    expect(hostModel(u, payments, 'demo').scheduled({ hasMeeting: true })).toBeNull();
    expect(host.planBadge).toBe(u.plan === 'webinar' ? planCopy(u).webinar : null);
    expect(host.observe !== null).toBe(u.observer === true);
    expect(host.orders !== null).toBe(sellsProducts);

    if (u.observer) {
      const obs = observeModel(u, joinFor(u, { role: 'observer', observerVisible: true, conference: { toolbar: GHOST, config: {}, featureFlags: { 'invite.enabled': true } } }));
      expectFilled(obs, 'observe');
      expect(obs.notice).toBe(observerCopy(u).visible);
      for (const flag of OBSERVER_OFF) expect(obs.options.flags[flag]).toBe(false);
      expect(obs.options.options.configOverwrite.startWithAudioMuted).toBe(true);
    }

    // ---- 2. The screens, light and dark ------------------------------------------------------------------------

    for (const scheme of ['light', 'dark'] as const) {
      localStorage.clear();
      setSchemeChoice(scheme);
      const server = fakeServer(kit);
      useDesktop(server.desktop);
      state.settings = await server.desktop.settings();
      await refreshServer();
      expect(state.source).toBe('server');
      expect(state.kit.theme.key).toBe(themeKey);
      const where = `${themeKey} × ${useCaseKey} (${scheme})`;

      // Home.
      await show('/');
      expectThemeVars(kit, scheme);
      expect(testId('app-name')?.textContent).toBe(kit.appName);
      expect(testId('hero-title')?.textContent).toBe(kit.theme.texts.text1);
      expect(testId('cta')?.textContent).toContain(home.cta);
      expect(testId('demo-ribbon')).not.toBeNull();
      expect(testId('credit')?.textContent).toBe(home.credit);
      // White-label kits drop the "Video meetings by Meet Hour" line (texts may still name a Meet Hour account).
      expect(text().includes('by Meet Hour')).toBe(!u.whiteLabel);
      expect(testId('shop-section') !== null).toBe(sellsProducts);
      expectCleanScreen(`${where} home`);

      // Shop (live shopping, fundraising): buy the first product, a test payment.
      if (sellsProducts) {
        const p = catalogProducts(u)[0];
        await click(testId(`buy-open-${p.id}`));
        type(testId('order-name'), 'Jordan Reyes');
        type(testId('order-email'), 'jordan@example.com');
        await click(testId(`buy-${p.id}`));
        expect(testId('shop-note')?.textContent).toBe(shopCopy(u).ordered);
        expect(testId('device-orders')?.textContent).toContain(p.name);
        expect(testId('test-notice')?.textContent).toContain(payCopy(u).test);
        expect(server.requests.some((r) => r.method === 'POST' && r.path === '/api/kit/orders')).toBe(true);
      }

      // Booking by flow: slots, a timetable, or straight into the queue; the demo note.
      if (hasBooking(u)) {
        await show('/book');
        const book = bookModel(u);
        expect($('.page-head h1')?.textContent).toBe(book.title);
        expect(testId('demo-note')?.textContent).toBe(demoCopy(u).booked);
        if (book.picker === 'slots') {
          expect(testId('slots')).not.toBeNull();
          await click($('[data-testid="slots"] .slot:not([disabled])'));
        } else if (book.picker === 'sessions') {
          expect(testId('sessions')).not.toBeNull();
          expect(testId('session-s_1')?.textContent).toContain(seatsLabel(u, 3));
        } else {
          expect(testId('picker')).toBeNull();
        }
        type(testId('book-name'), 'Jordan Reyes');
        type(testId('book-email'), 'jordan@example.com');
        await click(testId('book-submit'));
        expectCleanScreen(`${where} book`);
        const posted = server.requests.find((r) => r.method === 'POST' && r.path === '/api/kit/bookings');
        expect(posted, `${where}: booked`).toBeDefined();
        if (u.flow === 'one_to_one') expect(posted!.body).toHaveProperty('startsAt');
        if (u.flow === 'group' || u.flow === 'webinar') expect((posted!.body as { sessionId: string }).sessionId).toBe('s_1');
        expect(storage.getBookingToken('b_1')).toBe('guest-token');
        expect(location.hash).toBe(sellsBookings ? '#/pay/b_1' : '#/waiting/b_1');
      } else {
        storage.saveBooking({ id: 'b_1', title: s.title, startsAt: s.startsAt, durationMin: s.durationMin, name: 'Jordan Reyes' }, 'guest-token');
      }

      // Paid bookings: unpaid, pay (test), paid, then Join opens the meeting.
      if (sellsBookings) {
        await show('/pay/b_1');
        expect(testId('pay-amount')?.textContent).toBe(formatMoney(u.payment!.price!, u.payment!.currency));
        expect(testId('pay-status')?.textContent).toBe(payCopy(u).unpaid);
        expect(testId('test-notice')?.textContent).toContain(payCopy(u).test);
        // Joining before paying goes to the payment step (402).
        await show('/visit/b_1');
        expect(location.hash).toBe('#/pay/b_1');
        await settle();
        await click(testId('pay-button'));
        expect(testId('pay-status')?.textContent).toBe(payCopy(u).paid);
        await click(testId('pay-continue'));
        expect(location.hash).toBe('#/waiting/b_1');
      }

      // Waiting room.
      await show('/waiting/b_1');
      const wm = waitingModel(u, server.booking, s, payments, 'demo');
      expect(testId('waiting-title')?.textContent).toBe(wm.title);
      expect(testId('demo-note')?.textContent).toBe(demoCopy(u).booked);
      if (wm.action === 'checkin') {
        await click(testId('waiting-checkin'));
        expect(server.requests.some((r) => r.path === '/api/kit/bookings/b_1/checkin')).toBe(true);
      }
      expectCleanScreen(`${where} waiting`);

      // The meeting: the External API gets the join answer; the shop beside it for use cases that sell.
      server.meetings.length = 0;
      await show('/visit/b_1');
      expect(testId('stage'), `${where}: meeting`).not.toBeNull();
      expect(testId('meeting')?.dataset.room).toBe('MHR261231001');
      expect(testId('meeting-title')?.textContent).toBe(visit.title);
      expect(server.meetings).toHaveLength(1);
      expect(server.meetings[0].domain).toBe('meethour.io');
      const opts = server.meetings[0].options as { roomName: string; jwt: string; apiKey: string; configOverwrite: Record<string, unknown> };
      expect([opts.roomName, opts.jwt, opts.apiKey]).toEqual(['MHR261231001', 'eyJ.test.sig', 'key']);
      expect(opts.configOverwrite.toolbarButtons).toEqual(u.conference?.toolbar ?? []);
      expect(server.media).toEqual(['meethour.io']);
      expect(testId('meeting-side') !== null).toBe(sellsProducts);
      await click(testId('meeting-leave'));
      expect(server.media).toEqual(['meethour.io', null]);
      expect(testId('ended')).not.toBeNull();

      // Host: sign in with the host code, then the dashboard.
      await show('/host');
      type(testId('host-code'), 'demo');
      await click(testId('host-signin'));
      expect(testId('host-upcoming'), `${where}: host dashboard`).not.toBeNull();
      expect(server.requests.find((r) => r.path === '/api/kit/host/overview')?.headers['X-Host-Code']).toBe('demo');
      expect(testId('plan-badge')?.textContent ?? null).toBe(u.plan === 'webinar' ? planCopy(u).webinar : null);
      expect(testId('host-orders') !== null).toBe(sellsProducts);
      expect(testId('host-new-session') !== null).toBe(u.flow === 'group' || u.flow === 'webinar');
      expect(testId('observe-s_1') !== null).toBe(u.observer === true);
      expect(testId('scheduled')).toBeNull(); // demo mode: nothing is scheduled ahead
      if (u.admit) {
        await click(testId('admit-b_1'));
        expect(server.requests.some((r) => r.path === '/api/kit/host/bookings/b_1/admit')).toBe(true);
      }
      expectCleanScreen(`${where} host`);

      // Start (host) and Observe silently (quality review).
      server.meetings.length = 0;
      await click(testId('start-s_1'));
      expect(server.meetings[0]?.options.userInfo).toEqual({ displayName: u.hostLabel });
      if (u.observer) {
        await show('/host/session/s_1?observe=1');
        expect(testId('meeting-notice')?.textContent).toBe(observerCopy(u).visible);
        const o = server.meetings.at(-1)!.options as { configOverwrite: Record<string, unknown> };
        expect(o.configOverwrite.toolbarButtons).toEqual(GHOST);
        expect(o.configOverwrite.startWithAudioMuted).toBe(true);
        expect(o.configOverwrite.disableInviteFunctions).toBe(true);
      }
      await show('/settings');
      expect(testId('server-now')?.textContent).toContain('http://localhost:4030');
      expectCleanScreen(`${where} settings`);
      expect($$('.btn').every((b) => (b.textContent ?? '').trim().length > 0)).toBe(true);
    }
  }, 30_000);
});
