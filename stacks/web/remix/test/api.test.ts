// The kit API through its resource routes (app/routes/api.kit.ts and the two webhook receivers), as the web pages and the
// mobile app call it: status codes, JSON field names and error codes of contract/kit-api.md 1.1, host sign-in (cookie
// and X-Host-Code), tokens by role, payments, orders, the silent observer and both webhook signature checks.
import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { call, calls, claims, demoAnswer, fakeJwt, fakeMeetHour, fakeStripe, hostCookie, live, nextWeekday, useKit } from './helpers';
import { stripeSignatureHeader } from '../app/.server/stripe';
import { GHOST_TOOLBAR } from '../app/.server/service';

useKit();

async function freeSlot(): Promise<string> {
  const r = await call('GET', `/api/kit/slots?date=${nextWeekday()}`);
  return r.json.slots.find((s: { available: boolean }) => s.available).startsAt;
}

async function bookOne(extra: Record<string, unknown> = {}) {
  const r = await call('POST', '/api/kit/bookings', { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: await freeSlot(), ...extra });
  expect(r.status).toBe(201);
  return { id: r.json.booking.id as string, sessionId: r.json.session.id as string, token: { 'X-Booking-Token': r.json.guestToken as string } };
}

describe('public endpoints', () => {
  it('health and config answer the contract fields', async () => {
    const health = await call('GET', '/api/kit/health');
    expect(health.json).toMatchObject({ ok: true, mode: 'demo', theme: 'clinic', useCase: 'telehealth', version: expect.any(String) });
    expect(health.headers.get('cache-control')).toBe('no-store');
    const config = await call('GET', '/api/kit/config');
    expect(config.json).toMatchObject({ mode: 'demo', appName: 'Clinic', brand: null, conference: { domain: 'meethour.io' }, hostCodeHint: 'demo', payments: null });
    expect(config.json.theme.photoUrl).toBe('http://localhost:3000/themes/clinic.jpg');
    expect(config.json.useCase.key).toBe('telehealth');
  });

  it('my-brand kits answer their brand', async () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Bright Dental', KIT_BRAND_PRIMARY: '#0ea5e9' });
    const config = await call('GET', '/api/kit/config');
    expect(config.json.appName).toBe('Bright Dental');
    expect(config.json.brand).toMatchObject({ name: 'Bright Dental', colors: { primary: '#0ea5e9' } });
  });

  it('books, checks in and refuses wrong tokens, unknown routes and bad input', async () => {
    const b = await bookOne();
    expect((await call('GET', `/api/kit/bookings/${b.id}`, undefined, { 'X-Booking-Token': 'wrong' })).status).toBe(404);
    expect((await call('GET', `/api/kit/bookings/${b.id}`, undefined, b.token)).json.booking).toMatchObject({ status: 'booked', paymentStatus: 'none' });
    expect((await call('POST', `/api/kit/bookings/${b.id}/checkin`, undefined, b.token)).json.booking.status).toBe('waiting');
    const early = await call('POST', `/api/kit/bookings/${b.id}/join`, undefined, b.token);
    expect([early.status, early.json.error]).toEqual([409, 'not_admitted']);
    expect((await call('POST', '/api/kit/bookings', { name: '', email: 'x@example.com', startsAt: await freeSlot() })).json.error).toBe('invalid');
    expect((await call('GET', '/api/kit/slots?date=tomorrow')).json.error).toBe('invalid_date');
    const unknown = await call('GET', '/api/kit/nope');
    expect([unknown.status, unknown.json.error]).toEqual([404, 'not_found']);
  });

  it('a body that is not JSON is read as empty', async () => {
    const r = await call('POST', '/api/kit/bookings', 'not json');
    expect([r.status, r.json.error]).toEqual([422, 'invalid']);
  });
});

describe('host sign-in and tokens by role', () => {
  it('signs in with a cookie (web) or X-Host-Code (mobile); nothing without the code', async () => {
    const b = await bookOne();
    expect((await call('GET', '/api/kit/host/overview')).status).toBe(401);
    expect((await call('POST', `/api/kit/host/sessions/${b.sessionId}/join`, {})).json.error).toBe('host_auth');
    expect((await call('POST', '/api/kit/host/login', { code: 'wrong' })).status).toBe(401);
    const login = await call('POST', '/api/kit/host/login', { code: 'demo' });
    const cookie = login.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^kit_host=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax/);
    expect(cookie).not.toContain('demo');
    expect((await call('GET', '/api/kit/host/overview', undefined, { Cookie: cookie.split(';')[0] })).status).toBe(200);
    expect((await call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).json).toMatchObject({ mode: 'demo', upcoming: expect.any(Array) });
    expect((await call('POST', '/api/kit/host/logout')).headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('guest participant, host moderator, same meeting; the role never comes from the request', async () => {
    const b = await bookOne();
    await call('POST', `/api/kit/bookings/${b.id}/checkin`, undefined, b.token);
    expect((await call('POST', `/api/kit/host/bookings/${b.id}/admit`, {}, { Cookie: hostCookie() })).json.booking.status).toBe('admitted');
    const guest = await call('POST', `/api/kit/bookings/${b.id}/join`, { role: 'host', is_host: 1 }, b.token);
    expect(guest.json.join).toMatchObject({ role: 'guest', demo: true, domain: 'meethour.io', apiBase: 'https://api.meethour.io' });
    expect(claims(guest.json.join.jwt).context.user.moderator).toBe(false);
    expect(guest.json.join.scriptUrl).toBe('https://api.meethour.io/libs/v2.4.6/external_api.min.js');
    expect(guest.json.join.joinUrl).toBe(`https://meethour.io/${guest.json.join.meetingId}?pcode=pass1234&mt=${guest.json.join.jwt}`);
    expect(guest.json.join.conference).toMatchObject({ toolbar: expect.arrayContaining(['hangup']), featureFlags: expect.any(Object) });
    const hostJoin = await call('POST', `/api/kit/host/sessions/${b.sessionId}/join`, { name: 'Dr Lee' }, { Cookie: hostCookie() });
    expect(hostJoin.json.join.role).toBe('host');
    expect(claims(hostJoin.json.join.jwt).context.user.moderator).toBe(true);
    expect(hostJoin.json.join.meetingId).toBe(guest.json.join.meetingId);
    const demoCalls = calls.filter((c) => c.url.includes('demo/token')).map((c) => c.body.role);
    expect(demoCalls).toEqual(['guest', 'host']);
  });

  it('demo meetings use the domain the demo service answers', async () => {
    fakeMeetHour({ 'starter-kits/demo/token': (body: any) => ({ ...demoAnswer(body), domain: 'meet.example.org' }) });
    const b = await bookOne();
    await call('POST', `/api/kit/host/bookings/${b.id}/admit`, {}, { Cookie: hostCookie() });
    const guest = await call('POST', `/api/kit/bookings/${b.id}/join`, undefined, b.token);
    expect(guest.json.join.domain).toBe('meet.example.org');
    expect(guest.json.join.joinUrl.startsWith('https://meet.example.org/')).toBe(true);
  });

  it('demo service down: 503 demo_unavailable', async () => {
    fakeMeetHour({ 'starter-kits/demo/token': { success: false, httpStatus: 503 } });
    const b = await bookOne();
    const r = await call('POST', `/api/kit/host/sessions/${b.sessionId}/join`, {}, { Cookie: hostCookie() });
    expect([r.status, r.json.error]).toEqual([503, 'demo_unavailable']);
  });

  it('live: a missing plan feature (403, code 1181) is 402 plan_required', async () => {
    live();
    process.env.KIT_USE_CASE = 'webinar';
    fakeMeetHour({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'webinar/schedule': { success: false, code: 1181, message: 'Upgrade', httpStatus: 403 } });
    const r = await call('POST', '/api/kit/host/sessions', { title: 'Launch', startsAt: new Date(Date.now() + 86_400_000).toISOString(), durationMin: 60, capacity: 100 }, { 'X-Host-Code': 'host-code' });
    expect(r.status).toBe(402);
    expect(r.json).toEqual({ error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' });
  });

  it('live: the host code is required (no demo default)', async () => {
    live();
    delete process.env.HOST_ACCESS_CODE;
    expect((await call('POST', '/api/kit/host/login', { code: 'demo' })).status).toBe(401);
    expect((await call('GET', '/api/kit/config')).json.hostCodeHint).toBeNull();
  });
});

describe('payments and orders over HTTP', () => {
  it('paid sessions: 402 payment_required until paid (test payments)', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    const config = await call('GET', '/api/kit/config');
    expect(config.json.payments).toMatchObject({ provider: 'test', mode: 'booking', price: 2500, currency: 'USD' });
    const sessions = await call('GET', '/api/kit/sessions');
    const r = await call('POST', '/api/kit/bookings', { name: 'Ada', email: 'ada@example.com', sessionId: sessions.json.sessions[0].id });
    expect(r.json.booking).toMatchObject({ paymentStatus: 'unpaid', amount: 2500, currency: 'USD' });
    const token = { 'X-Booking-Token': r.json.guestToken };
    const unpaid = await call('POST', `/api/kit/bookings/${r.json.booking.id}/join`, undefined, token);
    expect([unpaid.status, unpaid.json.error]).toEqual([402, 'payment_required']);
    const paid = await call('POST', `/api/kit/bookings/${r.json.booking.id}/pay`, {}, token);
    expect(paid.json.booking.paymentStatus).toBe('paid');
    expect(paid.json.checkoutUrl).toBeUndefined();
    expect((await call('POST', `/api/kit/bookings/${r.json.booking.id}/join`, undefined, token)).json.join.role).toBe('guest');
  });

  it('live shopping: products and orders; the order token protects the order; the host sees it', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    const { json } = await call('GET', '/api/kit/products');
    expect(json.products[0]).toEqual({ id: 'p_1', name: 'Linen apron', description: expect.any(String), price: 3200, currency: 'USD', imageUrl: '' });
    expect((await call('POST', '/api/kit/orders', { productId: 'nope', name: 'Ada', email: 'ada@example.com' })).status).toBe(404);
    const order = await call('POST', '/api/kit/orders', { productId: 'p_1', quantity: 2, name: 'Ada', email: 'ada@example.com' });
    expect(order.status).toBe(201);
    expect(order.json.order).toMatchObject({ status: 'paid', amount: 6400, quantity: 2, buyerName: 'Ada' });
    expect(order.json.order).not.toHaveProperty('tokenHash');
    expect((await call('GET', `/api/kit/orders/${order.json.order.id}`, undefined, { 'X-Order-Token': 'wrong' })).status).toBe(404);
    expect((await call('GET', `/api/kit/orders/${order.json.order.id}`, undefined, { 'X-Order-Token': order.json.orderToken })).json.order.id).toBe(order.json.order.id);
    expect((await call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).json.orders[0].id).toBe(order.json.order.id);
  });

  it('Stripe: checkoutUrl, and only a correctly signed checkout.session.completed marks it paid', async () => {
    Object.assign(process.env, { KIT_USE_CASE: 'fundraising', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test' });
    fakeStripe(false);
    const order = await call('POST', '/api/kit/orders', { productId: 'd_25', name: 'Ada', email: 'ada@example.com', returnUrl: 'http://localhost:3000/?checkout=order' });
    expect(order.json).toMatchObject({ checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1', order: { status: 'unpaid' } });
    const form = calls.find((c) => c.url.endsWith('/v1/checkout/sessions'))!.form!;
    expect(form.get('success_url')).toBe('http://localhost:3000/?checkout=order');
    expect(form.get('metadata[order_id]')).toBe(order.json.order.id);
    const raw = JSON.stringify({ type: 'checkout.session.completed', data: { object: { payment_status: 'paid', metadata: { order_id: order.json.order.id } } } });
    expect((await call('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': 't=1,v1=bad' })).status).toBe(400);
    expect((await call('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': stripeSignatureHeader(raw, 'other') })).status).toBe(400);
    const ok = await call('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': stripeSignatureHeader(raw, 'whsec_test') });
    expect([ok.status, ok.json]).toEqual([200, { received: true }]);
    expect((await call('GET', `/api/kit/orders/${order.json.order.id}`, undefined, { 'X-Order-Token': order.json.orderToken })).json.order.status).toBe('paid');
  });
});

describe('silent observer', () => {
  it('quality review: Observe silently joins with the ghost toolbar; demo: visible guest', async () => {
    process.env.KIT_USE_CASE = 'quality-review';
    const b = await bookOne();
    expect((await call('POST', `/api/kit/host/sessions/${b.sessionId}/observe`, {})).status).toBe(401);
    const r = await call('POST', `/api/kit/host/sessions/${b.sessionId}/observe`, {}, { Cookie: hostCookie() });
    expect(r.json.join).toMatchObject({ role: 'observer', observerVisible: true });
    expect(r.json.join.conference.toolbar).toEqual(GHOST_TOOLBAR);
    expect(claims(r.json.join.jwt).context.user.moderator).toBe(false);
  });

  it('live: a hidden moderator for the owner e-mail, on a meeting scheduled with ghost_owner', async () => {
    live();
    process.env.KIT_USE_CASE = 'quality-review';
    fakeMeetHour({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHQ1', passcode: 'pw' } },
      getjwt: (body: any) => ({ success: true, jwt: fakeJwt(body.role === 'moderator') }),
    });
    const b = await bookOne();
    const r = await call('POST', `/api/kit/host/sessions/${b.sessionId}/observe`, { name: 'QA lead' }, { 'X-Host-Code': 'host-code' });
    expect(r.json.join).toMatchObject({ role: 'observer', observerVisible: false });
    expect(claims(r.json.join.jwt).context.user.moderator).toBe(true);
    expect(calls.find((c) => c.url.includes('schedulemeeting'))!.body.ghost_owner).toBe(1);
    expect(calls.find((c) => c.url.includes('getjwt'))!.body).toMatchObject({ app_user_id: 'observer', app_user_email: 'owner@example.com', role: 'moderator' });
  });

  it('other use cases answer 404', async () => {
    const b = await bookOne();
    expect((await call('POST', `/api/kit/host/sessions/${b.sessionId}/observe`, {}, { Cookie: hostCookie() })).status).toBe(404);
  });
});

describe('Meet Hour webhooks', () => {
  it('stores only correctly signed events; join_meeting marks the session live; the host test signs its own', async () => {
    const body = JSON.stringify({ event_type: 'join_meeting', event_id: 'e1', data: { meeting_id: 'MX' } });
    expect((await call('POST', '/api/webhooks/meethour', body, { 'X-Signature': 'bad' })).status).toBe(401);
    expect((await call('POST', '/api/webhooks/meethour', body)).status).toBe(401);
    const sig = createHmac('sha256', 'demo-secret').update(body).digest('hex');
    expect((await call('POST', '/api/webhooks/meethour', body, { 'X-Signature': sig })).json).toEqual({ ok: true });
    const test = await call('POST', '/api/kit/host/webhook-test', undefined, { Cookie: hostCookie() });
    expect(test.json.event).toMatchObject({ type: 'test', verified: true });
    const events = (await call('GET', '/api/kit/host/overview', undefined, { Cookie: hostCookie() })).json.events;
    expect(events.map((e: { type: string }) => e.type)).toEqual(['test', 'join_meeting']);
  });

  it('meeting settings: save drops unknown buttons, reset goes back to the use case', async () => {
    const conf = await call('GET', '/api/kit/host/conference', undefined, { Cookie: hostCookie() });
    expect(conf.json.toolbar.length).toBeGreaterThan(40);
    const saved = await call('POST', '/api/kit/host/conference', { toolbar: ['microphone', 'nope', 'hangup'], themeColors: false }, { Cookie: hostCookie() });
    expect(saved.json.settings).toMatchObject({ toolbar: ['microphone', 'hangup'], themeColors: false });
    const reset = await call('POST', '/api/kit/host/conference/reset', undefined, { Cookie: hostCookie() });
    expect(reset.json.settings.toolbar).toEqual(conf.json.settings.toolbar);
  });
});
