// The kit API over HTTP (the app on a random port): status, JSON shape (contract/kit-api.md), host auth, webhooks.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { catalog, useCase } from '../src/kit.js';
import * as mh from '../src/meethour.js';
import * as stripe from '../src/stripe.js';
import * as kit from '../src/service.js';
import { load, update } from '../src/store.js';
import { cleanup, fakeDemo, fakeFetch, fakeLive, firstFreeSlot, liveMode, nextWeekday, respond, setup } from './helpers.js';

/** @type {Awaited<ReturnType<typeof import('./helpers.js').startApp>>} */
let app;
before(async () => { app = await (await import('./helpers.js')).startApp(); });
after(() => app.close());
beforeEach(setup);
afterEach(cleanup);

const HOST = { 'X-Host-Code': 'demo' };
const book = async () => (await app.request('POST', '/api/kit/bookings', { body: { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: firstFreeSlot(kit) } })).json;

describe('public routes', () => {
  it('GET /api/kit/health', async () => {
    const r = await app.request('GET', '/api/kit/health');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.deepEqual(r.json, { ok: true, mode: 'demo', theme: 'clinic', useCase: 'telehealth', version: catalog().version });
    assert.equal(r.headers.get('x-powered-by'), null);
  });

  it('GET /api/kit/config', async () => {
    let r = await app.request('GET', '/api/kit/config');
    assert.equal(r.status, 200);
    assert.deepEqual([r.json.mode, r.json.appName, r.json.theme.key, r.json.useCase.key, r.json.hostCodeHint, r.json.brand, r.json.timezone, r.json.payments],
      ['demo', 'Clinic', 'clinic', 'telehealth', 'demo', null, 'UTC', null]);
    assert.deepEqual(r.json.conference, { domain: 'meethour.io' });
    assert.equal(r.json.theme.photoUrl, `${app.base}/themes/clinic.jpg`);
    assert.ok(r.json.theme.texts.features.length && r.json.useCase.copy.book && r.json.useCase.conference.toolbar);
    process.env.KIT_PUBLIC_URL = 'https://kit.example.com/';
    process.env.KIT_USE_CASE = 'paid-sessions';
    r = await app.request('GET', '/api/kit/config');
    assert.equal(r.json.theme.photoUrl, 'https://kit.example.com/themes/clinic.jpg');
    assert.deepEqual(r.json.payments, { provider: 'test', mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
  });

  it('GET /api/kit/config for my-brand kits has the brand as used', async () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9', KIT_BRAND_ACCENT: '#f59e0b', KIT_BRAND_LOGO_URL: 'https://example.com/bright.svg' });
    const r = await app.request('GET', '/api/kit/config');
    assert.deepEqual([r.json.theme.key, r.json.theme.name, r.json.appName, r.json.theme.colors.dark], ['my-brand', 'Bright Dental', 'Bright Dental', '#064a69']);
    assert.deepEqual(r.json.brand, { name: 'Bright Dental', logo: 'https://example.com/bright.svg', colors: r.json.theme.colors });
    // The page draws the logo from that answer (test/dom.test.js); the server names the brand in the head.
    const home = await app.request('GET', '/');
    assert.ok(home.text.includes('<title>Bright Dental</title>'));
    assert.ok(home.text.includes('<meta property="og:site_name" content="Bright Dental">'));
  });

  it('GET /api/kit/slots', async () => {
    const date = nextWeekday();
    const r = await app.request('GET', `/api/kit/slots?date=${date}`);
    assert.deepEqual([r.status, r.json.date, r.json.timezone, r.json.slots.length], [200, date, 'UTC', 16]);
    assert.deepEqual(Object.keys(r.json.slots[0]), ['startsAt', 'available']);
    const bad = await app.request('GET', '/api/kit/slots');
    assert.deepEqual([bad.status, bad.json], [422, { error: 'invalid_date', message: 'Use a date like 2026-12-30.' }]);
  });

  it('GET /api/kit/sessions', async () => {
    assert.deepEqual((await app.request('GET', '/api/kit/sessions')).json, { sessions: [] }); // one-to-one kits book free times
    rmSync(String(process.env.KIT_STORE_PATH)); // a new kit
    process.env.KIT_USE_CASE = 'classroom';
    const r = await app.request('GET', '/api/kit/sessions');
    assert.equal(r.json.sessions.length, 3);
    assert.deepEqual(Object.keys(r.json.sessions[0]), ['id', 'title', 'kind', 'startsAt', 'durationMin', 'capacity', 'seatsLeft', 'status', 'hasMeeting']);
    assert.equal(r.json.sessions[0].kind, 'group');
  });

  it('POST /api/kit/bookings', async () => {
    const r = await app.request('POST', '/api/kit/bookings', { body: { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: firstFreeSlot(kit) } });
    assert.equal(r.status, 201);
    assert.deepEqual(Object.keys(r.json), ['booking', 'session', 'guestToken']);
    assert.deepEqual(Object.keys(r.json.booking), ['id', 'sessionId', 'name', 'email', 'notes', 'status', 'paymentStatus', 'createdAt', 'updatedAt']);
    assert.deepEqual([r.json.session.kind, r.json.session.seatsLeft, r.json.session.hasMeeting], ['slot', 0, false]);
    assert.match(r.json.guestToken, /^[A-Za-z0-9_-]{43,}$/);
    const again = await app.request('POST', '/api/kit/bookings', { body: { name: 'Sam', email: 'sam@example.com', startsAt: r.json.booking && r.json.session.startsAt } });
    assert.deepEqual([again.status, again.json.error], [409, 'taken']);
    const empty = await app.request('POST', '/api/kit/bookings', { body: { name: '', email: 'x@y.z' } });
    assert.deepEqual([empty.status, empty.json], [422, { error: 'invalid', message: 'Please enter your name.' }]);
    assert.equal((await app.request('POST', '/api/kit/bookings', { raw: 'not json' })).json.error, 'invalid');
  });

  it('GET /api/kit/bookings/{id} with the booking token (header or ?token=)', async () => {
    const r = await book();
    const ok = await app.request('GET', `/api/kit/bookings/${r.booking.id}`, { headers: { 'X-Booking-Token': r.guestToken } });
    assert.deepEqual([ok.status, ok.json.booking.id, ok.json.session.id, ok.json.booking.tokenHash], [200, r.booking.id, r.session.id, undefined]);
    assert.equal((await app.request('GET', `/api/kit/bookings/${r.booking.id}?token=${r.guestToken}`)).status, 200);
    const none = await app.request('GET', `/api/kit/bookings/${r.booking.id}`);
    assert.deepEqual([none.status, none.json.error], [404, 'not_found']);
    assert.equal((await app.request('GET', '/api/kit/bookings/b_missing', { headers: { 'X-Booking-Token': r.guestToken } })).status, 404);
  });

  it('POST /api/kit/bookings/{id}/checkin and /join', async () => {
    fakeDemo();
    const r = await book();
    const headers = { 'X-Booking-Token': r.guestToken };
    assert.equal((await app.request('POST', `/api/kit/bookings/${r.booking.id}/checkin`, { headers: { 'X-Booking-Token': 'x' } })).status, 404);
    assert.equal((await app.request('POST', `/api/kit/bookings/${r.booking.id}/checkin`, { headers })).json.booking.status, 'waiting');
    const early = await app.request('POST', `/api/kit/bookings/${r.booking.id}/join`, { headers });
    assert.deepEqual([early.status, early.json.error], [409, 'not_admitted']);
    kit.admit(r.booking.id);
    const { join } = (await app.request('POST', `/api/kit/bookings/${r.booking.id}/join`, { headers, body: { role: 'host', userId: 'host', is_host: 1 } })).json;
    for (const key of ['domain', 'meetingId', 'jwt', 'passcode', 'apiKey', 'displayName', 'role', 'demo', 'expiresAt', 'scriptUrl', 'apiBase', 'conference', 'joinUrl']) assert.ok(key in join, key);
    assert.equal(join.role, 'guest');
    assert.deepEqual(Object.keys(join.conference), ['toolbar', 'config', 'featureFlags']);
    assert.ok('recording.enabled' in join.conference.featureFlags);
    assert.ok(!('chat.enabled' in join.conference.featureFlags));
    assert.ok('prejoinPageEnabled' in join.conference.config);
  });

  it('answers 503 demo_unavailable when the demo endpoint is not there', async () => {
    fakeFetch({ 'starter-kits/demo/token': respond('<html>Not Found</html>', 404) });
    const session = kit.overview().upcoming[0].session;
    const r = await app.request('POST', `/api/kit/host/sessions/${session.id}/join`, { headers: HOST });
    assert.deepEqual([r.status, r.json.error, r.json.code], [503, 'demo_unavailable', 'unavailable']);
  });

  it('pay, products and orders', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    const s = (await app.request('GET', '/api/kit/sessions')).json.sessions[0];
    const r = (await app.request('POST', '/api/kit/bookings', { body: { name: 'Lena', email: 'lena@example.com', sessionId: s.id } })).json;
    const headers = { 'X-Booking-Token': r.guestToken };
    const unpaid = await app.request('POST', `/api/kit/bookings/${r.booking.id}/join`, { headers });
    assert.deepEqual([unpaid.status, unpaid.json.error], [402, 'payment_required']);
    assert.equal((await app.request('POST', `/api/kit/bookings/${r.booking.id}/pay`, { headers: { 'X-Booking-Token': 'wrong' }, body: {} })).status, 404);
    const paid = await app.request('POST', `/api/kit/bookings/${r.booking.id}/pay`, { headers, body: {} });
    assert.deepEqual([paid.status, paid.json.booking.paymentStatus, 'checkoutUrl' in paid.json], [200, 'paid', false]);
    assert.deepEqual((await app.request('GET', '/api/kit/products')).json, { products: [] });

    process.env.KIT_USE_CASE = 'live-shopping';
    const products = (await app.request('GET', '/api/kit/products')).json.products;
    assert.equal(products.length, 4);
    assert.equal((await app.request('POST', '/api/kit/orders', { body: { productId: 'nope', name: 'Jo', email: 'jo@example.com' } })).status, 404);
    const order = await app.request('POST', '/api/kit/orders', { body: { productId: products[0].id, quantity: 2, name: 'Jo', email: 'jo@example.com' } });
    assert.deepEqual([order.status, order.json.order.status, order.json.order.amount], [201, 'paid', products[0].price * 2]);
    assert.equal((await app.request('GET', `/api/kit/orders/${order.json.order.id}`, { headers: { 'X-Order-Token': 'wrong' } })).status, 404);
    assert.equal((await app.request('GET', `/api/kit/orders/${order.json.order.id}`, { headers: { 'X-Order-Token': order.json.orderToken } })).json.order.id, order.json.order.id);
    assert.equal((await app.request('GET', '/api/kit/host/overview', { headers: HOST })).json.orders[0].id, order.json.order.id);
  });

  it('POST /api/webhooks/stripe checks Stripe-Signature on the raw body', async () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    process.env.KIT_USE_CASE = 'marketplace';
    const r = await book();
    const body = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', metadata: { booking_id: r.booking.id } } } });
    const bad = await app.request('POST', '/api/webhooks/stripe', { raw: body, headers: { 'Stripe-Signature': 't=1,v1=bad' } });
    assert.deepEqual([bad.status, bad.json.error], [400, 'bad_signature']);
    assert.equal((await app.request('POST', '/api/webhooks/stripe', { raw: `${body}\n`, headers: { 'Stripe-Signature': stripe.sign(body, 'whsec_test') } })).status, 400);
    const good = await app.request('POST', '/api/webhooks/stripe', { raw: body, headers: { 'Stripe-Signature': stripe.sign(body, 'whsec_test') } });
    assert.deepEqual([good.status, good.json], [200, { received: true }]);
    assert.equal(load().bookings.find((b) => b.id === r.booking.id)?.paymentStatus, 'paid');
  });

  it('answers unknown routes with 404 JSON', async () => {
    for (const [method, path, headers] of [['GET', '/api/kit/nope'], ['GET', '/api/kit'], ['GET', '/api/kit/bookings'], ['POST', '/api/kit/health'], ['PUT', '/api/kit/health'],
      ['GET', '/api/kit/host/nope', HOST], ['GET', '/api/other'], ['GET', '/api/webhooks/meethour']]) {
      const r = await app.request(/** @type {string} */ (method), /** @type {string} */ (path), { headers: /** @type {any} */ (headers) });
      assert.deepEqual([r.status, r.json], [404, { error: 'not_found', message: 'No such kit API route.' }], `${method} ${path}`);
    }
  });
});

describe('host routes', () => {
  const routes = [['GET', '/api/kit/host/overview'], ['POST', '/api/kit/host/sessions'], ['POST', '/api/kit/host/bookings/b_x/admit'], ['POST', '/api/kit/host/sessions/s_x/join'],
    ['POST', '/api/kit/host/sessions/s_x/observe'], ['GET', '/api/kit/host/contacts'], ['GET', '/api/kit/host/recordings'], ['POST', '/api/kit/host/webhook-test'],
    ['GET', '/api/kit/host/conference'], ['POST', '/api/kit/host/conference'], ['POST', '/api/kit/host/conference/reset'], ['GET', '/api/kit/host/unknown']];

  it('answer 401 host_auth without the host code', async () => {
    for (const [method, path] of routes) {
      const r = await app.request(method, path);
      assert.deepEqual([r.status, r.json], [401, { error: 'host_auth', message: 'Sign in with the host code.' }], `${method} ${path}`);
      assert.equal((await app.request(method, path, { headers: { 'X-Host-Code': 'wrong' } })).status, 401);
      assert.equal((await app.request(method, path, { headers: { Cookie: 'kit_host=forged' } })).status, 401);
    }
  });

  it('sign in sets an httpOnly SameSite=Lax cookie with the hash of the code, for 12 hours', async () => {
    const wrong = await app.request('POST', '/api/kit/host/login', { body: { code: 'nope' } });
    assert.deepEqual([wrong.status, wrong.json], [401, { error: 'host_auth', message: 'That host code is not right.' }]);
    const r = await app.request('POST', '/api/kit/host/login', { body: { code: 'demo' } });
    assert.deepEqual([r.status, r.json], [200, { ok: true }]);
    const set = String(r.headers.get('set-cookie'));
    const value = createHash('sha256').update('demo:meethour-kit-host').digest('hex');
    assert.ok(set.startsWith(`kit_host=${value};`), set);
    assert.equal(kit.hostCookieValue(), value);
    for (const part of ['Max-Age=43200', 'Path=/', 'HttpOnly', 'SameSite=Lax']) assert.ok(set.includes(part), part);
    assert.ok(!set.includes('Secure'));
    const signedIn = await app.request('GET', '/api/kit/host/overview', { headers: { Cookie: `theme=x; kit_host=${value}` } });
    assert.equal(signedIn.status, 200);
    assert.deepEqual(Object.keys(signedIn.json), ['waiting', 'upcoming', 'events', 'orders', 'mode']);
    process.env.KIT_PUBLIC_URL = 'https://kit.example.com';
    assert.ok(String((await app.request('POST', '/api/kit/host/login', { body: { code: 'demo' } })).headers.get('set-cookie')).includes('Secure'));
  });

  it('the mobile apps send X-Host-Code; a new host code ends old cookies', async () => {
    assert.equal((await app.request('GET', '/api/kit/host/overview', { headers: HOST })).status, 200);
    process.env.HOST_ACCESS_CODE = 'clinic-2026';
    assert.equal((await app.request('GET', '/api/kit/host/overview', { headers: HOST })).status, 401);
    assert.equal((await app.request('GET', '/api/kit/host/overview', { headers: { 'X-Host-Code': 'clinic-2026' } })).status, 200);
    const old = createHash('sha256').update('demo:meethour-kit-host').digest('hex');
    assert.equal((await app.request('GET', '/api/kit/host/overview', { headers: { Cookie: `kit_host=${old}` } })).status, 401);
  });

  it('the host code is required in live mode', async () => {
    liveMode();
    delete process.env.HOST_ACCESS_CODE;
    assert.equal((await app.request('POST', '/api/kit/host/login', { body: { code: '' } })).status, 401);
    assert.equal((await app.request('POST', '/api/kit/host/login', { body: { code: 'demo' } })).status, 401);
    const config = (await app.request('GET', '/api/kit/config')).json;
    assert.deepEqual([config.mode, config.hostCodeHint], ['live', null]);
  });

  it('sign out clears the cookie', async () => {
    const r = await app.request('POST', '/api/kit/host/logout');
    assert.deepEqual([r.status, r.json], [200, { ok: true }]);
    assert.match(String(r.headers.get('set-cookie')), /^kit_host=; Path=\/; Expires=Thu, 01 Jan 1970/);
  });

  it('overview, sessions, admit, join, observe, contacts and recordings', async () => {
    fakeDemo();
    const o = (await app.request('GET', '/api/kit/host/overview', { headers: HOST })).json;
    assert.deepEqual([o.mode, o.waiting.length, o.upcoming.length, o.events.length, o.orders.length], ['demo', 1, 2, 0, 0]);
    const start = new Date(Date.now() + 2 * 86_400_000).toISOString();
    assert.equal((await app.request('POST', '/api/kit/host/sessions', { headers: HOST, body: { title: 'Extra', startsAt: start } })).json.message, 'This kit books sessions from free times instead.');
    const admitted = await app.request('POST', `/api/kit/host/bookings/${o.waiting[0].booking.id}/admit`, { headers: HOST });
    assert.equal(admitted.json.booking.status, 'admitted');
    assert.equal((await app.request('POST', '/api/kit/host/bookings/b_nope/admit', { headers: HOST })).status, 404);
    const join = await app.request('POST', `/api/kit/host/sessions/${o.upcoming[0].session.id}/join`, { headers: HOST, body: { name: 'Dr. Ada' } });
    assert.deepEqual([join.status, join.json.join.role, join.json.join.displayName, join.json.join.demo], [200, 'host', 'Dr. Ada', true]);
    assert.deepEqual((await app.request('POST', '/api/kit/host/sessions/s_nope/join', { headers: HOST })).json.error, 'not_found');
    assert.equal((await app.request('POST', `/api/kit/host/sessions/${o.upcoming[0].session.id}/observe`, { headers: HOST })).status, 404);
    const contacts = (await app.request('GET', '/api/kit/host/contacts', { headers: HOST })).json.contacts;
    assert.deepEqual([contacts.length, contacts[0], contacts[4].email], [6, { id: 'demo-1', name: 'Jordan Reyes', email: 'jordan@example.com' }, 'mateo@example.com']);
    assert.deepEqual((await app.request('GET', '/api/kit/host/recordings', { headers: HOST })).json, { recordings: [] });
    process.env.KIT_USE_CASE = 'classroom';
    const created = await app.request('POST', '/api/kit/host/sessions', { headers: HOST, body: { title: 'Algebra', startsAt: start, durationMin: 2, capacity: 99999 } });
    assert.deepEqual([created.status, created.json.session.durationMin, created.json.session.capacity], [201, 5, 10000]);
  });

  it('conference settings: show, save (unknown values dropped) and reset', async () => {
    const r = (await app.request('GET', '/api/kit/host/conference', { headers: HOST })).json;
    assert.deepEqual(r.settings.toolbar, useCase().conference.toolbar);
    assert.deepEqual([r.settings.configSource, r.mode, r.toolbar.length], ['kit', 'demo', catalog().conference.toolbar.length]);
    assert.deepEqual(Object.keys(r.settings), ['toolbar', 'ui', 'config', 'meetingOptions', 'themeColors', 'configSource']);
    assert.ok(r.configOptions.every((/** @type {any} */ o) => o.key && o.kind && o.label));
    const saved = (await app.request('POST', '/api/kit/host/conference', { headers: HOST, body: { toolbar: ['chat', 'bogus'], themeColors: false, config: { customResolution: '1080' } } })).json;
    assert.deepEqual([saved.settings.toolbar, saved.settings.themeColors, saved.settings.config.customResolution], [['chat'], false, '1080']);
    const reset = (await app.request('POST', '/api/kit/host/conference/reset', { headers: HOST })).json;
    assert.deepEqual([reset.settings.toolbar, reset.settings.themeColors], [useCase().conference.toolbar, true]);
  });

  it('Meet Hour errors answer 502 meethour in live mode, and plan errors 402 plan_required', async () => {
    liveMode();
    fakeLive({ 'meeting/schedulemeeting': { success: false, message: 'Your plan does not allow this.', code: 403 } });
    let r = await app.request('POST', '/api/kit/bookings', { body: { name: 'Jordan', email: 'jordan@example.com', startsAt: firstFreeSlot(kit) } });
    assert.deepEqual([r.status, r.json], [502, { error: 'meethour', message: 'Your plan does not allow this.', code: 403 }]);
    process.env.KIT_USE_CASE = 'webinar';
    fakeLive({ 'webinar/schedule': respond({ success: false, message: 'Upgrade needed', code: 1181 }, 403) });
    r = await app.request('POST', '/api/kit/host/sessions', { headers: { 'X-Host-Code': 'live-code' }, body: { title: 'Launch', startsAt: new Date(Date.now() + 86_400_000).toISOString() } });
    assert.deepEqual([r.status, r.json], [402, { error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' }]);
    mh.setFetch(async () => { throw new TypeError('fetch failed'); });
    r = await app.request('GET', '/api/kit/host/contacts', { headers: { 'X-Host-Code': 'live-code' } });
    assert.deepEqual([r.status, r.json.error, r.json.code], [502, 'meethour', 'unreachable']);
  });
});

describe('Meet Hour webhooks', () => {
  const deliver = (/** @type {string} */ body, /** @type {string | null} */ signature) => app.request('POST', '/api/webhooks/meethour', { raw: body, headers: signature == null ? {} : { 'X-Signature': signature } });

  it('accepts only correctly signed bodies', async () => {
    const body = JSON.stringify({ event_type: 'join_meeting', event_id: 'e1', timestamp: 1767088800, data: { meeting_id: 'X' } });
    assert.deepEqual([(await deliver(body, 'bad')).status, (await deliver(body, 'bad')).json.error], [401, 'bad_signature']);
    assert.equal((await deliver(body, null)).status, 401);
    assert.equal((await deliver(body, mh.sign(body, 'another-secret'))).status, 401);
    assert.equal(load().events.length, 0);
    const ok = await deliver(body, mh.sign(body, 'demo-secret').toUpperCase());
    assert.deepEqual([ok.status, ok.json], [200, { ok: true }]);
    assert.deepEqual({ ...load().events[0], receivedAt: undefined }, { id: 'e1', type: 'join_meeting', meetingId: 'X', receivedAt: undefined, verified: true, data: { meeting_id: 'X' } });
  });

  it('checks the signature over the raw body', async () => {
    const body = '{"event_type":"exit_meeting","data":{"room":"R1"}}';
    assert.equal((await deliver(`${JSON.stringify(JSON.parse(body))}\n`, mh.sign(body, 'demo-secret'))).status, 401);
    assert.equal((await deliver(body, mh.sign(body, 'demo-secret'))).status, 200);
    assert.deepEqual([load().events[0].meetingId, load().events[0].type], ['R1', 'exit_meeting']);
  });

  it('marks the matching session live on join_meeting', async () => {
    update((db) => { db.sessions.push({ id: 's_live', title: 'T', kind: 'slot', startsAt: new Date().toISOString(), durationMin: 30, capacity: 1, status: 'scheduled', createdAt: '', meetingId: 'MHR42' }); });
    const body = JSON.stringify({ event_type: 'join_meeting', event_id: 'e2', data: { meeting_id: 'MHR42' } });
    await deliver(body, mh.sign(body, 'demo-secret'));
    assert.equal(load().sessions.find((s) => s.id === 's_live')?.status, 'live');
  });

  it('uses MEETHOUR_WEBHOOK_SECRET when set, refuses non-JSON, and accepts nothing in live mode without a secret', async () => {
    process.env.MEETHOUR_WEBHOOK_SECRET = 'whsec';
    const body = JSON.stringify({ event_type: 'save_meeting_recording', data: { meeting_id: 'M' } });
    assert.equal((await deliver(body, mh.sign(body, 'demo-secret'))).status, 401);
    assert.equal((await deliver(body, mh.sign(body, 'whsec'))).status, 200);
    const notJson = await deliver('not json', mh.sign('not json', 'whsec'));
    assert.deepEqual([notJson.status, notJson.json.error], [422, 'invalid']);
    assert.ok(load().events[0].id);
    delete process.env.MEETHOUR_WEBHOOK_SECRET;
    liveMode();
    assert.equal((await deliver(body, mh.sign(body, 'demo-secret'))).status, 401);
  });

  it('keeps the latest 200 events and shows the host the latest 20', async () => {
    update((db) => {
      for (let i = 1; i <= 199; i++) db.events.push({ id: `e${i}`, type: 'exit_meeting', meetingId: 'M', receivedAt: '', verified: true, data: null });
    });
    for (const i of [200, 201]) {
      const body = JSON.stringify({ event_type: 'exit_meeting', event_id: `e${i}`, data: { meeting_id: 'M' } });
      await deliver(body, mh.sign(body, 'demo-secret'));
    }
    assert.deepEqual([load().events.length, load().events[0].id], [200, 'e2']);
    const events = (await app.request('GET', '/api/kit/host/overview', { headers: HOST })).json.events;
    assert.deepEqual([events.length, events[0].id], [20, 'e201']);
  });

  it('the webhook test posts a signed sample to the server own port, not the Host header', async () => {
    const real = globalThis.fetch;
    /** @type {string[]} */
    const urls = [];
    globalThis.fetch = (input, init) => { urls.push(String(input)); return real(input, init); };
    try {
      const r = await app.request('POST', '/api/kit/host/webhook-test', { headers: { ...HOST, Host: 'evil.example.com:9999' } });
      assert.equal(r.status, 200);
      assert.deepEqual([r.json.event.type, r.json.event.meetingId, r.json.event.verified], ['test', 'TEST', true]);
      assert.ok(urls.includes(`http://127.0.0.1:${app.port}/api/webhooks/meethour`), urls.join(' '));
    } finally {
      globalThis.fetch = real;
    }
  });

  it('the webhook test fails when the receiver refuses, and checks in-process when the server cannot reach itself', async () => {
    liveMode();
    const r = await app.request('POST', '/api/kit/host/webhook-test', { headers: { 'X-Host-Code': 'live-code' } });
    assert.deepEqual([r.status, r.json.error], [502, 'webhook_failed']);
    delete process.env.MEETHOUR_CLIENT_ID; // demo again
    const { event } = await kit.webhookTest(1); // nothing listens on port 1
    assert.equal(event?.type, 'test');
  });
});
