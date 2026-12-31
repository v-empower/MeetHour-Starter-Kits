// Every theme × every use case (kit/catalog.json: the 22 dashboard themes + "My brand", the 18 use cases): the theme
// tokens in light and dark, and what each main screen shows (src/screens.ts, the models the screens render): home,
// booking, waiting room, the meeting, the host dashboard, plus the payment step, the shop and the silent observer where
// the use case has them. One test per cell, named "<theme> × <use case>".
import { describe, expect, it } from '@jest/globals';
import type { Booking, Join, Payments, Session } from '../src/api';
import { catalog, resolveKit, type Kit, type UseCase } from '../src/kit';
import { contrast, tokens, type Tokens } from '../src/theme';
import { demoCopy, formatMoney, observerCopy, payCopy, planCopy, resolvePayments, shopCopy } from '../src/features';
import { IGNORED_FLAGS, OBSERVER_OFF, meetHourOptions } from '../src/join';
import {
  bookModel, catalogProducts, homeModel, hostModel, observeModel, payModel, seatsLabel, shopModel, visitModel, waitingModel,
} from '../src/screens';

const BRAND = { name: 'Acme Health', colors: { primary: '#1f6feb', accent: '#f59e0b' } };
const THEMES = [...catalog.themes.map((t) => t.key), 'my-brand'];
const USE_CASES = Object.keys(catalog.useCases);

function kitFor(theme: string, useCase: string): Kit {
  return resolveKit(catalog, theme === 'my-brand' ? { theme, useCase, brand: BRAND } : { theme, useCase });
}

/** What the kit server's GET /api/kit/config says about payments for this use case (no Stripe key: test payments). */
function serverPayments(u: UseCase): Payments | null {
  const p = u.payment;
  if (!p) return null;
  return { provider: 'test', mode: p.mode, price: p.mode === 'booking' ? p.price ?? 0 : null, currency: p.currency ?? u.products?.[0]?.currency ?? 'USD', label: p.label ?? null };
}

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

const session = (u: UseCase): Session => ({
  id: 's_1', title: `Test ${u.session.noun}`, kind: u.flow === 'one_to_one' ? 'slot' : u.flow === 'queue' ? 'queue' : u.flow,
  startsAt: '2026-12-31T10:00:00Z', durationMin: u.session.durationMin, capacity: u.session.capacity, seatsLeft: 3,
  status: 'scheduled', hasMeeting: true,
});

const booking = (u: UseCase, over: Partial<Booking> = {}): Booking => ({
  id: 'b_1', sessionId: 's_1', name: 'Jordan Reyes', email: 'jordan@example.com', notes: '',
  status: u.flow === 'queue' ? 'waiting' : 'booked',
  ...(u.payment?.mode === 'booking'
    ? { paymentStatus: 'unpaid' as const, amount: u.payment.price, currency: u.payment.currency }
    : { paymentStatus: 'none' as const }),
  createdAt: '2026-12-31T09:00:00Z', updatedAt: '2026-12-31T09:00:00Z', ...over,
});

/** A join answer the way the kit server builds it from the use case's conference preset. */
const joinFor = (u: UseCase, over: Partial<Join> = {}): Join => ({
  domain: 'meethour.io', meetingId: 'MHR261231001', jwt: 'eyJ.test.sig', passcode: 'k3Q9xT2mPa', displayName: 'Jordan Reyes',
  role: 'guest', demo: true, expiresAt: '2026-12-31T10:10:00Z',
  conference: { toolbar: u.conference?.toolbar ?? [], config: u.conference?.config ?? {}, featureFlags: {} },
  ...over,
});

const off = (v: unknown) => v === false || v === 'false' || v === 0;

describe('the catalog the matrix covers', () => {
  it('has 22 themes + My brand and 18 use cases', () => {
    expect(THEMES).toHaveLength(23);
    expect(USE_CASES).toHaveLength(18);
  });
});

describe.each(THEMES)('theme %s', (themeKey) => {
  it.each(USE_CASES)(`${themeKey} × %s`, (useCaseKey) => {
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

    // Theme tokens, light and dark: every text readable.
    const tk = tokens(kit.theme);
    for (const scheme of ['light', 'dark'] as const) {
      for (const [what, fg, bg, ratio] of READABLE) {
        const value = contrast(tk[scheme][fg], tk[scheme][bg]);
        if (value < ratio) throw new Error(`${scheme}: ${what} ${tk[scheme][fg]} on ${tk[scheme][bg]} is ${value.toFixed(2)}:1, needs ${ratio}:1`);
      }
    }

    // Home: theme texts, the use case's call to action, the shop, the credit line.
    const home = homeModel(kit, payments);
    expectFilled(home, 'home');
    nonEmpty(home.kicker, home.title, home.lead, home.cta, home.featuresTitle, home.videoTitle);
    expect(home.features).toHaveLength(kit.theme.texts.features.length);
    expect(home.steps.length).toBeGreaterThan(0);
    expect(home.ctaTarget).toBe(u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host');
    expect(home.shop).toBe(sellsProducts);
    expect(home.credit.includes('Meet Hour')).toBe(!u.whiteLabel);

    // Booking (use cases with public booking): the picker for the flow, the form, where it goes next.
    if (home.ctaTarget === '/book') {
      const book = bookModel(u);
      expectFilled({ ...book, next: undefined }, 'book');
      nonEmpty(book.title, book.name, book.email, book.submit);
      expect(book.picker).toBe(u.flow === 'one_to_one' ? 'slots' : u.flow === 'queue' ? 'none' : 'sessions');
      expect(book.next(booking(u))).toBe(sellsBookings ? '/pay/[id]' : '/waiting/[id]');
      if (book.picker === 'sessions') expect(seatsLabel(u, 3)).not.toMatch(/\{/);
    }

    // Waiting room: pay first for paid bookings, else check in / wait / join by the use case's rules.
    const s = session(u);
    const first = waitingModel(u, booking(u), s, payments, 'demo');
    expectFilled(first, 'waiting');
    nonEmpty(first.title, first.text);
    // Demo bookings say nothing is scheduled ahead; live ones do not.
    expect(first.demoNote).toBe(demoCopy(u).booked);
    expect(waitingModel(u, booking(u), s, payments, 'live').demoNote).toBeNull();
    if (sellsBookings) {
      expect(first.action).toBe('pay');
      expect(first.button).toBe(`Pay ${formatMoney(u.payment!.price!, u.payment!.currency)}`);
      expect(first.testNotice).toBe(payCopy(u).test);
      const paid = waitingModel(u, booking(u, { paymentStatus: 'paid' }), s, payments);
      expect(paid.action).not.toBe('pay');
      expect(paid.rows.some(([, v]) => v.endsWith(payCopy(u).paid))).toBe(true);
    } else if (u.admit) {
      expect(first.action).toBe(u.flow === 'queue' ? 'wait' : 'checkin');
      expect(waitingModel(u, booking(u, { status: 'admitted' }), s, payments).autoOpen).toBe(true);
    } else {
      expect(first.action).toBe('open');
      nonEmpty(first.button);
    }

    // Payment step.
    if (sellsBookings) {
      const pay = payModel(u, booking(u), payments, 'demo');
      expectFilled(pay, 'pay');
      expect(pay.demoNote).toBe(demoCopy(u).booked);
      expect(pay.paid).toBe(false);
      expect(pay.amount).toBe(formatMoney(u.payment!.price!, u.payment!.currency));
      expect(pay.button).toBe(`Pay ${pay.amount}`);
      expect(pay.testNotice).toBe(payCopy(u).test);
      expect(payModel(u, booking(u, { paymentStatus: 'paid' }), payments).status).toBe(payCopy(u).paid);
    }

    // Shop: every product with its price, the order button with the total; fundraising says Give.
    if (sellsProducts) {
      const products = catalogProducts(u);
      expect(products.length).toBeGreaterThan(0);
      const shop = shopModel(u, payments, products);
      expectFilled({ ...shop, orderButton: undefined }, 'shop');
      expect(shop.items).toHaveLength(products.length);
      expect(shop.buy).toBe(shopCopy(u).buy);
      expect(shop.items[0].price).toBe(formatMoney(products[0].price, products[0].currency));
      expect(shop.orderButton(products[0], 2)).toBe(`${shop.buy} · ${formatMoney(products[0].price * 2, products[0].currency)}`);
      expect(shop.testNotice).toBe(payCopy(u).test);
    }

    // The meeting: the shop button for use cases that sell, the SDK options from the join answer.
    const visit = visitModel(u, payments);
    expectFilled(visit, 'visit');
    nonEmpty(visit.title, visit.leave);
    expect(visit.shopButton !== null).toBe(sellsProducts);
    const options = meetHourOptions(joinFor(u));
    for (const flag of IGNORED_FLAGS) expect(flag in options.featureFlags).toBe(false);
    expect(options.featureFlags['welcomepage.enabled']).toBe(false);
    expect(options.prejoinPageEnabled).toBe(!off(u.conference?.config?.prejoinPageEnabled));
    expect(options.featureFlags['prejoinpage.enabled']).toBe(options.prejoinPageEnabled);
    expect(options.room).toBe('MHR261231001');

    // Host dashboard: plan badge, Observe silently, orders, adding sessions.
    const host = hostModel(u, payments, 'live');
    expectFilled({ ...host, showWaiting: undefined, guestLine: undefined, scheduled: undefined }, 'host');
    expect(host.scheduled({ hasMeeting: true })).toBe(demoCopy(u).scheduled);
    expect(host.scheduled({ hasMeeting: false })).toBeNull();
    expect(hostModel(u, payments, 'demo').scheduled({ hasMeeting: true })).toBeNull();
    nonEmpty(host.title, host.upcomingTitle, host.join);
    expect(host.planBadge).toBe(u.plan === 'webinar' ? planCopy(u).webinar : null);
    expect(host.observe !== null).toBe(u.observer === true);
    expect(host.orders !== null).toBe(sellsProducts);
    expect(host.canAdd).toBe(u.flow === 'group' || u.flow === 'webinar');
    if (sellsBookings) expect(host.guestLine(booking(u))).toBe(`Jordan Reyes (${payCopy(u).unpaid})`);

    // Silent observer: read-only, muted, and the demo notice.
    if (u.observer) {
      const ghost = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];
      const obs = observeModel(u, joinFor(u, { role: 'observer', observerVisible: true, conference: { toolbar: ghost, config: {}, featureFlags: { 'invite.enabled': true } } }));
      expectFilled(obs, 'observe');
      expect(obs.title).toBe(observerCopy(u).title);
      expect(obs.notice).toBe(observerCopy(u).visible);
      for (const flag of OBSERVER_OFF) expect(obs.options.featureFlags[flag]).toBe(false);
      expect(obs.options.audioMuted).toBe(true);
      expect(obs.options.videoMuted).toBe(true);
      expect(obs.options.disableInviteFunctions).toBe(true);
    }
  });
});
