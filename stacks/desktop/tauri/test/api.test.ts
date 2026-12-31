import { beforeEach, describe, expect, it } from 'vitest';
import {
  createClient, errorMessage, isDemoUnavailable, isHostAuth, isPaymentRequired, isPlanRequired, isUnreachable, KitApiError, normaliseBase,
  planName, planRequiredMessage, resolveApiBase,
} from '../src/lib/api';

interface Call { url: string; init: RequestInit }
let calls: Call[] = [];

/** A fetch that answers from a table (path → [status, body]) and records what it was asked. */
function fakeFetch(answers: Record<string, [number, unknown] | Error | (() => Promise<never>)>) {
  return (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const key = Object.keys(answers).find((k) => url.endsWith(k) || url.includes(`${k}?`));
    const missing: [number, unknown] = [404, { error: 'not_found', message: 'No such kit API route.' }];
    const answer = key ? answers[key] : missing;
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'function') return answer();
    const [status, body] = answer;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
}

const headers = (c: Call) => c.init.headers as Record<string, string>;

beforeEach(() => {
  calls = [];
});

describe('API base URL', () => {
  it('uses the explicit address, else this computer on the web stack port', () => {
    expect(resolveApiBase('', 'desktop', 4030)).toBe('http://localhost:4030');
    expect(resolveApiBase('http://10.0.0.5:8000/', 'desktop', 4030)).toBe('http://10.0.0.5:8000');
    expect(resolveApiBase('http://192.168.1.20:3000/', 'ios')).toBe('http://192.168.1.20:3000');
    expect(resolveApiBase('kit.example.com', 'android')).toBe('http://kit.example.com');
    expect(resolveApiBase('', 'ios')).toBe('http://localhost:3000');
    expect(resolveApiBase(undefined, 'android')).toBe('http://10.0.2.2:3000');
    expect(resolveApiBase('', 'ios', 4200)).toBe('http://localhost:4200');
    expect(resolveApiBase(null, 'android', 8080)).toBe('http://10.0.2.2:8080');
    expect(resolveApiBase('http://192.168.1.20:5000', 'android', 8080)).toBe('http://192.168.1.20:5000');
    expect(normaliseBase('https://kit.example.com///')).toBe('https://kit.example.com');
  });
});

describe('kit API client', () => {
  it('sends the booking token to guest endpoints and JSON bodies to POSTs', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: fakeFetch({
      '/api/kit/bookings': [201, { booking: { id: 'b_1' }, session: { id: 's_1' }, guestToken: 'tok' }],
      '/api/kit/bookings/b_1': [200, { booking: { id: 'b_1', status: 'booked' }, session: { id: 's_1' } }],
      '/api/kit/bookings/b_1/checkin': [200, { booking: { id: 'b_1', status: 'waiting' } }],
    }) });
    const booked = await api.book({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2026-12-30T10:00:00.000Z' });
    expect(booked.guestToken).toBe('tok');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2026-12-30T10:00:00.000Z' });
    expect(headers(calls[0])['Content-Type']).toBe('application/json');
    expect(headers(calls[0])['X-Booking-Token']).toBeUndefined();

    await api.booking('b_1', 'tok');
    expect(calls[1].url).toBe('http://localhost:3000/api/kit/bookings/b_1');
    expect(calls[1].init.method).toBe('GET');
    expect(headers(calls[1])['X-Booking-Token']).toBe('tok');
    expect(headers(calls[1])['X-Host-Code']).toBeUndefined();

    const r = await api.checkin('b_1', 'tok');
    expect(r.booking.status).toBe('waiting');
    expect(headers(calls[2])['X-Booking-Token']).toBe('tok');
  });

  it('sends the host code to host endpoints', async () => {
    const api = createClient({ baseUrl: 'http://10.0.2.2:3000/', fetch: fakeFetch({
      '/api/kit/host/overview': [200, { waiting: [], upcoming: [], events: [], mode: 'demo' }],
      '/api/kit/host/bookings/b_9/admit': [200, { booking: { id: 'b_9', status: 'admitted' } }],
      '/api/kit/host/conference': [200, { settings: { toolbar: ['chat'] } }],
    }) });
    await api.host.overview('demo');
    expect(calls[0].url).toBe('http://10.0.2.2:3000/api/kit/host/overview');
    expect(headers(calls[0])['X-Host-Code']).toBe('demo');
    await api.host.admit('demo', 'b_9');
    expect(calls[1].init.method).toBe('POST');
    expect(headers(calls[1])['X-Host-Code']).toBe('demo');
    await api.host.saveConference('demo', { toolbar: ['chat'], themeColors: false });
    expect(JSON.parse(String(calls[2].init.body))).toEqual({ toolbar: ['chat'], themeColors: false });
  });

  it('encodes path and query parts', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: fakeFetch({ '/api/kit/slots': [200, { date: '2026-12-30', timezone: 'UTC', slots: [] }] }) });
    await api.slots('2026-12-30');
    expect(calls[0].url).toBe('http://localhost:3000/api/kit/slots?date=2026-12-30');
    await api.booking('b/../x', 't').catch(() => undefined);
    expect(calls[1].url).toBe('http://localhost:3000/api/kit/bookings/b%2F..%2Fx');
  });

  it('maps API errors to their codes, with the extra fields', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: fakeFetch({
      '/api/kit/bookings/b_1/join': [409, { error: 'too_early', message: 'It is too early to join.', startsAt: '2026-12-30T10:00:00Z' }],
      '/api/kit/bookings/b_2/join': [503, { error: 'demo_unavailable', message: 'Demo meetings are switched off.', code: null }],
      '/api/kit/host/overview': [401, { error: 'host_auth', message: 'Sign in with the host code.' }],
    }) });
    const early = await api.join('b_1', 't').catch((e) => e);
    expect(early).toBeInstanceOf(KitApiError);
    expect(early.code).toBe('too_early');
    expect(early.status).toBe(409);
    expect(early.body.startsAt).toBe('2026-12-30T10:00:00Z');
    expect(early.url).toBe('http://localhost:3000/api/kit/bookings/b_1/join');

    const demo = await api.join('b_2', 't').catch((e) => e);
    expect(isDemoUnavailable(demo)).toBe(true);
    expect(demo.message).toBe('Demo meetings are switched off.');

    const auth = await api.host.overview('wrong').catch((e) => e);
    expect(isHostAuth(auth)).toBe(true);
    expect(isUnreachable(auth)).toBe(false);
  });

  it('reports an unreachable server with the URL it tried', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: fakeFetch({ '/api/kit/config': new TypeError('Network request failed') }) });
    const e = await api.config().catch((x) => x);
    expect(isUnreachable(e)).toBe(true);
    expect(e.code).toBe('network');
    expect(e.status).toBe(0);
    expect(e.url).toBe('http://localhost:3000/api/kit/config');
    expect(e.message).toContain('http://localhost:3000');
  });

  it('times out a server that never answers', async () => {
    const hang = (url: string, init: RequestInit = {}) => new Promise<Response>((_, reject) => {
      calls.push({ url, init });
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: hang as unknown as typeof fetch, timeoutMs: 20 });
    const e = await api.health().catch((x) => x);
    expect(e.code).toBe('timeout');
    expect(isUnreachable(e)).toBe(true);
  });

  it('explains answers that are not JSON (apiUrl pointing at the wrong server)', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3000', fetch: fakeFetch({
      '/api/kit/health': [200, '<html>hello</html>'],
      '/api/kit/config': [502, '<html>Bad gateway</html>'],
    }) });
    const notJson = await api.health().catch((x) => x);
    expect(notJson.code).toBe('bad_response');
    const gateway = await api.config().catch((x) => x);
    expect(gateway.code).toBe('http_502');
    expect(gateway.status).toBe(502);
  });
});

describe('kit API 1.1: payments, products, orders, observer', () => {
  const booking = (over: Record<string, unknown> = {}) => ({ id: 'b_1', sessionId: 's_1', name: 'Jordan Reyes', email: 'jordan@example.com', status: 'booked', paymentStatus: 'unpaid', amount: 2500, currency: 'USD', ...over });

  it('pays a booking with its token (test payments: paid at once)', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3250', fetch: fakeFetch({
      '/api/kit/bookings/b_1/pay': [200, { booking: booking({ paymentStatus: 'paid' }) }],
    }) });
    const r = await api.pay('b_1', 'tok');
    expect(r.booking.paymentStatus).toBe('paid');
    expect(r.checkoutUrl).toBeUndefined();
    expect(calls[0].url).toBe('http://localhost:3250/api/kit/bookings/b_1/pay');
    expect(calls[0].init.method).toBe('POST');
    expect(headers(calls[0])['X-Booking-Token']).toBe('tok');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({});
  });

  it('passes returnUrl and hands back the Stripe Checkout URL', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3250', fetch: fakeFetch({
      '/api/kit/bookings/b_1/pay': [200, { booking: booking(), checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1' }],
    }) });
    const r = await api.pay('b_1', 'tok', 'http://localhost:3250/visit/b_1');
    expect(r.checkoutUrl).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ returnUrl: 'http://localhost:3250/visit/b_1' });
  });

  it('lists products and places an order without any token', async () => {
    const product = { id: 'p_1', name: 'Linen apron', description: 'Hand-made', price: 3200, currency: 'USD', imageUrl: '' };
    const order = { id: 'o_1', productId: 'p_1', productName: 'Linen apron', quantity: 2, amount: 6400, currency: 'USD', buyerName: 'Jordan Reyes', buyerEmail: 'jordan@example.com', status: 'paid', createdAt: '2026-12-31T10:00:00Z', paidAt: '2026-12-31T10:00:00Z' };
    const api = createClient({ baseUrl: 'http://localhost:3250', fetch: fakeFetch({
      '/api/kit/products': [200, { products: [product] }],
      '/api/kit/orders': [201, { order, orderToken: 'otok' }],
    }) });
    expect((await api.products()).products).toEqual([product]);
    expect(calls[0].init.method).toBe('GET');
    const r = await api.order({ productId: 'p_1', quantity: 2, name: 'Jordan Reyes', email: 'jordan@example.com' });
    expect(r.orderToken).toBe('otok');
    expect(r.order.amount).toBe(6400);
    expect(calls[1].url).toBe('http://localhost:3250/api/kit/orders');
    expect(calls[1].init.method).toBe('POST');
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ productId: 'p_1', quantity: 2, name: 'Jordan Reyes', email: 'jordan@example.com' });
    expect(headers(calls[1])['X-Booking-Token']).toBeUndefined();
    expect(headers(calls[1])['X-Order-Token']).toBeUndefined();
  });

  it('looks an order up with X-Order-Token (never the booking token)', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3250', fetch: fakeFetch({
      '/api/kit/orders/o_1': [200, { order: { id: 'o_1', status: 'unpaid' } }],
    }) });
    const r = await api.getOrder('o_1', 'otok');
    expect(r.order.status).toBe('unpaid');
    expect(calls[0].init.method).toBe('GET');
    expect(headers(calls[0])['X-Order-Token']).toBe('otok');
    expect(headers(calls[0])['X-Booking-Token']).toBeUndefined();
    await api.getOrder('o/1', 'otok').catch(() => undefined);
    expect(calls[1].url).toBe('http://localhost:3250/api/kit/orders/o%2F1');
  });

  it('asks to observe a session with the host code (name only when given)', async () => {
    const join = { domain: 'meethour.io', meetingId: 'MHR1', jwt: 'j', passcode: 'p', displayName: 'Quality reviewer (observer)', role: 'observer', demo: true, observerVisible: true, conference: { toolbar: ['hangup'], featureFlags: { 'chat.enabled': false } } };
    const api = createClient({ baseUrl: 'http://localhost:3250', fetch: fakeFetch({
      '/api/kit/host/sessions/s_1/observe': [200, { join }],
    }) });
    const r = await api.host.observe('demo', 's_1');
    expect(r.join.role).toBe('observer');
    expect(r.join.observerVisible).toBe(true);
    expect(calls[0].init.method).toBe('POST');
    expect(headers(calls[0])['X-Host-Code']).toBe('demo');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({});
    await api.host.observe('demo', 's_1', 'Sam');
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ name: 'Sam' });
  });

  it('maps 402 payment_required and plan_required apart', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3250', fetch: fakeFetch({
      '/api/kit/bookings/b_1/join': [402, { error: 'payment_required', message: 'Please pay to join.' }],
      '/api/kit/bookings/b_2/join': [402, { error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' }],
      '/api/kit/bookings/b_3/join': [402, {}],
      '/api/kit/host/sessions/s_9/observe': [404, { error: 'not_found', message: 'This kit has no silent observer.' }],
    }) });
    const pay = await api.join('b_1', 't').catch((e) => e);
    expect(pay.status).toBe(402);
    expect(isPaymentRequired(pay)).toBe(true);
    expect(isPlanRequired(pay)).toBe(false);
    expect(errorMessage(pay)).toBe('Please pay to join.');

    const plan = await api.join('b_2', 't').catch((e) => e);
    expect(isPlanRequired(plan)).toBe(true);
    expect(isPaymentRequired(plan)).toBe(false);
    expect(plan.body.plan).toBe('webinar');
    expect(errorMessage(plan)).toBe('This needs the Meet Hour Webinar plan.');

    // A bare 402 (an older or different server) still means "pay first".
    const bare = await api.join('b_3', 't').catch((e) => e);
    expect(isPaymentRequired(bare)).toBe(true);
    expect(errorMessage(bare)).toBe('Please pay to join.');

    const none = await api.host.observe('demo', 's_9').catch((e) => e);
    expect(none.status).toBe(404);
    expect(isPaymentRequired(none)).toBe(false);
  });

  it('writes a clear plan_required sentence when the server sends no message', () => {
    expect(planRequiredMessage(new KitApiError('The kit server answered 402.', 'plan_required', 402, '', { plan: 'webinar' }))).toBe('This needs the Meet Hour Webinar plan.');
    expect(planRequiredMessage(new KitApiError('', 'plan_required', 402, '', {}))).toBe('This needs a Meet Hour plan with this feature.');
    expect(planName('developer')).toBe('Developer');
    expect(planName(undefined)).toBe('');
    expect(errorMessage(new Error('boom'))).toBe('boom');
  });
});

describe('every kit API endpoint', () => {
  // [call, method, path, header that must carry the secret, body]
  type Row = [string, (api: ReturnType<typeof createClient>) => Promise<unknown>, 'GET' | 'POST', string, [string, string] | null, unknown];
  const rows: Row[] = [
    ['health', (a) => a.health(), 'GET', '/api/kit/health', null, undefined],
    ['config', (a) => a.config(), 'GET', '/api/kit/config', null, undefined],
    ['slots', (a) => a.slots('2027-01-04'), 'GET', '/api/kit/slots?date=2027-01-04', null, undefined],
    ['sessions', (a) => a.sessions(), 'GET', '/api/kit/sessions', null, undefined],
    ['book', (a) => a.book({ name: 'J', email: 'j@example.com', sessionId: 's_1' }), 'POST', '/api/kit/bookings', null, { name: 'J', email: 'j@example.com', sessionId: 's_1' }],
    ['booking', (a) => a.booking('b_1', 'tok'), 'GET', '/api/kit/bookings/b_1', ['X-Booking-Token', 'tok'], undefined],
    ['checkin', (a) => a.checkin('b_1', 'tok'), 'POST', '/api/kit/bookings/b_1/checkin', ['X-Booking-Token', 'tok'], {}],
    ['join', (a) => a.join('b_1', 'tok'), 'POST', '/api/kit/bookings/b_1/join', ['X-Booking-Token', 'tok'], {}],
    ['pay', (a) => a.pay('b_1', 'tok'), 'POST', '/api/kit/bookings/b_1/pay', ['X-Booking-Token', 'tok'], {}],
    ['products', (a) => a.products(), 'GET', '/api/kit/products', null, undefined],
    ['order', (a) => a.order({ productId: 'p_1', name: 'J', email: 'j@example.com' }), 'POST', '/api/kit/orders', null, { productId: 'p_1', name: 'J', email: 'j@example.com' }],
    ['getOrder', (a) => a.getOrder('o_1', 'otok'), 'GET', '/api/kit/orders/o_1', ['X-Order-Token', 'otok'], undefined],
    ['host.login', (a) => a.host.login('demo'), 'POST', '/api/kit/host/login', null, { code: 'demo' }],
    ['host.overview', (a) => a.host.overview('demo'), 'GET', '/api/kit/host/overview', ['X-Host-Code', 'demo'], undefined],
    ['host.admit', (a) => a.host.admit('demo', 'b_1'), 'POST', '/api/kit/host/bookings/b_1/admit', ['X-Host-Code', 'demo'], {}],
    ['host.join', (a) => a.host.join('demo', 's_1', 'Doctor'), 'POST', '/api/kit/host/sessions/s_1/join', ['X-Host-Code', 'demo'], { name: 'Doctor' }],
    ['host.observe', (a) => a.host.observe('demo', 's_1'), 'POST', '/api/kit/host/sessions/s_1/observe', ['X-Host-Code', 'demo'], {}],
    ['host.createSession', (a) => a.host.createSession('demo', { title: 'Yoga', startsAt: '2027-01-04T10:00:00Z', durationMin: 60, capacity: 20 }), 'POST', '/api/kit/host/sessions', ['X-Host-Code', 'demo'], { title: 'Yoga', startsAt: '2027-01-04T10:00:00Z', durationMin: 60, capacity: 20 }],
    ['host.conference', (a) => a.host.conference('demo'), 'GET', '/api/kit/host/conference', ['X-Host-Code', 'demo'], undefined],
    ['host.saveConference', (a) => a.host.saveConference('demo', { configSource: 'kit' }), 'POST', '/api/kit/host/conference', ['X-Host-Code', 'demo'], { configSource: 'kit' }],
    ['host.resetConference', (a) => a.host.resetConference('demo'), 'POST', '/api/kit/host/conference/reset', ['X-Host-Code', 'demo'], {}],
    ['host.webhookTest', (a) => a.host.webhookTest('demo'), 'POST', '/api/kit/host/webhook-test', ['X-Host-Code', 'demo'], {}],
    ['host.contacts', (a) => a.host.contacts('demo'), 'GET', '/api/kit/host/contacts', ['X-Host-Code', 'demo'], undefined],
    ['host.recordings', (a) => a.host.recordings('demo'), 'GET', '/api/kit/host/recordings', ['X-Host-Code', 'demo'], undefined],
  ];

  it.each(rows)('%s', async (_name, call, method, path, secret, body) => {
    const seen: Call[] = [];
    const api = createClient({ baseUrl: 'http://localhost:4030', fetch: (async (url: string, init: RequestInit = {}) => {
      seen.push({ url, init });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch });
    await call(api);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe(`http://localhost:4030${path}`);
    expect(seen[0].init.method).toBe(method);
    const sent = seen[0].init.headers as Record<string, string>;
    expect(sent.Accept).toBe('application/json');
    if (secret) expect(sent[secret[0]]).toBe(secret[1]);
    // Only the one secret the call needs goes out.
    for (const h of ['X-Booking-Token', 'X-Order-Token', 'X-Host-Code']) if (!secret || h !== secret[0]) expect(sent[h]).toBeUndefined();
    if (body === undefined) expect(seen[0].init.body).toBeUndefined();
    else expect(JSON.parse(String(seen[0].init.body))).toEqual(body);
  });

  it('maps 409 answers: a full session, a taken slot, not admitted yet', async () => {
    const api = createClient({ baseUrl: 'http://localhost:4030', fetch: fakeFetch({
      '/api/kit/bookings': [409, { error: 'full', message: 'This class is full.' }],
      '/api/kit/bookings/b_1/join': [409, { error: 'not_admitted', message: 'Please wait to be let in.' }],
    }) });
    const full = await api.book({ name: 'J', email: 'j@example.com', sessionId: 's_1' }).catch((e) => e);
    expect([full.status, full.code, full.message]).toEqual([409, 'full', 'This class is full.']);
    const wait = await api.join('b_1', 't').catch((e) => e);
    expect([wait.status, wait.code]).toEqual([409, 'not_admitted']);
    expect(isPaymentRequired(wait)).toBe(false);
  });
});
