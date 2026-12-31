// The kit API client (src/lib/api.ts): every endpoint of contract/kit-api.md 1.1 with its method, path, headers and
// body; the error codes the screens act on (401 host_auth, 402 payment_required / plan_required, 409 not_admitted /
// too_early / full); unreachable, slow and non-JSON servers; and the native HTTP adapter (src/lib/http.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createClient, errorMessage, isDemoUnavailable, isHostAuth, isPaymentRequired, isPlanRequired, isUnreachable, KitApiError, normaliseBase,
  planName, planRequiredMessage, resolveApiBase, type FetchLike,
} from '../src/lib/api';

interface Call { url: string; method: string; headers: Record<string, string>; body?: string }
let calls: Call[] = [];

type Answer = [number, unknown] | Error | (() => Promise<never>);

/** A fetch that answers from a table (path → [status, body]) and records what it was asked. */
function fakeFetch(answers: Record<string, Answer>): FetchLike {
  return async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body });
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const answer: Answer = answers[path] ?? [404, { error: 'not_found', message: 'No such kit API route.' }];
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'function') return answer();
    const [status, body] = answer;
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return { ok: status >= 200 && status < 300, status, text: async () => text };
  };
}

beforeEach(() => {
  calls = [];
});

describe('API base URL', () => {
  it('uses the explicit address, else the simulator / emulator host on apiPort', () => {
    expect(resolveApiBase('http://192.168.1.20:3000/', 'ios')).toBe('http://192.168.1.20:3000');
    expect(resolveApiBase('kit.example.com', 'android')).toBe('http://kit.example.com');
    expect(resolveApiBase('', 'ios')).toBe('http://localhost:3000');
    expect(resolveApiBase(undefined, 'android')).toBe('http://10.0.2.2:3000');
    expect(resolveApiBase('', 'ios', 3830)).toBe('http://localhost:3830');
    expect(resolveApiBase(null, 'android', 3830)).toBe('http://10.0.2.2:3830');
    expect(resolveApiBase('http://192.168.1.20:5000', 'android', 8080)).toBe('http://192.168.1.20:5000');
    expect(normaliseBase('https://kit.example.com///')).toBe('https://kit.example.com');
  });

  it('uses the page itself in a desktop browser (the Vite dev server forwards /api)', () => {
    expect(resolveApiBase('', 'web', 3830)).toBe(window.location.origin);
    expect(resolveApiBase('http://192.168.1.20:3000', 'web')).toBe('http://192.168.1.20:3000');
  });
});

const ok = (body: unknown = {}): [number, unknown] => [200, body];

/** Every endpoint: what the client sends. */
const ENDPOINTS: {
  name: string; run: (api: ReturnType<typeof createClient>) => Promise<unknown>; method: 'GET' | 'POST'; path: string;
  header?: [string, string]; body?: unknown; query?: string; status?: number;
}[] = [
  { name: 'health', run: (a) => a.health(), method: 'GET', path: '/api/kit/health' },
  { name: 'config', run: (a) => a.config(), method: 'GET', path: '/api/kit/config' },
  { name: 'slots', run: (a) => a.slots('2026-12-30'), method: 'GET', path: '/api/kit/slots', query: 'date=2026-12-30' },
  { name: 'sessions', run: (a) => a.sessions(), method: 'GET', path: '/api/kit/sessions' },
  { name: 'book a slot', run: (a) => a.book({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2026-12-30T10:00:00Z' }), method: 'POST', path: '/api/kit/bookings', body: { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2026-12-30T10:00:00Z' }, status: 201 },
  { name: 'book a session', run: (a) => a.book({ name: 'Jordan Reyes', email: 'jordan@example.com', sessionId: 's_1' }), method: 'POST', path: '/api/kit/bookings', body: { name: 'Jordan Reyes', email: 'jordan@example.com', sessionId: 's_1' }, status: 201 },
  { name: 'booking', run: (a) => a.booking('b_1', 'tok'), method: 'GET', path: '/api/kit/bookings/b_1', header: ['X-Booking-Token', 'tok'] },
  { name: 'checkin', run: (a) => a.checkin('b_1', 'tok'), method: 'POST', path: '/api/kit/bookings/b_1/checkin', header: ['X-Booking-Token', 'tok'], body: {} },
  { name: 'join', run: (a) => a.join('b_1', 'tok'), method: 'POST', path: '/api/kit/bookings/b_1/join', header: ['X-Booking-Token', 'tok'], body: {} },
  { name: 'pay', run: (a) => a.pay('b_1', 'tok'), method: 'POST', path: '/api/kit/bookings/b_1/pay', header: ['X-Booking-Token', 'tok'], body: {} },
  { name: 'pay with a return address', run: (a) => a.pay('b_1', 'tok', 'http://localhost:3830/visit/b_1/waiting'), method: 'POST', path: '/api/kit/bookings/b_1/pay', header: ['X-Booking-Token', 'tok'], body: { returnUrl: 'http://localhost:3830/visit/b_1/waiting' } },
  { name: 'products', run: (a) => a.products(), method: 'GET', path: '/api/kit/products' },
  { name: 'order', run: (a) => a.order({ productId: 'p_1', quantity: 2, name: 'Jordan Reyes', email: 'jordan@example.com' }), method: 'POST', path: '/api/kit/orders', body: { productId: 'p_1', quantity: 2, name: 'Jordan Reyes', email: 'jordan@example.com' }, status: 201 },
  { name: 'get order', run: (a) => a.getOrder('o_1', 'otok'), method: 'GET', path: '/api/kit/orders/o_1', header: ['X-Order-Token', 'otok'] },
  { name: 'host login', run: (a) => a.host.login('demo'), method: 'POST', path: '/api/kit/host/login', body: { code: 'demo' } },
  { name: 'host overview', run: (a) => a.host.overview('demo'), method: 'GET', path: '/api/kit/host/overview', header: ['X-Host-Code', 'demo'] },
  { name: 'admit', run: (a) => a.host.admit('demo', 'b_9'), method: 'POST', path: '/api/kit/host/bookings/b_9/admit', header: ['X-Host-Code', 'demo'], body: {} },
  { name: 'host join', run: (a) => a.host.join('demo', 's_1', 'Doctor'), method: 'POST', path: '/api/kit/host/sessions/s_1/join', header: ['X-Host-Code', 'demo'], body: { name: 'Doctor' } },
  { name: 'observe', run: (a) => a.host.observe('demo', 's_1'), method: 'POST', path: '/api/kit/host/sessions/s_1/observe', header: ['X-Host-Code', 'demo'], body: {} },
  { name: 'new session', run: (a) => a.host.createSession('demo', { title: 'Yoga', startsAt: '2026-12-31T09:00:00Z', durationMin: 60, capacity: 12 }), method: 'POST', path: '/api/kit/host/sessions', header: ['X-Host-Code', 'demo'], body: { title: 'Yoga', startsAt: '2026-12-31T09:00:00Z', durationMin: 60, capacity: 12 }, status: 201 },
  { name: 'conference', run: (a) => a.host.conference('demo'), method: 'GET', path: '/api/kit/host/conference', header: ['X-Host-Code', 'demo'] },
  { name: 'save conference', run: (a) => a.host.saveConference('demo', { toolbar: ['chat'], themeColors: false }), method: 'POST', path: '/api/kit/host/conference', header: ['X-Host-Code', 'demo'], body: { toolbar: ['chat'], themeColors: false } },
  { name: 'reset conference', run: (a) => a.host.resetConference('demo'), method: 'POST', path: '/api/kit/host/conference/reset', header: ['X-Host-Code', 'demo'], body: {} },
  { name: 'webhook test', run: (a) => a.host.webhookTest('demo'), method: 'POST', path: '/api/kit/host/webhook-test', header: ['X-Host-Code', 'demo'], body: {} },
  { name: 'contacts', run: (a) => a.host.contacts('demo'), method: 'GET', path: '/api/kit/host/contacts', header: ['X-Host-Code', 'demo'] },
  { name: 'recordings', run: (a) => a.host.recordings('demo'), method: 'GET', path: '/api/kit/host/recordings', header: ['X-Host-Code', 'demo'] },
];

describe('every kit API endpoint', () => {
  it.each(ENDPOINTS)('$name: $method $path', async (e) => {
    const api = createClient({ baseUrl: 'http://localhost:3830/', fetch: fakeFetch({ [e.path]: [e.status ?? 200, { ok: true }] }) });
    await expect(e.run(api)).resolves.toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    const c = calls[0];
    expect(c.url).toBe(`http://localhost:3830${e.path}${e.query ? `?${e.query}` : ''}`);
    expect(c.method).toBe(e.method);
    expect(c.headers.Accept).toBe('application/json');
    for (const h of ['X-Booking-Token', 'X-Order-Token', 'X-Host-Code']) {
      expect(c.headers[h]).toBe(e.header?.[0] === h ? e.header[1] : undefined);
    }
    if (e.method === 'POST') {
      expect(c.headers['Content-Type']).toBe('application/json');
      expect(JSON.parse(String(c.body))).toEqual(e.body ?? {});
    } else {
      expect(c.body).toBeUndefined();
    }
  });

  it('covers the routes of the contract', () => {
    const paths = new Set(ENDPOINTS.map((e) => e.path.replace(/\/(b_1|b_9|s_1|o_1)(?=\/|$)/g, '/{id}')));
    for (const p of [
      '/api/kit/health', '/api/kit/config', '/api/kit/slots', '/api/kit/sessions', '/api/kit/bookings', '/api/kit/bookings/{id}',
      '/api/kit/bookings/{id}/checkin', '/api/kit/bookings/{id}/join', '/api/kit/bookings/{id}/pay', '/api/kit/products', '/api/kit/orders',
      '/api/kit/orders/{id}', '/api/kit/host/login', '/api/kit/host/overview', '/api/kit/host/sessions', '/api/kit/host/bookings/{id}/admit',
      '/api/kit/host/sessions/{id}/join', '/api/kit/host/sessions/{id}/observe', '/api/kit/host/contacts', '/api/kit/host/recordings',
      '/api/kit/host/webhook-test', '/api/kit/host/conference', '/api/kit/host/conference/reset',
    ]) expect(paths.has(p)).toBe(true);
  });

  it('encodes path and query parts', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3830', fetch: fakeFetch({}) });
    await api.booking('b/../x', 't').catch(() => undefined);
    expect(calls[0].url).toBe('http://localhost:3830/api/kit/bookings/b%2F..%2Fx');
    await api.slots('2026-12-30&x=1').catch(() => undefined);
    expect(calls[1].url).toBe('http://localhost:3830/api/kit/slots?date=2026-12-30%26x%3D1');
  });

  it('never sends an empty token header', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3830', fetch: fakeFetch({ '/api/kit/bookings/b_1': ok({}) }) });
    await api.booking('b_1', null);
    expect('X-Booking-Token' in calls[0].headers).toBe(false);
  });
});

describe('answers the screens act on', () => {
  const api = () => createClient({ baseUrl: 'http://localhost:3830', fetch: fakeFetch({
    '/api/kit/bookings/b_1/join': [409, { error: 'not_admitted', message: 'The host has not let you in yet.' }],
    '/api/kit/bookings/b_2/join': [409, { error: 'too_early', message: 'It is too early to join.', startsAt: '2026-12-30T10:00:00Z' }],
    '/api/kit/bookings/b_3/join': [402, { error: 'payment_required', message: 'Please pay to join.' }],
    '/api/kit/bookings/b_4/join': [402, { error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' }],
    '/api/kit/bookings/b_5/join': [503, { error: 'demo_unavailable', message: 'Demo meetings are switched off.' }],
    '/api/kit/bookings': [409, { error: 'full', message: 'This session is full.' }],
    '/api/kit/host/overview': [401, { error: 'host_auth', message: 'Sign in with the host code.' }],
    '/api/kit/host/sessions/s_1/observe': [404, { error: 'not_found', message: 'This use case has no observer.' }],
    '/api/kit/orders': [404, { error: 'not_found', message: 'No such product.' }],
    '/api/kit/bookings/b_6/pay': [409, { error: 'no_payment', message: 'Nothing to pay.' }],
  }) });

  it('409 not_admitted and too_early (with startsAt)', async () => {
    const wait = await api().join('b_1', 't').catch((e) => e);
    expect(wait).toBeInstanceOf(KitApiError);
    expect([wait.code, wait.status]).toEqual(['not_admitted', 409]);
    const early = await api().join('b_2', 't').catch((e) => e);
    expect([early.code, early.status, early.body.startsAt]).toEqual(['too_early', 409, '2026-12-30T10:00:00Z']);
    expect(early.url).toBe('http://localhost:3830/api/kit/bookings/b_2/join');
  });

  it('402 payment_required: pay first', async () => {
    const e = await api().join('b_3', 't').catch((x) => x);
    expect(isPaymentRequired(e)).toBe(true);
    expect(isPlanRequired(e)).toBe(false);
    expect(errorMessage(e)).toBe('Please pay to join.');
  });

  it('402 plan_required: the Meet Hour plan, not a payment', async () => {
    const e = await api().join('b_4', 't').catch((x) => x);
    expect(isPlanRequired(e)).toBe(true);
    expect(isPaymentRequired(e)).toBe(false);
    expect(planName(e.body.plan)).toBe('Webinar');
    expect(planRequiredMessage(e)).toBe('This needs the Meet Hour Webinar plan.');
    expect(planRequiredMessage(new KitApiError('The kit server answered 402.', 'plan_required', 402, '', { plan: 'developer' }))).toBe('This needs the Meet Hour Developer plan.');
    expect(planRequiredMessage(new KitApiError('', 'plan_required', 402, '', {}))).toBe('This needs a Meet Hour plan with this feature.');
  });

  it('401 host_auth: sign in again', async () => {
    const e = await api().host.overview('wrong').catch((x) => x);
    expect(isHostAuth(e)).toBe(true);
    expect(isUnreachable(e)).toBe(false);
    expect(isHostAuth(new KitApiError('x', 'http_401', 401, ''))).toBe(true);
  });

  it('503 demo_unavailable, 409 full, 404 observe / product, 409 no_payment', async () => {
    expect(isDemoUnavailable(await api().join('b_5', 't').catch((x) => x))).toBe(true);
    const full = await api().book({ name: 'A', email: 'a@example.com', sessionId: 's_1' }).catch((x) => x);
    expect([full.code, full.status, full.message]).toEqual(['full', 409, 'This session is full.']);
    const observe = await api().host.observe('demo', 's_1').catch((x) => x);
    expect([observe.code, observe.status]).toEqual(['not_found', 404]);
    const order = await api().order({ productId: 'p_x', name: 'A', email: 'a@example.com' }).catch((x) => x);
    expect(order.status).toBe(404);
    const pay = await api().pay('b_6', 't').catch((x) => x);
    expect(pay.code).toBe('no_payment');
  });

  it('pay: test payments paid at once, Stripe answers a checkoutUrl', async () => {
    const test = createClient({ baseUrl: 'http://localhost:3830', fetch: fakeFetch({ '/api/kit/bookings/b_1/pay': ok({ booking: { id: 'b_1', paymentStatus: 'paid' } }) }) });
    expect((await test.pay('b_1', 't')).booking.paymentStatus).toBe('paid');
    const stripe = createClient({ baseUrl: 'http://localhost:3830', fetch: fakeFetch({ '/api/kit/bookings/b_1/pay': ok({ booking: { id: 'b_1', paymentStatus: 'unpaid' }, checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1' }) }) });
    expect((await stripe.pay('b_1', 't')).checkoutUrl).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
  });

  it('orders: the order token comes back once and opens the order later', async () => {
    const c = createClient({ baseUrl: 'http://localhost:3830', fetch: fakeFetch({
      '/api/kit/orders': [201, { order: { id: 'o_1', status: 'paid' }, orderToken: 'otok' }],
      '/api/kit/orders/o_1': ok({ order: { id: 'o_1', status: 'paid' } }),
    }) });
    const r = await c.order({ productId: 'p_1', name: 'Jordan Reyes', email: 'jordan@example.com' });
    expect(r.orderToken).toBe('otok');
    expect((await c.getOrder('o_1', r.orderToken)).order.status).toBe('paid');
    expect(calls[1].headers['X-Order-Token']).toBe('otok');
  });

  it('observe: a join with role observer and the demo notice flag', async () => {
    const c = createClient({ baseUrl: 'http://localhost:3830', fetch: fakeFetch({
      '/api/kit/host/sessions/s_1/observe': ok({ join: { role: 'observer', observerVisible: true, meetingId: 'M1', domain: 'meethour.io', jwt: 'j' } }),
    }) });
    const r = await c.host.observe('demo', 's_1');
    expect(r.join.role).toBe('observer');
    expect(r.join.observerVisible).toBe(true);
  });
});

describe('servers that do not answer properly', () => {
  it('unreachable: code network, status 0, the URL it tried', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3830', fetch: fakeFetch({ '/api/kit/config': new TypeError('Network request failed') }) });
    const e = await api.config().catch((x) => x);
    expect(isUnreachable(e)).toBe(true);
    expect([e.code, e.status, e.url]).toEqual(['network', 0, 'http://localhost:3830/api/kit/config']);
    expect(e.message).toContain('http://localhost:3830');
  });

  it('slow: times out even when the request ignores the abort signal', async () => {
    vi.useFakeTimers();
    try {
      const never: FetchLike = () => new Promise(() => undefined);
      const api = createClient({ baseUrl: 'http://localhost:3830', fetch: never, timeoutMs: 50 });
      const p = api.health().catch((x) => x);
      await vi.advanceTimersByTimeAsync(60);
      const e = await p;
      expect(e.code).toBe('timeout');
      expect(isUnreachable(e)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('not JSON: bad_response (apiUrl pointing somewhere else)', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3830', fetch: fakeFetch({ '/api/kit/config': [200, '<!doctype html><title>Other app</title>'] }) });
    const e = await api.config().catch((x) => x);
    expect(e.code).toBe('bad_response');
  });

  it('an error without a JSON body: http_<status>', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3830', fetch: fakeFetch({ '/api/kit/health': [502, 'Bad gateway'] }) });
    const e = await api.health().catch((x) => x);
    expect([e.code, e.status, e.message]).toEqual(['http_502', 502, 'The kit server answered 502.']);
  });
});

describe('native HTTP (src/lib/http.ts)', () => {
  it('sends through CapacitorHttp and hands the body back as text', async () => {
    vi.resetModules();
    const request = vi.fn(async (_options: Record<string, unknown>) => ({ status: 201, data: { booking: { id: 'b_1' }, guestToken: 'tok' }, headers: {}, url: '' }));
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true }, CapacitorHttp: { request } }));
    const { platformFetch, bodyText } = await import('../src/lib/http');
    const api = createClient({ baseUrl: 'http://10.0.2.2:3830', fetch: platformFetch });
    const r = await api.book({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2026-12-30T10:00:00Z' });
    expect(r.guestToken).toBe('tok');
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: 'http://10.0.2.2:3830/api/kit/bookings', method: 'POST',
      data: { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2026-12-30T10:00:00Z' },
      headers: expect.objectContaining({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    }));
    expect(bodyText('{"a":1}')).toBe('{"a":1}');
    expect(bodyText(null)).toBe('');
    vi.doUnmock('@capacitor/core');
  });

  it('keeps error answers as errors', async () => {
    vi.resetModules();
    const request = vi.fn(async (_options: Record<string, unknown>) => ({ status: 402, data: '{"error":"payment_required","message":"Please pay to join."}', headers: {}, url: '' }));
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true }, CapacitorHttp: { request } }));
    const { platformFetch } = await import('../src/lib/http');
    const api = createClient({ baseUrl: 'http://localhost:3830', fetch: platformFetch });
    const e = await api.join('b_1', 'tok').catch((x) => x);
    expect(isPaymentRequired(e)).toBe(true);
    expect(request.mock.calls[0][0]).toMatchObject({ headers: { 'X-Booking-Token': 'tok' } });
    vi.doUnmock('@capacitor/core');
  });
});
