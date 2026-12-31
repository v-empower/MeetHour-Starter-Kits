// A kit server and a native side for the screen tests: the app (src/app.ts) runs in happy-dom against answers built
// from the catalog for one theme × use case, and the Meet Hour External API is a stand-in that records what it got.
import type { Booking, Join, Order, Payments, Session } from '../src/lib/api';
import { catalog, resolveKit, type Kit, type UseCase } from '../src/lib/kit';
import { catalogProducts } from '../src/lib/screens';
import { desktop, type Desktop } from '../src/native';

export const BRAND = { name: 'Acme Health', colors: { primary: '#1f6feb', accent: '#f59e0b' } };
export const THEMES = [...catalog.themes.map((t) => t.key), 'my-brand'];
export const USE_CASES = Object.keys(catalog.useCases);
export const GHOST = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];

export function kitFor(theme: string, useCase: string): Kit {
  return resolveKit(catalog, theme === 'my-brand' ? { theme, useCase, brand: BRAND } : { theme, useCase });
}

/** What the kit server's GET /api/kit/config says about payments for this use case (no Stripe key: test payments). */
export function serverPayments(u: UseCase): Payments | null {
  const p = u.payment;
  if (!p) return null;
  return { provider: 'test', mode: p.mode, price: p.mode === 'booking' ? p.price ?? 0 : null, currency: p.currency ?? u.products?.[0]?.currency ?? 'USD', label: p.label ?? null };
}

export const sessionFor = (u: UseCase): Session => ({
  id: 's_1', title: `Test ${u.session.noun}`, kind: u.flow === 'one_to_one' ? 'slot' : u.flow === 'queue' ? 'queue' : u.flow,
  startsAt: new Date(Date.now() + 30 * 60_000).toISOString(), durationMin: u.session.durationMin, capacity: u.session.capacity, seatsLeft: 3,
  status: 'scheduled', hasMeeting: true,
});

export const bookingFor = (u: UseCase, over: Partial<Booking> = {}): Booking => ({
  id: 'b_1', sessionId: 's_1', name: 'Jordan Reyes', email: 'jordan@example.com', notes: '',
  status: u.flow === 'queue' ? 'waiting' : 'booked',
  ...(u.payment?.mode === 'booking'
    ? { paymentStatus: 'unpaid' as const, amount: u.payment.price, currency: u.payment.currency }
    : { paymentStatus: 'none' as const }),
  createdAt: '2026-12-31T09:00:00Z', updatedAt: '2026-12-31T09:00:00Z', ...over,
});

/** A join answer the way the kit server builds it from the use case's conference preset. */
export const joinFor = (u: UseCase, over: Partial<Join> = {}): Join => ({
  domain: 'meethour.io', meetingId: 'MHR261231001', jwt: 'eyJ.test.sig', passcode: 'k3Q9xT2mPa', apiKey: 'key', displayName: 'Jordan Reyes',
  role: 'guest', demo: true, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js',
  conference: { toolbar: u.conference?.toolbar ?? [], config: u.conference?.config ?? {}, featureFlags: {} },
  ...over,
});

export interface FakeServer {
  desktop: Desktop;
  requests: { method: string; path: string; headers: Record<string, string>; body: unknown }[];
  meetings: { domain: string; options: Record<string, unknown> }[];
  media: (string | null)[];
  opened: string[];
  booking: Booking;
}

/** The kit server for one kit (demo mode, test payments), and a native side that records links and media. */
export function fakeServer(kit: Kit, mode: 'demo' | 'live' = 'demo'): FakeServer {
  const u = kit.useCase;
  const session = sessionFor(u);
  const products = catalogProducts(u);
  const server: FakeServer = { desktop: null as unknown as Desktop, requests: [], meetings: [], media: [], opened: [], booking: bookingFor(u) };
  const order = (productId: string, quantity: number): Order => {
    const p = products.find((x) => x.id === productId) ?? products[0];
    return { id: 'o_1', productId: p.id, productName: p.name, quantity, amount: p.price * quantity, currency: p.currency, buyerName: 'Jordan Reyes', buyerEmail: 'jordan@example.com', status: 'paid', createdAt: new Date().toISOString(), paidAt: new Date().toISOString() };
  };
  const answer = (method: string, path: string, body: Record<string, unknown>): [number, unknown] => {
    if (path === '/api/kit/config') {
      return [200, { mode, appName: kit.appName, theme: kit.theme, useCase: u, brand: null, conference: { domain: 'meethour.io' }, hostCodeHint: mode === 'demo' ? 'demo' : null, payments: serverPayments(u) }];
    }
    if (path === '/api/kit/health') return [200, { ok: true, mode, theme: kit.theme.key, useCase: u.key, version: '1.1' }];
    if (path.startsWith('/api/kit/slots')) {
      const day = new Date(Date.now() + 86_400_000);
      day.setUTCHours(10, 0, 0, 0);
      return [200, { date: day.toISOString().slice(0, 10), timezone: 'UTC', slots: [{ startsAt: day.toISOString(), available: true }, { startsAt: new Date(day.getTime() + 30 * 60_000).toISOString(), available: false }] }];
    }
    if (path === '/api/kit/sessions') return [200, { sessions: [session] }];
    if (path === '/api/kit/bookings' && method === 'POST') return [201, { booking: server.booking, session, guestToken: 'guest-token' }];
    if (path === '/api/kit/bookings/b_1') return [200, { booking: server.booking, session }];
    if (path === '/api/kit/bookings/b_1/checkin') {
      server.booking = { ...server.booking, status: 'waiting' };
      return [200, { booking: server.booking }];
    }
    if (path === '/api/kit/bookings/b_1/pay') {
      server.booking = { ...server.booking, paymentStatus: 'paid' };
      return [200, { booking: server.booking }];
    }
    if (path === '/api/kit/bookings/b_1/join') {
      if (server.booking.paymentStatus === 'unpaid') return [402, { error: 'payment_required', message: 'Please pay to join.' }];
      return [200, { join: joinFor(u) }];
    }
    if (path === '/api/kit/products') return [200, { products: u.payment?.mode === 'products' ? products : [] }];
    if (path === '/api/kit/orders' && method === 'POST') return [201, { order: order(String(body.productId), Number(body.quantity ?? 1)), orderToken: 'order-token' }];
    if (path === '/api/kit/orders/o_1') return [200, { order: order(products[0]?.id ?? 'p_1', 1) }];
    if (path === '/api/kit/host/login') return body.code === 'demo' ? [200, { ok: true }] : [401, { error: 'host_auth', message: 'Wrong code.' }];
    if (path === '/api/kit/host/overview') {
      const b = bookingFor(u, { status: 'waiting' });
      return [200, {
        waiting: u.admit ? [{ booking: b, session }] : [],
        upcoming: [{ session, bookings: [b] }],
        events: [],
        orders: u.payment?.mode === 'products' && products.length ? [order(products[0].id, 2)] : [],
        mode,
      }];
    }
    if (path === '/api/kit/host/bookings/b_1/admit') return [200, { booking: bookingFor(u, { status: 'admitted' }) }];
    if (path === '/api/kit/host/sessions/s_1/join') return [200, { join: joinFor(u, { role: 'host', displayName: u.hostLabel }) }];
    if (path === '/api/kit/host/sessions/s_1/observe') {
      return u.observer
        ? [200, { join: joinFor(u, { role: 'observer', observerVisible: mode === 'demo', displayName: 'Quality reviewer (observer)', conference: { toolbar: GHOST, config: {}, featureFlags: {} } }) }]
        : [404, { error: 'not_found', message: 'This kit has no silent observer.' }];
    }
    if (path === '/api/kit/host/sessions' && method === 'POST') return [201, { session }];
    return [404, { error: 'not_found', message: `No route ${path}` }];
  };
  server.desktop = {
    ...desktop,
    settings: async () => ({ apiBase: 'http://localhost:4030', serverAddress: '', defaultApiBase: 'http://localhost:4030', conferenceDomains: ['meethour.io'], appName: kit.appName }),
    setServer: async (address: string) => ({ apiBase: address || 'http://localhost:4030', serverAddress: address, defaultApiBase: 'http://localhost:4030', conferenceDomains: ['meethour.io'], appName: kit.appName }),
    fetch: async (url: string, init?: RequestInit) => {
      const path = url.replace('http://localhost:4030', '');
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      server.requests.push({ method, path, headers: (init?.headers ?? {}) as Record<string, string>, body });
      const [status, json] = answer(method, path.split('?')[0], body);
      return new Response(JSON.stringify(json), { status });
    },
    image: async () => null,
    openExternal: async (url: string) => { server.opened.push(url); },
    meetingMedia: async (host: string | null) => { server.media.push(host); },
    allowConferenceDomain: async () => undefined,
    setTitle: async (title: string) => { document.title = title; },
    onFocus: () => () => undefined,
  };
  // The Meet Hour External API stand-in: records the arguments and draws a placeholder (happy-dom loads no frames).
  (window as unknown as { MeetHourExternalAPI: unknown }).MeetHourExternalAPI = class {
    constructor(domain: string, options: Record<string, unknown>) {
      server.meetings.push({ domain, options });
      (options.parentNode as HTMLElement).append(Object.assign(document.createElement('div'), { className: 'meeting-standin' }));
    }
    on(): void { /* events */ }
    dispose(): void { /* closed */ }
  };
  return server;
}

/** Let the screens' requests and redraws finish. */
export async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 0));
}
