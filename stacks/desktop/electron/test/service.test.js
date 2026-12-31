// The main process's side of the kit API (src/main/service.js) and what it keeps (src/main/store.js): the window
// names a booking or an order, the main process adds its token; the host code is kept after a good sign-in and
// forgotten on a 401; every join tells which origin gets the camera; only listed calls run.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient, KitApiError } from '../src/shared/api.js';
import { createService, errorForWindow } from '../src/main/service.js';
import { createStore, MAX_ORDERS, MAX_SAVED, plainCodec } from '../src/main/store.js';

let dir;
let calls;
let routes;

function fakeFetch(url, init = {}) {
  calls.push({ url, init, headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined });
  const path = new URL(url).pathname;
  const hit = Object.entries(routes).find(([k]) => path === k);
  const [status, body] = hit ? (typeof hit[1] === 'function' ? hit[1](init) : hit[1]) : [404, { error: 'not_found', message: 'No such route.' }];
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

const booking = (over = {}) => ({ id: 'b_1', sessionId: 's_1', name: 'Jordan Reyes', email: 'jordan@example.com', status: 'booked', paymentStatus: 'none', ...over });
const session = { id: 's_1', title: 'Video visit', startsAt: '2027-01-04T10:00:00Z', durationMin: 30 };
const join_ = (over = {}) => ({ domain: 'meethour.io', meetingId: 'MHR1', jwt: 'j', passcode: '', displayName: 'Jordan Reyes', role: 'guest', demo: true, ...over });

function setUp(extra = {}) {
  const store = createStore({ file: join(dir, 'kit-store.json'), codec: extra.codec });
  const joins = [];
  const bases = [];
  const service = createService({
    store,
    defaultApiBase: 'http://localhost:3730',
    makeClient: (baseUrl) => {
      bases.push(baseUrl);
      return createClient({ baseUrl, fetch: fakeFetch });
    },
    onJoin: (j) => joins.push(j),
  });
  return { store, service, joins, bases };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kit-electron-service-'));
  calls = [];
  routes = {};
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('guest calls: the main process keeps the booking token', () => {
  it('stores the guest token at booking and never hands it to the window', async () => {
    routes['/api/kit/bookings'] = [201, { booking: booking(), session, guestToken: 'secret-guest-token' }];
    routes['/api/kit/bookings/b_1'] = [200, { booking: booking(), session }];
    routes['/api/kit/bookings/b_1/checkin'] = [200, { booking: booking({ status: 'waiting' }) }];
    routes['/api/kit/bookings/b_1/pay'] = [200, { booking: booking({ paymentStatus: 'paid' }) }];
    const { service, store } = setUp();
    const r = await service.call('book', [{ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: '2027-01-04T10:00:00Z', extra: 'dropped' }]);
    expect(r).toEqual({ booking: booking(), session });
    expect(JSON.stringify(r)).not.toContain('secret-guest-token');
    expect(calls[0].body).toEqual({ name: 'Jordan Reyes', email: 'jordan@example.com', notes: '', startsAt: '2027-01-04T10:00:00Z' });
    expect(store.bookingToken('b_1')).toBe('secret-guest-token');
    expect(store.bookings()).toEqual([{ id: 'b_1', title: 'Video visit', startsAt: session.startsAt, durationMin: 30, name: 'Jordan Reyes', email: 'jordan@example.com' }]);

    await service.call('booking', ['b_1']);
    await service.call('checkin', ['b_1']);
    await service.call('pay', ['b_1']);
    for (const c of calls.slice(1)) expect(c.headers['X-Booking-Token']).toBe('secret-guest-token');
  });

  it('says a booking is not on this computer when it has no token, without asking the server', async () => {
    const { service } = setUp();
    const e = await service.call('booking', ['b_unknown']).catch((x) => x);
    expect(e).toBeInstanceOf(KitApiError);
    expect(e.code).toBe('not_on_device');
    expect(calls).toHaveLength(0);
  });

  it('forgets a booking the kit server no longer has (404)', async () => {
    routes['/api/kit/bookings'] = [201, { booking: booking(), session, guestToken: 't' }];
    routes['/api/kit/bookings/b_1'] = [404, { error: 'not_found', message: 'No such booking.' }];
    const { service, store } = setUp();
    await service.call('book', [{ name: 'J', email: 'j@example.com', startsAt: 'x' }]);
    await expect(service.call('booking', ['b_1'])).rejects.toMatchObject({ status: 404 });
    expect(store.bookings()).toEqual([]);
    expect(store.bookingToken('b_1')).toBeNull();
  });

  it('a join tells the main process the meeting origin', async () => {
    routes['/api/kit/bookings'] = [201, { booking: booking(), session, guestToken: 't' }];
    routes['/api/kit/bookings/b_1/join'] = [200, { join: join_({ domain: 'video.example.com' }) }];
    const { service, joins } = setUp();
    await service.call('book', [{ name: 'J', email: 'j@example.com', startsAt: 'x' }]);
    const r = await service.call('join', ['b_1']);
    expect(r.join.meetingId).toBe('MHR1');
    expect(joins.map((j) => j.domain)).toEqual(['video.example.com']);
  });

  it('passes 402 / 409 errors through with their codes', async () => {
    routes['/api/kit/bookings'] = [201, { booking: booking(), session, guestToken: 't' }];
    routes['/api/kit/bookings/b_1/join'] = [402, { error: 'payment_required', message: 'Please pay to join.' }];
    const { service, joins } = setUp();
    await service.call('book', [{ name: 'J', email: 'j@example.com', startsAt: 'x' }]);
    const e = await service.call('join', ['b_1']).catch((x) => x);
    expect(errorForWindow(e)).toMatchObject({ name: 'KitApiError', code: 'payment_required', status: 402 });
    expect(joins).toHaveLength(0);
    expect(errorForWindow(new Error('boom'))).toMatchObject({ code: 'unknown', message: 'boom' });
  });
});

describe('orders: the main process keeps the order token', () => {
  const order = (over = {}) => ({ id: 'o_1', productId: 'p_1', productName: 'Linen apron', quantity: 2, amount: 6400, currency: 'USD', buyerName: 'Jordan Reyes', buyerEmail: 'jordan@example.com', status: 'unpaid', createdAt: '2027-01-01T10:00:00Z', paidAt: null, ...over });

  it('stores it, hands back the order and checkout URL only, and refreshes unpaid orders with it', async () => {
    routes['/api/kit/orders'] = [201, { order: order(), orderToken: 'secret-order-token', checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_9' }];
    let paid = false;
    routes['/api/kit/orders/o_1'] = () => [200, { order: order(paid ? { status: 'paid', paidAt: '2027-01-01T10:01:00Z' } : {}) }];
    const { service, store } = setUp();
    const r = await service.call('order', [{ productId: 'p_1', quantity: 2, name: 'Jordan Reyes', email: 'jordan@example.com' }]);
    expect(r).toEqual({ order: order(), checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_9' });
    expect(JSON.stringify(r)).not.toContain('secret-order-token');
    expect(store.orderToken('o_1')).toBe('secret-order-token');
    expect((await service.call('orders'))[0].status).toBe('unpaid');
    paid = true;
    expect((await service.call('orders'))[0].status).toBe('paid');
    const lookups = calls.filter((c) => c.url.endsWith('/api/kit/orders/o_1'));
    expect(lookups).toHaveLength(2);
    for (const c of lookups) expect(c.headers['X-Order-Token']).toBe('secret-order-token');
    // Paid orders are not asked about again.
    await service.call('orders');
    expect(calls.filter((c) => c.url.endsWith('/api/kit/orders/o_1'))).toHaveLength(2);
    expect((await service.call('getOrder', ['o_1'])).order.status).toBe('paid');
  });

  it('forgets an order the kit server no longer has', async () => {
    routes['/api/kit/orders'] = [201, { order: order(), orderToken: 't' }];
    routes['/api/kit/orders/o_1'] = [404, { error: 'not_found', message: 'No such order.' }];
    const { service, store } = setUp();
    await service.call('order', [{ productId: 'p_1', name: 'J', email: 'j@example.com' }]);
    expect(await service.call('orders')).toEqual([]);
    expect(store.orderToken('o_1')).toBeNull();
  });
});

describe('host calls: the host code', () => {
  it('signs in, keeps the code, sends it as X-Host-Code, forgets it on 401', async () => {
    routes['/api/kit/host/login'] = (init) => (JSON.parse(init.body).code === 'demo' ? [200, { ok: true }] : [401, { error: 'host_auth', message: 'Wrong host code.' }]);
    let valid = true;
    routes['/api/kit/host/overview'] = () => (valid ? [200, { waiting: [], upcoming: [], events: [], orders: [], mode: 'demo' }] : [401, { error: 'host_auth', message: 'Sign in.' }]);
    routes['/api/kit/host/bookings/b_1/admit'] = [200, { booking: booking({ status: 'admitted' }) }];
    routes['/api/kit/host/sessions/s_1/join'] = [200, { join: join_({ role: 'host' }) }];
    routes['/api/kit/host/sessions/s_1/observe'] = [200, { join: join_({ role: 'guest', observerVisible: true }) }];
    const { service, store, joins } = setUp();
    expect(await service.call('host.status')).toEqual({ signedIn: false });
    await expect(service.call('host.overview')).rejects.toMatchObject({ code: 'host_auth', status: 401 });
    expect(calls).toHaveLength(0);
    await expect(service.call('host.login', ['wrong'])).rejects.toMatchObject({ code: 'host_auth' });
    expect(store.hostCode()).toBeNull();
    await service.call('host.login', [' demo ']);
    expect(store.hostCode()).toBe('demo');
    expect(await service.call('host.status')).toEqual({ signedIn: true });
    await service.call('host.overview');
    await service.call('host.admit', ['b_1']);
    await service.call('host.join', ['s_1', 'Clinician']);
    await service.call('host.observe', ['s_1']);
    expect(joins).toHaveLength(2);
    for (const c of calls.filter((x) => !x.url.endsWith('/login'))) expect(c.headers['X-Host-Code']).toBe('demo');
    valid = false;
    await expect(service.call('host.overview')).rejects.toMatchObject({ code: 'host_auth' });
    expect(store.hostCode()).toBeNull();
    await service.call('host.login', ['demo']);
    await service.call('host.logout');
    expect(store.hostCode()).toBeNull();
  });
});

describe('settings and the list of calls', () => {
  it('changes the server address (checked) and talks to the new one', async () => {
    routes['/api/kit/health'] = [200, { ok: true }];
    const { service, store, bases } = setUp();
    expect(await service.call('settings.get')).toEqual({ serverAddress: '', apiBase: 'http://localhost:3730', defaultApiBase: 'http://localhost:3730' });
    expect(await service.call('settings.setServer', ['192.168.1.20:3000/'])).toMatchObject({ serverAddress: 'http://192.168.1.20:3000', apiBase: 'http://192.168.1.20:3000' });
    await service.call('health');
    expect(calls[0].url).toBe('http://192.168.1.20:3000/api/kit/health');
    await expect(service.call('settings.setServer', ['file:///etc/passwd'])).rejects.toMatchObject({ code: 'bad_address' });
    expect(store.serverAddress()).toBe('http://192.168.1.20:3000');
    await service.call('settings.setServer', ['']);
    expect(bases.at(-1)).toBe('http://localhost:3730');
  });

  it('refuses calls that are not on its list', async () => {
    const { service } = setUp();
    for (const method of ['request', 'constructor', '__proto__', 'toString', 'host', 'client.request']) {
      await expect(service.call(method, [])).rejects.toMatchObject({ code: 'bad_call' });
    }
    expect(service.methods).toContain('host.observe');
    expect(service.methods).not.toContain('request');
  });
});

describe('the store', () => {
  it('keeps the last 5 bookings and 10 orders, and drops the tokens of the rest', () => {
    const store = createStore({ file: join(dir, 's.json') });
    for (let i = 1; i <= MAX_SAVED + 2; i++) store.saveBooking({ id: `b_${i}`, title: 'x', startsAt: '', durationMin: 30 }, `t${i}`);
    expect(store.bookings().map((b) => b.id)).toEqual(['b_7', 'b_6', 'b_5', 'b_4', 'b_3']);
    expect(store.bookingToken('b_1')).toBeNull();
    expect(store.bookingToken('b_2')).toBeNull();
    expect(store.bookingToken('b_7')).toBe('t7');
    for (let i = 1; i <= MAX_ORDERS + 1; i++) store.saveOrder({ id: `o_${i}`, status: 'unpaid' }, `ot${i}`);
    expect(store.orders()).toHaveLength(MAX_ORDERS);
    expect(store.orderToken('o_1')).toBeNull();
    store.forgetBooking('b_7');
    expect(store.bookingToken('b_7')).toBeNull();
  });

  it('writes secrets through the codec only (the system keychain in the app), and reads them back after a restart', () => {
    const file = join(dir, 'enc.json');
    const codec = { encrypt: (s) => `enc:${Buffer.from(s).toString('base64')}`, decrypt: (v) => (v.startsWith('enc:') ? Buffer.from(v.slice(4), 'base64').toString() : null) };
    const store = createStore({ file, codec });
    store.setHostCode('host-secret');
    store.saveBooking({ id: 'b_1', title: 'x', startsAt: '', durationMin: 30 }, 'guest-secret');
    store.setServerAddress('http://localhost:3730');
    store.setScheme('dark');
    const raw = readFileSync(file, 'utf8');
    expect(raw).not.toContain('host-secret');
    expect(raw).not.toContain('guest-secret');
    const again = createStore({ file, codec });
    expect(again.hostCode()).toBe('host-secret');
    expect(again.bookingToken('b_1')).toBe('guest-secret');
    expect(again.serverAddress()).toBe('http://localhost:3730');
    expect(again.scheme()).toBe('dark');
    // A codec that cannot read a value (another computer's keychain): treated as signed out, no crash.
    const broken = createStore({ file, codec: { encrypt: plainCodec.encrypt, decrypt: () => { throw new Error('keychain'); } } });
    expect(broken.hostCode()).toBeNull();
  });

  it('starts empty from a missing or broken file', () => {
    const store = createStore({ file: join(dir, 'missing', 'kit-store.json') });
    expect(store.bookings()).toEqual([]);
    expect(store.scheme()).toBe('system');
    expect(store.serverAddress()).toBe('');
    store.setScheme('sepia');
    expect(store.scheme()).toBe('system');
  });
});
