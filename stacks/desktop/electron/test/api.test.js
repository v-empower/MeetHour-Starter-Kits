// The kit API client (src/shared/api.js): every endpoint with its method, headers and body, the error codes the screens
// act on (401, 402 payment_required / plan_required, 409 not_admitted / too_early, 503 demo_unavailable), an
// unreachable server, a timeout, answers that are not JSON, and errors that survive the trip to the window.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  cleanServerAddress, createClient, errorMessage, isDemoUnavailable, isHostAuth, isPaymentRequired, isPlanRequired, isUnreachable, KitApiError,
  normaliseBase, planName, planRequiredMessage, resolveApiBase,
} from '../src/shared/api.js';

let calls = [];

/** A fetch that answers from a table (path → [status, body]) and records what it was asked. */
function fakeFetch(answers) {
  return async (url, init = {}) => {
    calls.push({ url, init });
    const key = Object.keys(answers).sort((a, b) => b.length - a.length).find((k) => url.endsWith(k) || url.includes(`${k}?`));
    const answer = key ? answers[key] : [404, { error: 'not_found', message: 'No such kit API route.' }];
    if (answer instanceof Error) throw answer;
    const [status, body] = answer;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
}
const headers = (c) => c.init.headers;
const body = (c) => JSON.parse(String(c.init.body));

beforeEach(() => {
  calls = [];
});

describe('the kit server address', () => {
  it('uses kit.config.json apiUrl, else this computer on apiPort', () => {
    expect(resolveApiBase('http://192.168.1.20:3000/', 'desktop')).toBe('http://192.168.1.20:3000');
    expect(resolveApiBase('kit.example.com', 'desktop')).toBe('http://kit.example.com');
    expect(resolveApiBase('', 'desktop')).toBe('http://localhost:3000');
    expect(resolveApiBase(undefined, 'desktop', 3730)).toBe('http://localhost:3730');
    expect(resolveApiBase(null, 'android', 8080)).toBe('http://10.0.2.2:8080');
    expect(resolveApiBase('', 'desktop', -1)).toBe('http://localhost:3000');
    expect(normaliseBase('https://kit.example.com///')).toBe('https://kit.example.com');
  });

  it('checks what is typed in Settings', () => {
    expect(cleanServerAddress('')).toBe('');
    expect(cleanServerAddress('  ')).toBe('');
    expect(cleanServerAddress('192.168.1.20:3000')).toBe('http://192.168.1.20:3000');
    expect(cleanServerAddress('https://kit.example.com/')).toBe('https://kit.example.com');
    expect(cleanServerAddress('https://kit.example.com/clinic/')).toBe('https://kit.example.com/clinic');
    expect(cleanServerAddress('ftp://nope')).toBeNull();
    expect(cleanServerAddress('javascript:alert(1)')).toBeNull();
    expect(cleanServerAddress('http://user:pass@example.com')).toBeNull();
    expect(cleanServerAddress('http://')).toBeNull();
  });
});

describe('kit API client: public and guest endpoints', () => {
  it('health, config, slots and sessions are GETs without secrets', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({
      '/api/kit/health': [200, { ok: true, mode: 'demo', theme: 'clinic', useCase: 'telehealth', version: '1.1.0' }],
      '/api/kit/config': [200, { mode: 'demo', theme: { key: 'clinic' } }],
      '/api/kit/slots': [200, { date: '2026-12-30', timezone: 'UTC', slots: [] }],
      '/api/kit/sessions': [200, { sessions: [] }],
    }) });
    expect((await api.health()).version).toBe('1.1.0');
    expect((await api.config()).mode).toBe('demo');
    await api.slots('2026-12-30');
    await api.sessions();
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ['GET', 'http://localhost:3730/api/kit/health'],
      ['GET', 'http://localhost:3730/api/kit/config'],
      ['GET', 'http://localhost:3730/api/kit/slots?date=2026-12-30'],
      ['GET', 'http://localhost:3730/api/kit/sessions'],
    ]);
    for (const c of calls) {
      expect(headers(c)['X-Booking-Token']).toBeUndefined();
      expect(headers(c)['X-Host-Code']).toBeUndefined();
      expect(c.init.body).toBeUndefined();
    }
  });

  it('books, then sends the booking token to the guest endpoints', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({
      '/api/kit/bookings': [201, { booking: { id: 'b_1' }, session: { id: 's_1' }, guestToken: 'tok' }],
      '/api/kit/bookings/b_1': [200, { booking: { id: 'b_1', status: 'booked' }, session: { id: 's_1' } }],
      '/api/kit/bookings/b_1/checkin': [200, { booking: { id: 'b_1', status: 'waiting' } }],
      '/api/kit/bookings/b_1/join': [200, { join: { meetingId: 'MHR1' } }],
    }) });
    const booked = await api.book({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2026-12-30T10:00:00.000Z' });
    expect(booked.guestToken).toBe('tok');
    expect(calls[0].init.method).toBe('POST');
    expect(body(calls[0])).toEqual({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2026-12-30T10:00:00.000Z' });
    expect(headers(calls[0])['Content-Type']).toBe('application/json');
    expect(headers(calls[0])['X-Booking-Token']).toBeUndefined();

    await api.booking('b_1', 'tok');
    expect(calls[1]).toMatchObject({ url: 'http://localhost:3730/api/kit/bookings/b_1', init: { method: 'GET' } });
    expect(headers(calls[1])['X-Booking-Token']).toBe('tok');
    expect((await api.checkin('b_1', 'tok')).booking.status).toBe('waiting');
    expect(headers(calls[2])['X-Booking-Token']).toBe('tok');
    expect(calls[2].init.body).toBe('{}');
    expect((await api.join('b_1', 'tok')).join.meetingId).toBe('MHR1');
    expect(calls[3].init.method).toBe('POST');
    expect(headers(calls[3])['X-Booking-Token']).toBe('tok');
  });

  it('encodes path and query parts', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({ '/api/kit/slots': [200, { slots: [] }] }) });
    await api.slots('2026-12-30&x=1');
    expect(calls[0].url).toBe('http://localhost:3730/api/kit/slots?date=2026-12-30%26x%3D1');
    await api.booking('b/../x', 't').catch(() => undefined);
    expect(calls[1].url).toBe('http://localhost:3730/api/kit/bookings/b%2F..%2Fx');
  });
});

describe('kit API client: host endpoints', () => {
  it('sends the host code (X-Host-Code) to every host endpoint', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730/', fetch: fakeFetch({
      '/api/kit/host/login': [200, { ok: true }],
      '/api/kit/host/overview': [200, { waiting: [], upcoming: [], events: [], orders: [], mode: 'demo' }],
      '/api/kit/host/bookings/b_9/admit': [200, { booking: { id: 'b_9', status: 'admitted' } }],
      '/api/kit/host/sessions/s_1/join': [200, { join: { role: 'host' } }],
      '/api/kit/host/sessions': [201, { session: { id: 's_2' } }],
      '/api/kit/host/conference': [200, { settings: { toolbar: ['chat'] } }],
      '/api/kit/host/conference/reset': [200, { settings: { toolbar: [] } }],
      '/api/kit/host/contacts': [200, { contacts: [] }],
      '/api/kit/host/recordings': [200, { recordings: [] }],
      '/api/kit/host/webhook-test': [200, { event: { type: 'test' } }],
    }) });
    await api.host.login('demo');
    expect(body(calls[0])).toEqual({ code: 'demo' });
    expect(headers(calls[0])['X-Host-Code']).toBeUndefined();
    await api.host.overview('demo');
    await api.host.admit('demo', 'b_9');
    await api.host.join('demo', 's_1', 'Clinician');
    expect(body(calls[3])).toEqual({ name: 'Clinician' });
    await api.host.join('demo', 's_1');
    expect(body(calls[4])).toEqual({});
    await api.host.createSession('demo', { title: 'Yoga', startsAt: '2027-01-02T10:00:00Z', durationMin: 60, capacity: 12 });
    expect(body(calls[5])).toEqual({ title: 'Yoga', startsAt: '2027-01-02T10:00:00Z', durationMin: 60, capacity: 12 });
    await api.host.conference('demo');
    await api.host.saveConference('demo', { toolbar: ['chat'], themeColors: false });
    expect(body(calls[7])).toEqual({ toolbar: ['chat'], themeColors: false });
    await api.host.resetConference('demo');
    await api.host.contacts('demo');
    await api.host.recordings('demo');
    await api.host.webhookTest('demo');
    expect(calls[1].url).toBe('http://localhost:3730/api/kit/host/overview');
    for (const c of calls.slice(1)) expect(headers(c)['X-Host-Code']).toBe('demo');
    expect(calls.map((c) => c.init.method)).toEqual(['POST', 'GET', 'POST', 'POST', 'POST', 'POST', 'GET', 'POST', 'POST', 'GET', 'GET', 'POST']);
  });
});

describe('kit API 1.1: payments, products, orders, observer', () => {
  const booking = (over = {}) => ({ id: 'b_1', sessionId: 's_1', name: 'Jordan Reyes', email: 'jordan@example.com', status: 'booked', paymentStatus: 'unpaid', amount: 2500, currency: 'USD', ...over });

  it('pays a booking with its token (test payments: paid at once)', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({ '/api/kit/bookings/b_1/pay': [200, { booking: booking({ paymentStatus: 'paid' }) }] }) });
    const r = await api.pay('b_1', 'tok');
    expect(r.booking.paymentStatus).toBe('paid');
    expect(r.checkoutUrl).toBeUndefined();
    expect(calls[0]).toMatchObject({ url: 'http://localhost:3730/api/kit/bookings/b_1/pay', init: { method: 'POST' } });
    expect(headers(calls[0])['X-Booking-Token']).toBe('tok');
    expect(body(calls[0])).toEqual({});
  });

  it('passes returnUrl and hands back the Stripe Checkout URL', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({ '/api/kit/bookings/b_1/pay': [200, { booking: booking(), checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1' }] }) });
    const r = await api.pay('b_1', 'tok', 'http://localhost:3730/visit/b_1');
    expect(r.checkoutUrl).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
    expect(body(calls[0])).toEqual({ returnUrl: 'http://localhost:3730/visit/b_1' });
  });

  it('lists products and places an order without any token', async () => {
    const product = { id: 'p_1', name: 'Linen apron', description: 'Hand-made', price: 3200, currency: 'USD', imageUrl: '' };
    const order = { id: 'o_1', productId: 'p_1', productName: 'Linen apron', quantity: 2, amount: 6400, currency: 'USD', buyerName: 'Jordan Reyes', buyerEmail: 'jordan@example.com', status: 'paid', createdAt: '2026-12-31T10:00:00Z', paidAt: '2026-12-31T10:00:00Z' };
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({
      '/api/kit/products': [200, { products: [product] }],
      '/api/kit/orders': [201, { order, orderToken: 'otok' }],
    }) });
    expect((await api.products()).products).toEqual([product]);
    expect(calls[0].init.method).toBe('GET');
    const r = await api.order({ productId: 'p_1', quantity: 2, name: 'Jordan Reyes', email: 'jordan@example.com' });
    expect(r.orderToken).toBe('otok');
    expect(r.order.amount).toBe(6400);
    expect(calls[1]).toMatchObject({ url: 'http://localhost:3730/api/kit/orders', init: { method: 'POST' } });
    expect(body(calls[1])).toEqual({ productId: 'p_1', quantity: 2, name: 'Jordan Reyes', email: 'jordan@example.com' });
    expect(headers(calls[1])['X-Booking-Token']).toBeUndefined();
    expect(headers(calls[1])['X-Order-Token']).toBeUndefined();
  });

  it('looks an order up with X-Order-Token (never the booking token)', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({ '/api/kit/orders/o_1': [200, { order: { id: 'o_1', status: 'unpaid' } }] }) });
    expect((await api.getOrder('o_1', 'otok')).order.status).toBe('unpaid');
    expect(calls[0].init.method).toBe('GET');
    expect(headers(calls[0])['X-Order-Token']).toBe('otok');
    expect(headers(calls[0])['X-Booking-Token']).toBeUndefined();
    await api.getOrder('o/1', 'otok').catch(() => undefined);
    expect(calls[1].url).toBe('http://localhost:3730/api/kit/orders/o%2F1');
  });

  it('asks to observe a session with the host code (name only when given)', async () => {
    const join = { domain: 'meethour.io', meetingId: 'MHR1', jwt: 'j', passcode: 'p', displayName: 'Quality reviewer (observer)', role: 'observer', demo: true, observerVisible: true };
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({ '/api/kit/host/sessions/s_1/observe': [200, { join }] }) });
    const r = await api.host.observe('demo', 's_1');
    expect(r.join.role).toBe('observer');
    expect(r.join.observerVisible).toBe(true);
    expect(calls[0].init.method).toBe('POST');
    expect(headers(calls[0])['X-Host-Code']).toBe('demo');
    expect(body(calls[0])).toEqual({});
    await api.host.observe('demo', 's_1', 'Sam');
    expect(body(calls[1])).toEqual({ name: 'Sam' });
  });
});

describe('errors the screens act on', () => {
  it('maps API errors to their codes, with the extra fields (409, 503, 401)', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({
      '/api/kit/bookings/b_1/join': [409, { error: 'too_early', message: 'It is too early to join.', startsAt: '2026-12-30T10:00:00Z' }],
      '/api/kit/bookings/b_4/join': [409, { error: 'not_admitted', message: 'Wait to be let in.' }],
      '/api/kit/bookings/b_2/join': [503, { error: 'demo_unavailable', message: 'Demo meetings are switched off.' }],
      '/api/kit/host/overview': [401, { error: 'host_auth', message: 'Sign in with the host code.' }],
      '/api/kit/bookings/b_5': [409, { error: 'full', message: 'This session is full.' }],
    }) });
    const early = await api.join('b_1', 't').catch((e) => e);
    expect(early).toBeInstanceOf(KitApiError);
    expect(early).toMatchObject({ code: 'too_early', status: 409, url: 'http://localhost:3730/api/kit/bookings/b_1/join' });
    expect(early.body.startsAt).toBe('2026-12-30T10:00:00Z');
    expect((await api.join('b_4', 't').catch((e) => e)).code).toBe('not_admitted');
    const demo = await api.join('b_2', 't').catch((e) => e);
    expect(isDemoUnavailable(demo)).toBe(true);
    expect(demo.message).toBe('Demo meetings are switched off.');
    const auth = await api.host.overview('wrong').catch((e) => e);
    expect(isHostAuth(auth)).toBe(true);
    expect(isUnreachable(auth)).toBe(false);
    expect(isHostAuth(new KitApiError('x', 'http_401', 401, ''))).toBe(true);
    expect((await api.booking('b_5', 't').catch((e) => e)).code).toBe('full');
  });

  it('tells 402 payment_required and plan_required apart', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({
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

  it('reports an unreachable server with the URL it tried', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({ '/api/kit/config': new TypeError('fetch failed') }) });
    const e = await api.config().catch((x) => x);
    expect(isUnreachable(e)).toBe(true);
    expect(e).toMatchObject({ code: 'network', status: 0, url: 'http://localhost:3730/api/kit/config' });
    expect(e.message).toContain('http://localhost:3730');
  });

  it('times out a server that never answers', async () => {
    const hang = (url, init = {}) => new Promise((_, reject) => {
      calls.push({ url, init });
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: hang, timeoutMs: 20 });
    const e = await api.health().catch((x) => x);
    expect(e.code).toBe('timeout');
    expect(isUnreachable(e)).toBe(true);
  });

  it('explains answers that are not JSON (the address points at another server)', async () => {
    const api = createClient({ baseUrl: 'http://localhost:3730', fetch: fakeFetch({
      '/api/kit/health': [200, '<html>hello</html>'],
      '/api/kit/config': [502, '<html>Bad gateway</html>'],
    }) });
    expect((await api.health().catch((x) => x)).code).toBe('bad_response');
    const gateway = await api.config().catch((x) => x);
    expect(gateway).toMatchObject({ code: 'http_502', status: 502 });
  });

  it('keeps code, status, URL and body across the trip to the window (IPC)', () => {
    const e = new KitApiError('Wait to be let in.', 'not_admitted', 409, 'http://localhost:3730/api/kit/bookings/b_1/join', { startsAt: 'x' });
    const back = KitApiError.from(JSON.parse(JSON.stringify(e.toJSON())));
    expect(back).toBeInstanceOf(KitApiError);
    expect(back).toMatchObject({ message: 'Wait to be let in.', code: 'not_admitted', status: 409, url: e.url, body: { startsAt: 'x' } });
    expect(KitApiError.from(null)).toMatchObject({ code: 'unknown', status: 0 });
  });
});
