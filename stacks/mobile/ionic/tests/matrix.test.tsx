// Every theme × every use case (kit/catalog.json: the 22 dashboard themes + "My brand", the 18 use cases). For each cell:
// the theme tokens in light and dark (every text readable), what each screen shows (src/lib/screens.ts), and the
// screens themselves rendered with Ionic React (Testing Library, jsdom) in light and dark under the theme's CSS
// variables: home, booking, waiting room, payment step, shop, the meeting screen, the host dashboard and the silent
// observer, with the texts, buttons and sections of that use case. One test per cell, named "<theme> × <use case>".
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import type { Booking, Join, Overview, Payments, Session } from '../src/lib/api';
import { catalog, resolveKit, type Kit, type UseCase } from '../src/lib/kit';
import { contrast, cssVars, tokens, type Scheme, type Tokens } from '../src/lib/theme';
import { demoCopy, formatMoney, observerCopy, payCopy, planCopy, resolvePayments, shopCopy } from '../src/lib/features';
import { LINK_FRAGMENT, meetingLink, OBSERVER_FRAGMENT } from '../src/lib/join';
import {
  bookModel, catalogProducts, homeModel, hostModel, meetingModel, observeModel, payModel, seatsLabel, shopModel, visitModel, waitingModel,
} from '../src/lib/screens';
import { applyTheme } from '../src/KitContext';
import { HomeView, heroBackground } from '../src/pages/Home';
import { BookView } from '../src/pages/Book';
import { WaitingView } from '../src/pages/Waiting';
import { PayView } from '../src/pages/Pay';
import { HostView } from '../src/pages/Host';
import { ShopView } from '../src/components/Shop';
import { MeetingView } from '../src/components/Meeting';

const BRAND = { name: 'Acme Health', colors: { primary: '#1f6feb', accent: '#f59e0b' } };
const THEMES = [...catalog.themes.map((t) => t.key), 'my-brand'];
const USE_CASES = Object.keys(catalog.useCases);
const DAYS = [new Date(2027, 0, 4), new Date(2027, 0, 5), new Date(2027, 0, 6)];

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
    for (const [k, v] of Object.entries(value)) expectFilled(v, `${path}.${k}`);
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

const session = (u: UseCase, over: Partial<Session> = {}): Session => ({
  id: 's_1', title: `Test ${u.session.noun}`, kind: u.flow === 'one_to_one' ? 'slot' : u.flow === 'queue' ? 'queue' : u.flow,
  startsAt: '2027-01-04T10:00:00Z', durationMin: u.session.durationMin, capacity: u.session.capacity, seatsLeft: 3,
  status: 'scheduled', hasMeeting: true, ...over,
});

const booking = (u: UseCase, over: Partial<Booking> = {}): Booking => ({
  id: 'b_1', sessionId: 's_1', name: 'Jordan Reyes', email: 'jordan@example.com', notes: '',
  status: u.flow === 'queue' ? 'waiting' : 'booked',
  ...(u.payment?.mode === 'booking'
    ? { paymentStatus: 'unpaid' as const, amount: u.payment.price, currency: u.payment.currency }
    : { paymentStatus: 'none' as const }),
  createdAt: '2027-01-04T09:00:00Z', updatedAt: '2027-01-04T09:00:00Z', ...over,
});

/** A join answer the way the kit server builds it from the use case's conference preset. */
const joinFor = (u: UseCase, over: Partial<Join> = {}): Join => ({
  domain: 'meethour.io', meetingId: 'MHR270104001', jwt: 'eyJ.test.sig', passcode: 'k3Q9xT2mPa', displayName: 'Jordan Reyes',
  role: 'guest', demo: true, expiresAt: '2027-01-04T10:10:00Z',
  conference: { toolbar: u.conference?.toolbar ?? [], config: u.conference?.config ?? {}, featureFlags: {} },
  joinUrl: 'https://meethour.io/MHR270104001?pcode=k3Q9xT2mPa&mt=eyJ.test.sig',
  ...over,
});

const overview = (u: UseCase, mode: 'demo' | 'live', sellsProducts: boolean): Overview => ({
  waiting: u.admit ? [{ booking: booking(u, { id: 'b_w', name: 'Sam Lee', status: 'waiting' }), session: session(u) }] : [],
  upcoming: [{ session: session(u, { id: 's_2', status: 'live' }), bookings: [booking(u)] }],
  events: [],
  orders: sellsProducts ? [{ id: 'o_1', productId: 'p_1', productName: u.products?.[0]?.name ?? 'Item', quantity: 2, amount: 6400, currency: 'USD', buyerName: 'Jordan Reyes', buyerEmail: 'jordan@example.com', status: 'paid', createdAt: '2027-01-04T09:30:00Z', paidAt: '2027-01-04T09:30:00Z' }] : [],
  mode,
});

/** Render a screen under the theme's CSS variables in one scheme, and hand back its container. */
function renderThemed(ui: ReactElement, t: Tokens, scheme: Scheme): HTMLElement {
  const { container } = render(ui);
  applyTheme(t, scheme, container);
  expect(container.style.getPropertyValue('--ion-color-primary')).toBe(t.primary);
  expect(container.style.getPropertyValue('--ion-background-color')).toBe(t.bg);
  expect(container.style.getPropertyValue('--kit-card')).toBe(t.card);
  expect(container.classList.contains('ion-palette-dark')).toBe(scheme === 'dark');
  return container;
}

const text = (el: HTMLElement) => el.textContent ?? '';
const has = (el: HTMLElement, s: string) => expect(text(el)).toContain(s);
const fieldLabels = (el: HTMLElement) => [...el.querySelectorAll('ion-input, ion-textarea')].map((f) => (f as HTMLElement & { label?: string }).label ?? f.getAttribute('label'));
const buttons = (el: HTMLElement) => [...el.querySelectorAll('ion-button')].map((b) => (b.textContent ?? '').trim());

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
    const products = catalogProducts(u);

    // Theme tokens, light and dark: every text readable.
    const tk = tokens(kit.theme);
    for (const scheme of ['light', 'dark'] as const) {
      for (const [what, fg, bg, ratio] of READABLE) {
        const value = contrast(tk[scheme][fg], tk[scheme][bg]);
        if (value < ratio) throw new Error(`${scheme}: ${what} ${tk[scheme][fg]} on ${tk[scheme][bg]} is ${value.toFixed(2)}:1, needs ${ratio}:1`);
      }
      expect(cssVars(tk[scheme])['--ion-color-primary']).toBe(tk[scheme].primary);
    }

    // ---- The screen models ----
    const home = homeModel(kit, payments);
    expectFilled(home, 'home');
    nonEmpty(home.kicker, home.title, home.lead, home.cta, home.featuresTitle, home.videoTitle);
    expect(home.features).toHaveLength(kit.theme.texts.features.length);
    expect(home.steps.length).toBeGreaterThan(0);
    expect(home.ctaTarget).toBe(u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host');
    expect(home.shop).toBe(sellsProducts);
    expect(home.credit.includes('Meet Hour')).toBe(!u.whiteLabel);

    const book = home.ctaTarget === '/book' ? bookModel(u) : null;
    if (book) {
      expectFilled({ ...book, next: undefined }, 'book');
      nonEmpty(book.title, book.name, book.email, book.submit);
      expect(book.picker).toBe(u.flow === 'one_to_one' ? 'slots' : u.flow === 'queue' ? 'none' : 'sessions');
      expect(book.next(booking(u))).toBe(sellsBookings ? '/pay/[id]' : '/waiting/[id]');
      if (book.picker === 'sessions') expect(seatsLabel(u, 3)).not.toMatch(/\{/);
    }

    const s = session(u);
    const first = waitingModel(u, booking(u), s, payments, 'demo');
    expectFilled(first, 'waiting');
    nonEmpty(first.title, first.text);
    // Demo bookings say nothing is scheduled ahead (copy.demo.booked); live ones do not.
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

    const pay = sellsBookings ? payModel(u, booking(u), payments, 'demo') : null;
    if (pay) {
      expectFilled(pay, 'pay');
      expect(pay.demoNote).toBe(demoCopy(u).booked);
      expect(pay.paid).toBe(false);
      expect(pay.amount).toBe(formatMoney(u.payment!.price!, u.payment!.currency));
      expect(pay.button).toBe(`Pay ${pay.amount}`);
      expect(pay.testNotice).toBe(payCopy(u).test);
      expect(payModel(u, booking(u, { paymentStatus: 'paid' }), payments).status).toBe(payCopy(u).paid);
    }

    const shop = sellsProducts ? shopModel(u, payments, products) : null;
    if (shop) {
      expect(products.length).toBeGreaterThan(0);
      expectFilled({ ...shop, orderButton: undefined }, 'shop');
      expect(shop.items).toHaveLength(products.length);
      expect(shop.buy).toBe(shopCopy(u).buy);
      expect(shop.items[0].price).toBe(formatMoney(products[0].price, products[0].currency));
      expect(shop.orderButton(products[0], 2)).toBe(`${shop.buy} · ${formatMoney(products[0].price * 2, products[0].currency)}`);
      expect(shop.testNotice).toBe(payCopy(u).test);
    }

    // The meeting: the person's own link, the shop button for use cases that sell.
    const visit = visitModel(u, payments);
    expectFilled(visit, 'visit');
    nonEmpty(visit.title, visit.leave, visit.open, visit.reopen);
    expect(visit.shopButton !== null).toBe(sellsProducts);
    const guestJoin = joinFor(u);
    const meeting = meetingModel(guestJoin);
    expect(meeting.link).toBe(`${guestJoin.joinUrl}#${LINK_FRAGMENT}`);
    expect(meeting.host).toBe('meethour.io');
    expect(meetingLink({ ...guestJoin, joinUrl: undefined })).toBe(meeting.link);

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

    const ghost = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];
    const obs = u.observer
      ? observeModel(u, joinFor(u, { role: 'observer', observerVisible: true, conference: { toolbar: ghost, config: {}, featureFlags: {} } }))
      : null;
    if (obs) {
      expectFilled(obs, 'observe');
      expect(obs.title).toBe(observerCopy(u).title);
      expect(obs.notice).toBe(observerCopy(u).visible);
      expect(obs.meeting.link.endsWith(`#${LINK_FRAGMENT}&${OBSERVER_FRAGMENT}`)).toBe(true);
    }

    // ---- The screens, rendered in light and dark ----
    for (const scheme of ['light', 'dark'] as const) {
      const t = tk[scheme];

      // Home: hero texts, call to action, features, steps, the band, the shop, the credit line.
      const shopView = shop ? <ShopView m={shop} products={products} themeIcon={kit.theme.icon} /> : null;
      const homeEl = renderThemed(
        <HomeView m={home} appName={kit.appName} mode="demo" hero={heroBackground(kit.theme, 'http://localhost:3830/themes/x.jpg')} nounPlural={u.session.nounPlural} shop={shopView} />,
        t, scheme,
      );
      for (const s2 of [home.kicker, home.title, home.lead, home.featuresTitle, home.videoTitle, home.summary, home.hostLink, 'Demo mode: sample data']) has(homeEl, s2);
      for (const step of home.steps) has(homeEl, step.title);
      for (const f of home.features) has(homeEl, f.title);
      expect(buttons(homeEl)).toContain(home.cta);
      const credit = homeEl.querySelector('[data-testid="credit"]')!;
      expect(credit.textContent).toBe(home.credit);
      expect((credit.textContent ?? '').includes('Meet Hour')).toBe(!u.whiteLabel);
      expect(Boolean(homeEl.querySelector('[data-testid="home-shop"]'))).toBe(sellsProducts);
      expect((homeEl.querySelector('[data-testid="hero"]') as HTMLElement).style.getPropertyValue('--kit-hero')).toContain('themes/x.jpg');

      // Booking: the picker of the flow and the form.
      if (book) {
        const sessions = book.picker === 'sessions' ? [session(u, { id: 's_a' }), session(u, { id: 's_b', title: `Full ${u.session.noun}`, seatsLeft: 0 })] : null;
        const slots = book.picker === 'slots' ? [{ startsAt: '2027-01-04T09:00:00Z', available: true }, { startsAt: '2027-01-04T09:30:00Z', available: false }] : null;
        const bookEl = renderThemed(
          <BookView m={book} u={u} days={DAYS} day="2027-01-04" slots={slots} sessions={sessions} pick="" name="" email="" notes="" />,
          t, scheme,
        );
        if (book.intro) has(bookEl, book.intro);
        expect(Boolean(bookEl.querySelector('[data-testid="slots"]'))).toBe(book.picker === 'slots');
        expect(Boolean(bookEl.querySelector('[data-testid="sessions"]'))).toBe(book.picker === 'sessions');
        if (sessions) {
          has(bookEl, seatsLabel(u, 3));
          has(bookEl, seatsLabel(u, 0));
          expect((bookEl.querySelectorAll('button[role="radio"]')[1] as HTMLButtonElement).disabled).toBe(true);
        }
        if (slots) expect(bookEl.querySelectorAll('.kit-chip--strike')).toHaveLength(1);
        const labels = fieldLabels(bookEl);
        expect(labels).toContain(book.name);
        expect(labels).toContain(book.email);
        if (book.notes) expect(labels).toContain(book.notes);
        expect(buttons(bookEl)).toContain(book.submit);
      }

      // Waiting room: the booking's state, the demo note.
      const waitEl = renderThemed(<WaitingView m={first} session={s} noun={u.session.noun} />, t, scheme);
      has(waitEl, first.title);
      has(waitEl, first.text);
      has(waitEl, demoCopy(u).booked);
      if (first.button) expect(buttons(waitEl)).toContain(first.button);
      if (first.testNotice) has(waitEl, first.testNotice);
      for (const [k, v] of first.rows) {
        has(waitEl, k);
        has(waitEl, v);
      }

      // Payment step: amount, Pay button, test payments notice; once paid, Continue.
      if (pay) {
        const payEl = renderThemed(<PayView m={pay} booking={booking(u)} session={s} noun={u.session.noun} />, t, scheme);
        has(payEl, pay.amount!);
        expect(buttons(payEl)).toContain(pay.button);
        has(payEl, payCopy(u).test);
        has(payEl, pay.status);
        const paidEl = renderThemed(<PayView m={payModel(u, booking(u, { paymentStatus: 'paid' }), payments)} booking={booking(u, { paymentStatus: 'paid' })} session={s} noun={u.session.noun} />, t, scheme);
        expect(buttons(paidEl)).toContain('Continue');
        has(paidEl, payCopy(u).paid);
      }

      // Shop: products with prices, the open order form with its total, the device's orders.
      if (shop) {
        const shopEl = renderThemed(
          <ShopView m={shop} products={products} themeIcon={kit.theme.icon} open={products[0].id} quantity={2}
            orders={[{ id: 'o_1', productName: products[0].name, quantity: 2, amount: products[0].price * 2, currency: products[0].currency, status: 'paid', createdAt: '2027-01-04T09:30:00Z' }]} />,
          t, scheme,
        );
        has(shopEl, shop.title);
        for (const item of shop.items) {
          has(shopEl, item.name);
          has(shopEl, item.price);
        }
        expect(buttons(shopEl)).toContain(shop.orderButton(products[0], 2));
        expect(fieldLabels(shopEl)).toEqual([shop.nameLabel, shop.emailLabel]);
        has(shopEl, shop.ordersTitle);
        has(shopEl, shop.paid);
        has(shopEl, payCopy(u).test);
      }

      // The meeting screen: title, open / leave, the demo end time, the shop for use cases that sell.
      for (const state of ['ready', 'open', 'closed'] as const) {
        const meetEl = renderThemed(
          <MeetingView title={visit.title} state={state} meeting={meeting} labels={visit} shop={shopView} />,
          t, scheme,
        );
        expect(meetEl.querySelector(`[aria-label="${visit.title}"]`)).not.toBeNull();
        expect(buttons(meetEl).slice(0, 2)).toEqual([state === 'closed' ? visit.reopen : visit.open, visit.leave]);
        if (shop) expect(buttons(meetEl).slice(2)).toEqual(shop.items.map(() => shop.buy));
        has(meetEl, meeting.endsAt!);
        if (state === 'open') has(meetEl, visit.opened);
        if (state === 'closed') has(meetEl, visit.closed);
        expect(Boolean(meetEl.querySelector('[data-testid="shop"]'))).toBe(sellsProducts);
      }

      // Host dashboard (live mode): waiting and admit, upcoming with Start, "Scheduled on Meet Hour", plan badge,
      // Observe silently, orders, adding sessions.
      const hostEl = renderThemed(
        <HostView m={host} data={overview(u, 'live', sellsProducts)} u={u} apiBase="http://localhost:3830" newSession={<div data-testid="new-session-slot" />} />,
        t, scheme,
      );
      has(hostEl, host.upcomingTitle);
      has(hostEl, demoCopy(u).scheduled);
      has(hostEl, 'Live: meetings on your Meet Hour account.');
      expect(buttons(hostEl)).toContain(host.join);
      if (u.admit) {
        has(hostEl, host.waitingTitle);
        has(hostEl, 'Sam Lee');
        expect(buttons(hostEl)).toContain(host.admit);
      }
      expect(text(hostEl).includes(planCopy(u).webinar)).toBe(u.plan === 'webinar');
      expect(buttons(hostEl).includes(observerCopy(u).button)).toBe(u.observer === true);
      expect(Boolean(hostEl.querySelector('[data-testid="host-orders"]'))).toBe(sellsProducts);
      if (sellsProducts) has(hostEl, shopCopy(u).orders);
      expect(Boolean(hostEl.querySelector('[data-testid="new-session-slot"]'))).toBe(host.canAdd);
      if (sellsBookings) has(hostEl, `Jordan Reyes (${payCopy(u).unpaid})`);
      const demoHostEl = renderThemed(<HostView m={hostModel(u, payments, 'demo')} data={overview(u, 'demo', sellsProducts)} u={u} apiBase="http://localhost:3830" />, t, scheme);
      expect(text(demoHostEl)).not.toContain(demoCopy(u).scheduled);
      has(demoHostEl, 'Demo mode: sample data and 10-minute test meetings.');

      // Silent observer: the demo notice and its open button.
      if (obs) {
        const obsEl = renderThemed(
          <MeetingView title={obs.title} state="ready" meeting={obs.meeting} notice={obs.notice} labels={{ ...visit, open: obs.open, leave: 'Leave' }} />,
          t, scheme,
        );
        has(obsEl, observerCopy(u).visible);
        expect(buttons(obsEl)).toEqual([observerCopy(u).button, 'Leave']);
      }
    }
  });
});
