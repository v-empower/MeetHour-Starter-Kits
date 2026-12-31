import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { demoAnswer, fakeFetch, nextWeekday, startApi } from './helpers';
import * as mh from '../src/server/meethour';
import { load } from '../src/server/store';

let api: Awaited<ReturnType<typeof startApi>>;
beforeEach(async () => { api = await startApi(); });
afterEach(async () => { await api.close(); });

const HOST_ROUTES: [string, string][] = [
  ['GET', '/api/kit/host/overview'], ['POST', '/api/kit/host/sessions'], ['POST', '/api/kit/host/bookings/b_x/admit'],
  ['POST', '/api/kit/host/sessions/s_x/join'], ['POST', '/api/kit/host/sessions/s_x/observe'], ['GET', '/api/kit/host/contacts'],
  ['GET', '/api/kit/host/recordings'], ['POST', '/api/kit/host/webhook-test'], ['GET', '/api/kit/host/conference'],
  ['POST', '/api/kit/host/conference'], ['POST', '/api/kit/host/conference/reset'], ['GET', '/api/kit/host/unknown'],
];

describe('kit API routes (contract/kit-api.md)', () => {
  it('GET /health and GET /config (absolute photo URL, host code hint, payments), never cached', async () => {
    const health = await api.call('GET', '/api/kit/health');
    expect(health.json).toEqual({ ok: true, mode: 'demo', theme: 'clinic', useCase: 'telehealth', version: '1.1.0' });
    expect(health.headers.get('cache-control')).toBe('no-store');
    const config = await api.call('GET', '/api/kit/config', undefined, { Host: 'phone.local:4200' });
    expect(config.json).toMatchObject({ mode: 'demo', appName: 'Clinic', hostCodeHint: 'demo', conference: { domain: 'meethour.io' }, timezone: 'UTC', brand: null, payments: null });
    expect(config.json.theme.photoUrl).toBe('http://phone.local:4200/themes/clinic.jpg');
    expect(config.json.useCase.key).toBe('telehealth');
    process.env['KIT_PUBLIC_URL'] = 'https://kit.example.com/';
    expect((await api.call('GET', '/api/kit/config')).json.theme.photoUrl).toBe('https://kit.example.com/themes/clinic.jpg');
  });

  it('books, reads with the booking token (header or ?token=), checks in and joins', async () => {
    fakeFetch({ 'starter-kits/demo/token': demoAnswer });
    const slots = await api.call('GET', `/api/kit/slots?date=${nextWeekday()}`);
    expect(slots.json.timezone).toBe('UTC');
    const slot = slots.json.slots.find((s: any) => s.available);
    const created = await api.call('POST', '/api/kit/bookings', { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    expect(created.status).toBe(201);
    expect(Object.keys(created.json).sort()).toEqual(['booking', 'guestToken', 'session']);
    expect(created.json.booking).not.toHaveProperty('tokenHash');
    const { booking, guestToken } = created.json;
    expect((await api.call('POST', '/api/kit/bookings', { name: 'Sam', email: 'sam@example.com', startsAt: slot.startsAt })).status).toBe(409);
    expect((await api.call('GET', `/api/kit/bookings/${booking.id}`)).status).toBe(404);
    expect((await api.call('GET', `/api/kit/bookings/${booking.id}?token=${guestToken}`)).json.booking.id).toBe(booking.id);
    const auth = { 'X-Booking-Token': guestToken };
    expect((await api.call('POST', `/api/kit/bookings/${booking.id}/checkin`, undefined, auth)).json.booking.status).toBe('waiting');
    const early = await api.call('POST', `/api/kit/bookings/${booking.id}/join`, undefined, auth);
    expect(early.status).toBe(409);
    expect(early.json).toEqual({ error: 'not_admitted', message: 'Please wait to be let in.' });
    expect((await api.call('POST', `/api/kit/host/bookings/${booking.id}/admit`, undefined, { 'X-Host-Code': 'demo' })).json.booking.status).toBe('admitted');
    const join = await api.call('POST', `/api/kit/bookings/${booking.id}/join`, undefined, auth);
    expect(join.status).toBe(200);
    expect(join.json.join).toMatchObject({ role: 'guest', demo: true, conference: { featureFlags: { 'toolbox.enabled': true } } });
  });

  it('answers sessions, products, invalid JSON and unknown routes as the contract says', async () => {
    process.env['KIT_USE_CASE'] = 'classroom';
    expect((await api.call('GET', '/api/kit/sessions')).json.sessions.length).toBeGreaterThanOrEqual(3);
    expect((await api.call('GET', '/api/kit/products')).json).toEqual({ products: [] });
    const bad = await api.call('POST', '/api/kit/bookings', '{not json');
    expect(bad.status).toBe(422);
    expect(bad.json.error).toBe('invalid');
    expect((await api.call('GET', '/api/kit/nope')).json).toEqual({ error: 'not_found', message: 'No such kit API route.' });
    expect((await api.call('PUT', '/api/kit/health')).status).toBe(405);
    expect((await api.call('GET', '/api/kit/slots?date=bad')).json.error).toBe('invalid_date');
  });

  it('pays and orders over HTTP (test payments)', async () => {
    process.env['KIT_USE_CASE'] = 'marketplace';
    const config = await api.call('GET', '/api/kit/config');
    expect(config.json.payments).toEqual({ provider: 'test', mode: 'booking', price: 4900, currency: 'USD', label: 'Session' });
    const slot = (await api.call('GET', `/api/kit/slots?date=${nextWeekday()}`)).json.slots.find((s: any) => s.available);
    const { json } = await api.call('POST', '/api/kit/bookings', { name: 'Jo', email: 'jo@example.com', startsAt: slot.startsAt });
    const auth = { 'X-Booking-Token': json.guestToken };
    const unpaid = await api.call('POST', `/api/kit/bookings/${json.booking.id}/join`, undefined, auth);
    expect(unpaid.status).toBe(402);
    expect(unpaid.json.error).toBe('payment_required');
    expect((await api.call('POST', `/api/kit/bookings/${json.booking.id}/pay`, {}, { 'X-Booking-Token': 'nope' })).status).toBe(404);
    const paid = await api.call('POST', `/api/kit/bookings/${json.booking.id}/pay`, {}, auth);
    expect(paid.json).toEqual({ booking: expect.objectContaining({ paymentStatus: 'paid', amount: 4900, currency: 'USD' }) });

    process.env['KIT_USE_CASE'] = 'live-shopping';
    const order = await api.call('POST', '/api/kit/orders', { productId: 'p_1', quantity: 2, name: 'Jo', email: 'jo@example.com' });
    expect(order.status).toBe(201);
    expect(order.json.order).toMatchObject({ status: 'paid', amount: 6400 });
    expect((await api.call('GET', `/api/kit/orders/${order.json.order.id}`, undefined, { 'X-Order-Token': 'nope' })).status).toBe(404);
    expect((await api.call('GET', `/api/kit/orders/${order.json.order.id}`, undefined, { 'X-Order-Token': order.json.orderToken })).json.order.id).toBe(order.json.order.id);
    expect((await api.call('GET', `/api/kit/orders/${order.json.order.id}?order_token=${order.json.orderToken}`)).status).toBe(200);
    expect((await api.call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).json.orders[0].id).toBe(order.json.order.id);
  });
});

describe('host auth: the kit_host cookie (web) or X-Host-Code (mobile)', () => {
  it('answers 401 host_auth on every host route without the host code', async () => {
    for (const [method, path] of HOST_ROUTES) {
      const r = await api.call(method, path);
      expect(r.status, path).toBe(401);
      expect(r.json).toEqual({ error: 'host_auth', message: 'Sign in with the host code.' });
      expect((await api.call(method, path, undefined, { 'X-Host-Code': 'wrong' })).status).toBe(401);
      expect((await api.call(method, path, undefined, { Cookie: 'kit_host=forged' })).status).toBe(401);
    }
  });

  it('signs in with an httpOnly SameSite=Lax cookie holding the hash of the code, for 12 hours', async () => {
    const wrong = await api.call('POST', '/api/kit/host/login', { code: 'nope' });
    expect(wrong.status).toBe(401);
    expect(wrong.json).toEqual({ error: 'host_auth', message: 'That host code is not right.' });
    const ok = await api.call('POST', '/api/kit/host/login', { code: 'demo' });
    expect(ok.json).toEqual({ ok: true });
    const cookie = ok.headers.get('set-cookie')!;
    const value = createHash('sha256').update('demo:meethour-kit-host').digest('hex');
    expect(cookie).toContain(`kit_host=${value}`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=43200');
    expect(cookie).not.toContain('Secure');
    expect((await api.call('GET', '/api/kit/host/overview', undefined, { Cookie: `other=1; kit_host=${value}` })).json).toMatchObject({ waiting: expect.any(Array), upcoming: expect.any(Array), events: [], orders: [], mode: 'demo' });
  });

  it('takes X-Host-Code from mobile apps, and HOST_ACCESS_CODE replaces demo', async () => {
    expect((await api.call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).status).toBe(200);
    process.env['HOST_ACCESS_CODE'] = 'clinic-2026';
    expect((await api.call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).status).toBe(401);
    expect((await api.call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'clinic-2026' })).status).toBe(200);
    const oldCookie = createHash('sha256').update('demo:meethour-kit-host').digest('hex');
    expect((await api.call('GET', '/api/kit/host/overview', undefined, { Cookie: `kit_host=${oldCookie}` })).status).toBe(401);
  });

  it('signs out by clearing the cookie', async () => {
    const r = await api.call('POST', '/api/kit/host/logout');
    expect(r.json).toEqual({ ok: true });
    expect(r.headers.get('set-cookie')).toMatch(/kit_host=;.*Expires=Thu, 01 Jan 1970/);
  });

  it('shows, saves and resets the Meeting settings', async () => {
    const h = { 'X-Host-Code': 'demo' };
    const conf = await api.call('GET', '/api/kit/host/conference', undefined, h);
    expect(conf.json.toolbar.length).toBeGreaterThan(40);
    expect(conf.json.configOptions.map((o: any) => o.key)).toContain('prejoinPageEnabled');
    const saved = await api.call('POST', '/api/kit/host/conference', { toolbar: ['microphone', 'nope', 'hangup'], themeColors: false }, h);
    expect(saved.json.settings.toolbar).toEqual(['microphone', 'hangup']);
    expect((await api.call('POST', '/api/kit/host/conference/reset', undefined, h)).json.settings.toolbar).toEqual(conf.json.settings.toolbar);
  });
});

describe('Meet Hour webhook receiver', () => {
  it('accepts only bodies signed over the raw bytes; bad or missing signatures store nothing', async () => {
    const raw = '{ "event_type": "join_meeting",   "event_id": "e1", "data": { "meeting_id": "X" } }';
    expect((await api.call('POST', '/api/webhooks/meethour', raw, { 'X-Signature': 'bad' })).status).toBe(401);
    expect((await api.call('POST', '/api/webhooks/meethour', raw)).status).toBe(401);
    expect((await api.call('POST', '/api/webhooks/meethour', raw, { 'X-Signature': mh.sign(JSON.stringify(JSON.parse(raw)), 'demo-secret') })).status).toBe(401);
    expect(load().events).toHaveLength(0);
    const ok = await api.call('POST', '/api/webhooks/meethour', raw, { 'X-Signature': mh.sign(raw, 'demo-secret').toUpperCase() });
    expect(ok.status).toBe(200);
    expect(ok.json).toEqual({ ok: true });
    expect(load().events.at(-1)).toMatchObject({ id: 'e1', type: 'join_meeting', verified: true, meetingId: 'X' });
    expect((await api.call('GET', '/api/webhooks/meethour')).status).toBe(405);
  });

  it('marks the matching session live on join_meeting, uses MEETHOUR_WEBHOOK_SECRET and keeps the latest 200 events', async () => {
    process.env['MEETHOUR_WEBHOOK_SECRET'] = 'whk';
    const { upcoming } = (await api.call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).json;
    const { update } = await import('../src/server/store');
    update((db) => { db.sessions.find((s) => s.id === upcoming[0].session.id)!.meetingId = 'MHRLIVE'; });
    const raw = JSON.stringify({ event_type: 'join_meeting', event_id: 'e2', data: { meeting_id: 'MHRLIVE' } });
    expect((await api.call('POST', '/api/webhooks/meethour', raw, { 'X-Signature': mh.sign(raw, 'demo-secret') })).status).toBe(401);
    expect((await api.call('POST', '/api/webhooks/meethour', raw, { 'X-Signature': mh.sign(raw, 'whk') })).status).toBe(200);
    expect(load().sessions.find((s) => s.meetingId === 'MHRLIVE')!.status).toBe('live');
    expect((await api.call('POST', '/api/webhooks/meethour', 'not json', { 'X-Signature': mh.sign('not json', 'whk') })).status).toBe(422);
    update((db) => { db.events = Array.from({ length: 200 }, (_, i) => ({ id: `old${i}`, type: 'test', meetingId: '', receivedAt: '', verified: true, data: null })); });
    await api.call('POST', '/api/webhooks/meethour', raw, { 'X-Signature': mh.sign(raw, 'whk') });
    expect(load().events).toHaveLength(200);
    expect(load().events[0].id).toBe('old1');
  });

  it('accepts nothing in live mode without a webhook secret', async () => {
    Object.assign(process.env, { MEETHOUR_CLIENT_ID: 'a', MEETHOUR_CLIENT_SECRET: 'b', MEETHOUR_USERNAME: 'c', MEETHOUR_PASSWORD: 'd' });
    const raw = '{"event_type":"test"}';
    expect((await api.call('POST', '/api/webhooks/meethour', raw, { 'X-Signature': mh.sign(raw, 'demo-secret') })).status).toBe(401);
  });

  it('sends a signed test event to the kit\'s own listening address, whatever the Host header says', async () => {
    const r = await api.call('POST', '/api/kit/host/webhook-test', undefined, { 'X-Host-Code': 'demo', Host: 'evil.example.com:9' });
    expect(r.status).toBe(200);
    expect(r.json.event).toMatchObject({ type: 'test', meetingId: 'TEST', verified: true });
  });
});
