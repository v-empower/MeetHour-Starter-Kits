// The kit server over HTTP: pages (index.html filled in with the theme and texts), the kit API routes, status codes and
// error codes, host sign-in (cookie and header), booking tokens, the webhook receivers on raw bodies, error mapping.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createServer, request, type Server } from 'node:http';
import { createApp } from '../server/app';
import { theme } from '../server/lib/kit';
import * as mh from '../server/lib/meethour';
import * as kit from '../server/lib/service';
import * as stripe from '../server/lib/stripe';
import { load } from '../server/lib/store';
import { demoAnswer, fake, live, nextWeekday, useFreshKit } from './helpers';

useFreshKit();

let server: Server;
let base = '';
beforeAll(async () => {
  server = createServer(await createApp());
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method, redirect: 'manual', headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, json, text, headers: res.headers };
}

/** A request with a Host header of our choice (fetch does not let a caller set Host). */
function withHost(method: string, path: string, host: string, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = request(base + path, { method, headers: { ...headers, Host: host } }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(text || 'null') }));
    });
    req.on('error', reject);
    req.end();
  });
}

const kitData = (html: string) => JSON.parse(html.match(/<script type="application\/json" id="kit-data">(.*?)<\/script>/s)![1]);

describe('pages', () => {
  it('fills index.html with the theme colours, boot script, title, description and hero text', async () => {
    const r = await call('GET', '/');
    const t = theme();
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/html');
    expect(r.text).toContain(`<title>${t.name}</title>`);
    expect(r.text).toContain(`<meta name="description" content="${t.texts.text2}">`);
    expect(r.text).toMatch(/:root\{--primary:#[0-9a-f]{6};/);
    expect(r.text).toContain('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"])');
    expect(r.text).toContain(':root[data-scheme="dark"]');
    expect(r.text).toContain("localStorage.getItem('kit-scheme')");
    expect(r.text).toContain(t.texts.text1);
    const data = kitData(r.text);
    expect(data).toMatchObject({ appName: t.name, mode: 'demo', hint: 'demo', timezone: 'UTC', payments: null, products: [] });
    expect(data.theme.texts.text1).toBe(t.texts.text1);
    expect(data.theme.photo).toBe('/themes/clinic.jpg');
    expect(Object.keys(data.icons)).toEqual(expect.arrayContaining([t.icon, ...t.featureIcons, 'circle']));
  });

  it('answers every page URL with 200 (client routes reload), titled "<page> · <app>", and 404 for the rest', async () => {
    const name = theme().name;
    for (const [path, title] of [['/book', 'Book'], ['/visit/b_1/waiting?t=x', 'Waiting room'], ['/visit/b_1', 'Video call'], ['/host?tab=settings', 'Host dashboard'], ['/host/session/s_1', 'Host']]) {
      const r = await call('GET', path);
      expect(r.status, path).toBe(200);
      expect(r.text, path).toContain(`<title>${title} · ${name}</title>`);
    }
    const missing = await call('GET', '/no/such/page');
    expect(missing.status).toBe(404);
    expect(missing.text).toContain(`<title>Not found · ${name}</title>`);
    expect((await call('GET', '/favicon.ico')).status).toBe(404);
    expect((await call('GET', '/themes/clinic.jpg')).headers.get('content-type')).toContain('image');
  });

  it('drops a trailing slash with a redirect that stays on the site', async () => {
    const r = await call('GET', '/book/?x=1');
    expect(r.status).toBe(308);
    expect(r.headers.get('location')).toBe('/book?x=1');
    expect((await call('GET', '//evil.example.com/')).headers.get('location')).toBe('/evil.example.com');
  });

  it('escapes the page data for a <script> element', async () => {
    const { scriptJson } = await import('../server/pages');
    expect(scriptJson({ a: '</script><!--' })).toBe('{"a":"\\u003c/script\\u003e\\u003c!--"}');
  });
});

describe('public API', () => {
  it('health and config', async () => {
    expect((await call('GET', '/api/kit/health')).json).toEqual({ ok: true, mode: 'demo', theme: 'clinic', useCase: 'telehealth', version: '1.1.0' });
    const c = await call('GET', '/api/kit/config');
    expect(c.headers.get('cache-control')).toBe('no-store');
    expect(c.json).toMatchObject({ mode: 'demo', appName: 'Clinic', hostCodeHint: 'demo', timezone: 'UTC', conference: { domain: 'meethour.io' }, brand: null, payments: null });
    expect(c.json.theme.photoUrl).toBe(`${base}/themes/clinic.jpg`);
    expect((await withHost('GET', '/api/kit/config', 'kit.local:5173')).json.theme.photoUrl).toBe('http://kit.local:5173/themes/clinic.jpg');
    expect(c.json.useCase.key).toBe('telehealth');
    process.env.KIT_PUBLIC_URL = 'https://kit.example.com/';
    expect((await call('GET', '/api/kit/config')).json.theme.photoUrl).toBe('https://kit.example.com/themes/clinic.jpg');
  });

  it('slots, bookings, the booking token (header or ?token=) and check-in', async () => {
    const day = nextWeekday();
    const slots = await call('GET', `/api/kit/slots?date=${day}`);
    expect(slots.json).toMatchObject({ date: day, timezone: 'UTC' });
    expect((await call('GET', '/api/kit/slots?date=nope')).status).toBe(422);
    const slot = slots.json.slots.find((s: any) => s.available);
    const created = await call('POST', '/api/kit/bookings', { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    expect(created.status).toBe(201);
    const { booking, guestToken } = created.json;
    expect((await call('POST', '/api/kit/bookings', { name: 'Sam', email: 'sam@example.com', startsAt: slot.startsAt })).json.error).toBe('taken');
    expect((await call('GET', `/api/kit/bookings/${booking.id}`, undefined, { 'X-Booking-Token': 'wrong' })).status).toBe(404);
    expect((await call('GET', `/api/kit/bookings/${booking.id}`, undefined, { 'X-Booking-Token': guestToken })).status).toBe(200);
    expect((await call('GET', `/api/kit/bookings/${booking.id}?token=${encodeURIComponent(guestToken)}`)).status).toBe(200);
    expect((await call('POST', `/api/kit/bookings/${booking.id}/checkin`, undefined, { 'X-Booking-Token': guestToken })).json.booking.status).toBe('waiting');
    const early = await call('POST', `/api/kit/bookings/${booking.id}/join`, undefined, { 'X-Booking-Token': guestToken });
    expect(early).toMatchObject({ status: 409, json: { error: 'not_admitted' } });
  });

  it('treats a body that is not JSON as empty', async () => {
    const r = await call('POST', '/api/kit/bookings', '{not json');
    expect(r).toMatchObject({ status: 422, json: { error: 'invalid' } });
    expect((await call('GET', '/api/kit/nope')).json).toEqual({ error: 'not_found', message: 'No such kit API route.' });
  });

  it('products, orders and the order token', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    const products = (await call('GET', '/api/kit/products')).json.products;
    expect(products[0]).toMatchObject({ imageUrl: '' });
    const order = await call('POST', '/api/kit/orders', { productId: products[0].id, quantity: 2, name: 'Jordan Reyes', email: 'jordan@example.com' });
    expect(order.status).toBe(201);
    expect(order.json.order).toMatchObject({ status: 'paid', amount: products[0].price * 2 });
    expect((await call('GET', `/api/kit/orders/${order.json.order.id}`, undefined, { 'X-Order-Token': 'wrong' })).status).toBe(404);
    expect((await call('GET', `/api/kit/orders/${order.json.order.id}`, undefined, { 'X-Order-Token': order.json.orderToken })).json.order.id).toBe(order.json.order.id);
    expect((await call('GET', `/api/kit/orders/${order.json.order.id}?order_token=${encodeURIComponent(order.json.orderToken)}`)).status).toBe(200);
    expect((await call('POST', '/api/kit/orders', { productId: 'nope', name: 'A', email: 'a@example.com' })).status).toBe(404);
  });

  it('paid bookings: 402 before paying, then a test payment', async () => {
    process.env.KIT_USE_CASE = 'paid-sessions';
    expect((await call('GET', '/api/kit/config')).json.payments).toEqual({ provider: 'test', mode: 'booking', price: 2500, currency: 'USD', label: 'Seat' });
    const session = (await call('GET', '/api/kit/sessions')).json.sessions[0];
    const { booking, guestToken } = (await call('POST', '/api/kit/bookings', { name: 'Lena Fischer', email: 'lena@example.com', sessionId: session.id })).json;
    expect(booking.paymentStatus).toBe('unpaid');
    expect((await call('POST', `/api/kit/bookings/${booking.id}/join`, undefined, { 'X-Booking-Token': guestToken })).json.error).toBe('payment_required');
    expect((await call('POST', `/api/kit/bookings/${booking.id}/pay`, {}, { 'X-Booking-Token': 'nope' })).status).toBe(404);
    const paid = await call('POST', `/api/kit/bookings/${booking.id}/pay`, {}, { 'X-Booking-Token': guestToken });
    expect(paid).toMatchObject({ status: 200, json: { booking: { paymentStatus: 'paid' } } });
  });
});

describe('host', () => {
  it('signs in with the code (httpOnly, SameSite=Lax cookie for 12 hours) or the X-Host-Code header, and signs out', async () => {
    expect((await call('GET', '/api/kit/host/overview')).json).toMatchObject({ error: 'host_auth' });
    // Tokens by role: no host or observer token without the host code.
    const sid = kit.overview().upcoming[0].session.id;
    expect((await call('POST', `/api/kit/host/sessions/${sid}/join`, {})).status).toBe(401);
    expect((await call('POST', `/api/kit/host/sessions/${sid}/observe`, {})).status).toBe(401);
    expect((await call('POST', '/api/kit/host/login', { code: 'wrong' })).status).toBe(401);
    const login = await call('POST', '/api/kit/host/login', { code: 'demo' });
    expect(login.json).toEqual({ ok: true });
    const set = login.headers.get('set-cookie')!;
    expect(set).toContain(`kit_host=${kit.hostCookieValue()}`);
    expect(set).toMatch(/Max-Age=43200/);
    expect(set).toMatch(/Path=\//);
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/SameSite=Lax/);
    expect(set).not.toMatch(/Secure/);
    const cookie = set.split(';')[0];
    const overview = await call('GET', '/api/kit/host/overview', undefined, { Cookie: cookie });
    expect(overview.status).toBe(200);
    expect(overview.json).toHaveProperty('orders');
    expect((await call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).status).toBe(200);
    expect((await call('GET', '/api/kit/host/overview', undefined, { Cookie: 'kit_host=forged' })).status).toBe(401);
    const out = await call('POST', '/api/kit/host/logout');
    expect(out.headers.get('set-cookie')).toMatch(/kit_host=;.*Expires=Thu, 01 Jan 1970/);
  });

  it('sets Secure on the cookie behind an https proxy', async () => {
    const login = await call('POST', '/api/kit/host/login', { code: 'demo' }, { 'X-Forwarded-Proto': 'https' });
    expect(login.headers.get('set-cookie')).toMatch(/Secure/);
  });

  it('runs the dashboard routes: overview, sessions, admit, conference settings, contacts, recordings, observer', async () => {
    const h = { 'X-Host-Code': 'demo' };
    const { waiting, upcoming } = (await call('GET', '/api/kit/host/overview', undefined, h)).json;
    expect((await call('POST', `/api/kit/host/bookings/${waiting[0].booking.id}/admit`, undefined, h)).json.booking.status).toBe('admitted');
    expect((await call('POST', '/api/kit/host/bookings/nope/admit', undefined, h)).status).toBe(404);
    expect((await call('POST', '/api/kit/host/sessions', { title: 'X', startsAt: new Date(Date.now() + 864e5).toISOString() }, h)).status).toBe(422);
    const conf = (await call('GET', '/api/kit/host/conference', undefined, h)).json;
    expect(conf.toolbar.length).toBeGreaterThan(40);
    expect(conf.configOptions.length).toBeGreaterThan(3);
    const saved = await call('POST', '/api/kit/host/conference', { toolbar: ['microphone', 'nope', 'hangup'] }, h);
    expect(saved.json.settings.toolbar).toEqual(['microphone', 'hangup']);
    expect((await call('POST', '/api/kit/host/conference/reset', undefined, h)).json.settings.toolbar.length).toBe(conf.settings.toolbar.length);
    expect((await call('GET', '/api/kit/host/contacts', undefined, h)).json.contacts).toHaveLength(6);
    expect((await call('GET', '/api/kit/host/recordings', undefined, h)).json).toEqual({ recordings: [] });
    expect((await call('POST', `/api/kit/host/sessions/${upcoming[0].session.id}/observe`, {}, h)).status).toBe(404);
  });

  it('maps Meet Hour errors: demo_unavailable (503) in demo mode, meethour (502) and plan_required (402) in live mode', async () => {
    fake({ 'starter-kits/demo/token': { success: false, reason: 'unavailable', status: 503 } });
    const sid = (await call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).json.upcoming[0].session.id;
    const demo = await call('POST', `/api/kit/host/sessions/${sid}/join`, {}, { 'X-Host-Code': 'demo' });
    expect(demo).toMatchObject({ status: 503, json: { error: 'demo_unavailable', message: 'Demo meetings are not available right now.' } });
    fake({ 'starter-kits/demo/token': demoAnswer });
    expect((await call('POST', `/api/kit/host/sessions/${sid}/join`, { name: 'Dr Lee' }, { 'X-Host-Code': 'demo' })).json.join).toMatchObject({ role: 'host', displayName: 'Dr Lee' });

    live();
    process.env.HOST_ACCESS_CODE = 'secret';
    process.env.KIT_USE_CASE = 'webinar';
    const h = { 'X-Host-Code': 'secret' };
    fake({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'webinar/schedule': { success: false, code: 1181, message: 'Upgrade', status: 403 } });
    const plan = await call('POST', '/api/kit/host/sessions', { title: 'Launch', startsAt: new Date(Date.now() + 864e5).toISOString() }, h);
    expect(plan).toMatchObject({ status: 402, json: { error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' } });
    fake({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'webinar/schedule': { success: false, message: 'Broken', status: 500 } });
    const broken = await call('POST', '/api/kit/host/sessions', { title: 'Launch', startsAt: new Date(Date.now() + 864e5).toISOString() }, h);
    expect(broken).toMatchObject({ status: 502, json: { error: 'meethour', message: 'Broken' } });
    expect(mh.MeetHourError).toBeDefined();
  });
});

describe('webhooks', () => {
  it('checks X-Signature on the raw body: good 200, bad or missing 401 and nothing stored', async () => {
    const raw = '{ "event_type": "join_meeting",\n  "event_id": "e1", "data": { "meeting_id": "MHX" } }';
    expect((await call('POST', '/api/webhooks/meethour', raw, { 'X-Signature': 'bad' })).status).toBe(401);
    expect((await call('POST', '/api/webhooks/meethour', raw)).status).toBe(401);
    expect(load().events).toHaveLength(0);
    const ok = await call('POST', '/api/webhooks/meethour', raw, { 'X-Signature': mh.sign(raw, 'demo-secret').toUpperCase() });
    expect(ok).toMatchObject({ status: 200, json: { ok: true } });
    expect(load().events[0]).toMatchObject({ id: 'e1', type: 'join_meeting', meetingId: 'MHX', verified: true });
    // Re-serialised JSON (other bytes) does not match the signature of the raw body.
    expect((await call('POST', '/api/webhooks/meethour', JSON.stringify(JSON.parse(raw)), { 'X-Signature': mh.sign(raw, 'demo-secret') })).status).toBe(401);
  });

  it('the host test posts a signed event to the server\'s own address', async () => {
    // A Host header that points nowhere: the test must still reach this server.
    const r = await withHost('POST', '/api/kit/host/webhook-test', 'somewhere-else.invalid:9', { 'X-Host-Code': 'demo' });
    expect(r).toMatchObject({ status: 200, json: { event: { type: 'test', meetingId: 'TEST', verified: true } } });
  });

  it('checks Stripe-Signature: bad 400, good 200 { received: true }', async () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
    const raw = JSON.stringify({ type: 'checkout.session.completed', data: { object: { payment_status: 'paid', metadata: { order_id: 'o_none' } } } });
    expect((await call('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': 't=1,v1=bad' })).status).toBe(400);
    expect((await call('POST', '/api/webhooks/stripe', raw)).status).toBe(400);
    expect((await call('POST', '/api/webhooks/stripe', raw, { 'Stripe-Signature': stripe.stripeSignatureHeader(raw, 'whsec_test') })).json).toEqual({ received: true });
  });
});
