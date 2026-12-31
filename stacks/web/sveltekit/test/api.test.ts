// The kit API over its SvelteKit routes (src/routes/api/kit/[...path]/+server.ts and the two webhook receivers): the
// contract's paths, JSON and error codes, host sign-in, and both webhook signature checks.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { catalog } from '$lib/server/kit';
import * as mh from '$lib/server/meethour';
import { stripeSignatureHeader } from '$lib/server/stripe';
import { hostCookieValue } from '$lib/server/service';
import { load } from '$lib/server/store';
import { cleanup, demoAnswer, fakeMeetHour, jar, liveMode, nextWeekday, request, setup } from './helpers';

beforeEach(() => setup());
afterEach(cleanup);

const signedIn = async () => {
  const cookies = jar();
  expect((await request('POST', '/api/kit/host/login', { body: { code: 'demo' }, cookies })).status).toBe(200);
  return cookies;
};

describe('public endpoints', () => {
  it('GET /api/kit/health and /api/kit/config', async () => {
    const health = await request('GET', '/api/kit/health');
    expect(health.status).toBe(200);
    expect(health.json).toEqual({ ok: true, mode: 'demo', theme: 'clinic', useCase: 'telehealth', version: catalog().version });
    expect(health.headers.get('cache-control')).toBe('no-store');
    const config = (await request('GET', '/api/kit/config')).json;
    expect(config).toMatchObject({ mode: 'demo', appName: 'Clinic', brand: null, conference: { domain: 'meethour.io' }, hostCodeHint: 'demo', payments: null });
    expect(config.theme).toMatchObject({ key: 'clinic', photoUrl: 'http://localhost:5173/themes/clinic.jpg' });
    expect(config.useCase.key).toBe('telehealth');
  });

  it('config: my-brand kits carry the brand, KIT_PUBLIC_URL makes the photo address, live mode hides the host code', async () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Acme Health', KIT_BRAND_PRIMARY: '#1f6feb', KIT_PUBLIC_URL: 'https://kit.example.com/' });
    const config = (await request('GET', '/api/kit/config')).json;
    expect(config.brand).toMatchObject({ name: 'Acme Health', logo: null, colors: { primary: '#1f6feb' } });
    expect(config.theme.photoUrl).toBe('https://kit.example.com/themes/corporate.jpg');
    liveMode();
    expect((await request('GET', '/api/kit/config')).json.hostCodeHint).toBeNull();
  });

  it('slots, sessions, bookings and the booking token', async () => {
    const slots = (await request('GET', `/api/kit/slots?date=${nextWeekday()}`)).json;
    expect(slots).toMatchObject({ date: nextWeekday(), timezone: 'UTC' });
    expect((await request('GET', '/api/kit/slots?date=soon')).json.error).toBe('invalid_date');
    const created = await request('POST', '/api/kit/bookings', { body: { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slots.slots[0].startsAt } });
    expect(created.status).toBe(201);
    const { booking, session, guestToken } = created.json;
    expect(booking).toMatchObject({ name: 'Jordan Reyes', status: 'booked', paymentStatus: 'none' });
    expect(booking).not.toHaveProperty('tokenHash');
    expect(session).toMatchObject({ kind: 'slot', capacity: 1, seatsLeft: 0, status: 'scheduled', hasMeeting: false });
    expect(session).not.toHaveProperty('meetingId');
    expect((await request('GET', `/api/kit/bookings/${booking.id}`)).status).toBe(404);
    expect((await request('GET', `/api/kit/bookings/${booking.id}`, { headers: { 'X-Booking-Token': 'nope' } })).json.error).toBe('not_found');
    const headers = { 'X-Booking-Token': guestToken };
    expect((await request('GET', `/api/kit/bookings/${booking.id}`, { headers })).json.booking.id).toBe(booking.id);
    expect((await request('POST', `/api/kit/bookings/${booking.id}/checkin`, { headers })).json.booking.status).toBe('waiting');
    const early = await request('POST', `/api/kit/bookings/${booking.id}/join`, { headers });
    expect([early.status, early.json.error]).toEqual([409, 'not_admitted']);
    const again = await request('POST', '/api/kit/bookings', { body: { name: 'Sam', email: 'sam@example.com', startsAt: slots.slots[0].startsAt } });
    expect([again.status, again.json.error]).toEqual([409, 'taken']);
    expect((await request('POST', '/api/kit/bookings', { body: { name: '', email: 'x' } })).status).toBe(422);
    expect((await request('GET', '/api/kit/sessions')).json).toEqual({ sessions: [] }); // one_to_one: no timetable
    expect((await request('GET', '/api/kit/products')).json).toEqual({ products: [] });
  });

  it('too_early carries startsAt (live mode, no admit)', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'booking';
    fakeMeetHour({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, schedulemeeting: { success: true, data: { meeting_id: 'M1', passcode: 'pw' } } });
    const slot = (await request('GET', `/api/kit/slots?date=${nextWeekday()}`)).json.slots[0];
    const { booking, guestToken } = (await request('POST', '/api/kit/bookings', { body: { name: 'Ada', email: 'ada@example.com', startsAt: slot.startsAt } })).json;
    const r = await request('POST', `/api/kit/bookings/${booking.id}/join`, { headers: { 'X-Booking-Token': guestToken } });
    expect(r.status).toBe(409);
    expect(r.json).toMatchObject({ error: 'too_early', startsAt: slot.startsAt });
  });

  it('payments and orders over HTTP (test payments)', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    expect((await request('GET', '/api/kit/config')).json.payments).toEqual({ provider: 'test', mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
    const s = (await request('GET', '/api/kit/sessions')).json.sessions[0];
    const { booking, guestToken } = (await request('POST', '/api/kit/bookings', { body: { name: 'Ada', email: 'ada@example.com', sessionId: s.id } })).json;
    const headers = { 'X-Booking-Token': guestToken };
    const unpaid = await request('POST', `/api/kit/bookings/${booking.id}/join`, { headers });
    expect([unpaid.status, unpaid.json.error]).toEqual([402, 'payment_required']);
    const paid = await request('POST', `/api/kit/bookings/${booking.id}/pay`, { headers, body: {} });
    expect(paid.json.booking.paymentStatus).toBe('paid');
    process.env.KIT_USE_CASE = 'live-shopping';
    const p = (await request('GET', '/api/kit/products')).json.products[0];
    const order = await request('POST', '/api/kit/orders', { body: { productId: p.id, quantity: 2, name: 'Ada', email: 'ada@example.com' } });
    expect(order.status).toBe(201);
    expect(order.json.order).toMatchObject({ status: 'paid', amount: p.price * 2, productName: p.name, buyerName: 'Ada', paidAt: expect.any(String) });
    expect((await request('GET', `/api/kit/orders/${order.json.order.id}`, { headers: { 'X-Order-Token': 'x' } })).status).toBe(404);
    expect((await request('GET', `/api/kit/orders/${order.json.order.id}`, { headers: { 'X-Order-Token': order.json.orderToken } })).json.order.id).toBe(order.json.order.id);
    expect((await request('POST', '/api/kit/orders', { body: { productId: 'nope', name: 'Ada', email: 'ada@example.com' } })).status).toBe(404);
  });

  it('unknown routes answer JSON 404', async () => {
    const r = await request('GET', '/api/kit/nope');
    expect([r.status, r.json.error]).toEqual([404, 'not_found']);
    expect((await request('DELETE', '/api/kit/health')).status).toBe(404);
  });
});

describe('host endpoints', () => {
  it('need the host code: 401 host_auth without it, a cookie after sign-in, or X-Host-Code (mobile)', async () => {
    const no = await request('GET', '/api/kit/host/overview');
    expect([no.status, no.json.error]).toEqual([401, 'host_auth']);
    expect((await request('POST', '/api/kit/host/login', { body: { code: 'wrong' } })).status).toBe(401);
    const cookies = jar();
    expect((await request('POST', '/api/kit/host/login', { body: { code: 'demo' }, cookies })).json).toEqual({ ok: true });
    expect(cookies.set[0]).toMatchObject({ name: 'kit_host', value: hostCookieValue(), opts: { path: '/', httpOnly: true, sameSite: 'lax', secure: false } });
    expect(cookies.values.get('kit_host')).not.toContain('demo');
    const overview = await request('GET', '/api/kit/host/overview', { cookies });
    expect(overview.status).toBe(200);
    expect(Object.keys(overview.json).sort()).toEqual(['events', 'mode', 'orders', 'upcoming', 'waiting']);
    expect((await request('GET', '/api/kit/host/overview', { headers: { 'X-Host-Code': 'demo' } })).status).toBe(200);
    expect((await request('GET', '/api/kit/host/overview', { headers: { 'X-Host-Code': 'nope' } })).status).toBe(401);
    expect((await request('POST', '/api/kit/host/logout', { cookies })).json).toEqual({ ok: true });
    expect((await request('GET', '/api/kit/host/overview', { cookies })).status).toBe(401);
  });

  it('live mode needs HOST_ACCESS_CODE: without one nobody signs in', async () => {
    liveMode();
    delete process.env.HOST_ACCESS_CODE;
    expect((await request('POST', '/api/kit/host/login', { body: { code: '' } })).status).toBe(401);
    expect((await request('GET', '/api/kit/host/overview', { headers: { 'X-Host-Code': '' } })).status).toBe(401);
  });

  it('sessions, admit, contacts, recordings and Meeting settings', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const cookies = await signedIn();
    const created = await request('POST', '/api/kit/host/sessions', { cookies, body: { title: 'Algebra', startsAt: new Date(Date.now() + 7_200_000).toISOString(), durationMin: 45, capacity: 12 } });
    expect(created.status).toBe(201);
    expect(created.json.session).toMatchObject({ title: 'Algebra', kind: 'group', durationMin: 45, capacity: 12, seatsLeft: 12 });
    expect((await request('POST', '/api/kit/host/sessions', { cookies, body: { title: '' } })).status).toBe(422);
    const b = (await request('POST', '/api/kit/bookings', { body: { name: 'Ada', email: 'ada@example.com', sessionId: created.json.session.id } })).json;
    expect((await request('POST', `/api/kit/host/bookings/${b.booking.id}/admit`, { cookies })).json.booking.status).toBe('admitted');
    expect((await request('POST', '/api/kit/host/bookings/b_nope/admit', { cookies })).status).toBe(404);
    expect((await request('GET', '/api/kit/host/contacts', { cookies })).json.contacts).toHaveLength(6);
    expect((await request('GET', '/api/kit/host/recordings', { cookies })).json).toEqual({ recordings: [] });
    const conf = (await request('GET', '/api/kit/host/conference', { cookies })).json;
    expect(conf.settings.toolbar).toContain('whiteboard');
    expect(conf.toolbar.length).toBeGreaterThan(40);
    expect(conf.configOptions.length).toBeGreaterThan(0);
    const saved = await request('POST', '/api/kit/host/conference', { cookies, body: { toolbar: ['microphone', 'camera', 'nope', 'hangup'], themeColors: false } });
    expect(saved.json.settings).toMatchObject({ toolbar: ['microphone', 'camera', 'hangup'], themeColors: false });
    expect((await request('POST', '/api/kit/host/conference/reset', { cookies })).json.settings.toolbar).toEqual(conf.settings.toolbar);
    expect((await request('POST', `/api/kit/host/sessions/${created.json.session.id}/observe`, { cookies })).status).toBe(404); // no observer
  });

  it('webhook-test signs a sample event and posts it to the kit\'s own receiver', async () => {
    const cookies = await signedIn();
    const r = await request('POST', '/api/kit/host/webhook-test', { cookies });
    expect(r.status).toBe(200);
    expect(r.json.event).toMatchObject({ type: 'test', meetingId: 'TEST', verified: true });
    expect((await request('GET', '/api/kit/host/overview', { cookies })).json.events[0].type).toBe('test');
  });

  it('Meet Hour errors: demo_unavailable (503) in demo mode, plan_required (402) for a missing plan in live mode', async () => {
    fakeMeetHour({ 'demo/token': { success: false, reason: 'disabled', message: 'Demo meetings are switched off.', httpStatus: 503 } });
    const cookies = await signedIn();
    const sid = (await request('GET', '/api/kit/host/overview', { cookies })).json.upcoming[0].session.id;
    const demo = await request('POST', `/api/kit/host/sessions/${sid}/join`, { cookies, body: {} });
    expect([demo.status, demo.json.error, demo.json.message]).toEqual([503, 'demo_unavailable', 'Demo meetings are switched off.']);
    liveMode();
    process.env.KIT_USE_CASE = 'town-hall';
    fakeMeetHour({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'webinar/schedule': { success: false, code: 1181, message: 'Upgrade your plan', httpStatus: 403 } });
    const plan = await request('POST', '/api/kit/host/sessions', { headers: { 'X-Host-Code': 'live-code' }, body: { title: 'All hands', startsAt: new Date(Date.now() + 3_600_000).toISOString() } });
    expect(plan.status).toBe(402);
    expect(plan.json).toEqual({ error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' });
  });
});

describe('webhook receivers', () => {
  it('POST /api/webhooks/meethour: X-Signature checked on the raw body, 401 and nothing stored when wrong', async () => {
    const raw = JSON.stringify({ event_type: 'exit_meeting', event_id: 'ev1', timestamp: 1, data: { meeting_id: 'M' } });
    expect((await request('POST', '/api/webhooks/meethour', { raw })).status).toBe(401);
    expect((await request('POST', '/api/webhooks/meethour', { raw, headers: { 'X-Signature': 'bad' } })).status).toBe(401);
    expect(load().events).toHaveLength(0);
    const ok = await request('POST', '/api/webhooks/meethour', { raw, headers: { 'X-Signature': mh.sign(raw, 'demo-secret').toUpperCase() } });
    expect([ok.status, ok.json]).toEqual([200, { ok: true }]);
    expect(load().events[0]).toMatchObject({ id: 'ev1', type: 'exit_meeting', meetingId: 'M' });
  });

  it('POST /api/webhooks/stripe: Stripe-Signature checked, 400 and nothing changed when wrong', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    const p = (await request('GET', '/api/kit/products')).json.products[0];
    const { order } = (await request('POST', '/api/kit/orders', { body: { productId: p.id, name: 'Ada', email: 'ada@example.com' } })).json;
    expect(order.status).toBe('unpaid');
    const raw = JSON.stringify({ type: 'checkout.session.completed', data: { object: { payment_status: 'paid', metadata: { order_id: order.id } } } });
    expect((await request('POST', '/api/webhooks/stripe', { raw, headers: { 'Stripe-Signature': 't=1,v1=bad' } })).status).toBe(400);
    expect(load().orders![0].status).toBe('unpaid');
    const ok = await request('POST', '/api/webhooks/stripe', { raw, headers: { 'Stripe-Signature': stripeSignatureHeader(raw, 'whsec_test') } });
    expect([ok.status, ok.json]).toEqual([200, { received: true }]);
    expect(load().orders![0].status).toBe('paid');
  });

  it('a demo join through the routes uses the portal answer', async () => {
    fakeMeetHour({ 'demo/token': demoAnswer });
    const cookies = await signedIn();
    const sid = (await request('GET', '/api/kit/host/overview', { cookies })).json.upcoming[0].session.id;
    const r = await request('POST', `/api/kit/host/sessions/${sid}/join`, { cookies, body: { name: 'Dr Rivera' } });
    expect(r.json.join).toMatchObject({ role: 'host', displayName: 'Dr Rivera', demo: true, meetingId: 'MH26123099' });
  });
});
