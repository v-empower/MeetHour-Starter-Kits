import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
import { theme, useCase } from '../server/lib/kit';
import { stripeSignatureHeader as signStripe } from '../server/lib/stripe';
import { load } from '../server/lib/store';
import { demoAnswer, fakeFetch, liveMode, nextWeekday, setupKit, startServer } from './helpers';

setupKit();
let server: Awaited<ReturnType<typeof startServer>>;
beforeEach(async () => { server = await startServer(); });
afterEach(async () => { await server.close(); });

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(server.url + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, json, text, headers: res.headers };
}
const hostCookie = (code = 'demo') => `kit_host=${createHash('sha256').update(`${code}:meethour-kit-host`).digest('hex')}`;

describe('kit API over HTTP', () => {
  it('answers health and config (absolute photo URL, timezone, host code hint, payments)', async () => {
    expect((await call('GET', '/api/kit/health')).json).toEqual({ ok: true, mode: 'demo', theme: 'clinic', useCase: 'telehealth', version: '1.1.0' });
    const config = await call('GET', '/api/kit/config');
    expect(config.headers.get('cache-control')).toBe('no-store');
    expect(config.json).toMatchObject({ mode: 'demo', appName: 'Clinic', hostCodeHint: 'demo', timezone: 'UTC', conference: { domain: 'meethour.io' }, brand: null, payments: null });
    expect(config.json.theme.photoUrl).toBe(`${server.url}/themes/clinic.jpg`);
    expect(config.json.useCase.key).toBe('telehealth');
    process.env.KIT_PUBLIC_URL = 'https://kit.example.com/';
    expect((await call('GET', '/api/kit/config')).json.theme.photoUrl).toBe('https://kit.example.com/themes/clinic.jpg');
    process.env.KIT_USE_CASE = 'marketplace';
    expect((await call('GET', '/api/kit/config')).json.payments).toEqual({ provider: 'test', mode: 'booking', price: 4900, currency: 'USD', label: 'Session' });
  });

  it('books, reads with the token (header or ?token=), checks in, and maps a refused demo token to 503 demo_unavailable', async () => {
    fakeFetch({ 'demo/token': { success: false, reason: 'unavailable', message: 'Demo meetings are off.', status: 503 } });
    const day = nextWeekday();
    const slot = (await call('GET', `/api/kit/slots?date=${day}`)).json.slots[0];
    expect((await call('GET', '/api/kit/slots?date=nope')).status).toBe(422);
    const r = await call('POST', '/api/kit/bookings', { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    expect(r.status).toBe(201);
    const { id } = r.json.booking;
    const token = r.json.guestToken;
    expect((await call('POST', '/api/kit/bookings', { name: 'Sam', email: 'sam@example.com', startsAt: slot.startsAt })).json).toMatchObject({ error: 'taken' });
    expect((await call('GET', `/api/kit/bookings/${id}`, undefined, { 'X-Booking-Token': 'wrong' })).status).toBe(404);
    expect((await call('GET', `/api/kit/bookings/${id}?token=${token}`)).json.booking.id).toBe(id);
    expect((await call('POST', `/api/kit/bookings/${id}/checkin`, undefined, { 'X-Booking-Token': token })).json.booking.status).toBe('waiting');
    expect((await call('POST', `/api/kit/bookings/${id}/join`, undefined, { 'X-Booking-Token': token })).json).toMatchObject({ error: 'not_admitted' });
    expect((await call('POST', `/api/kit/host/bookings/${id}/admit`, undefined, { 'X-Host-Code': 'demo' })).json.booking.status).toBe('admitted');
    const join = await call('POST', `/api/kit/bookings/${id}/join`, undefined, { 'X-Booking-Token': token });
    expect(join.status).toBe(503);
    expect(join.json).toMatchObject({ error: 'demo_unavailable', message: 'Demo meetings are off.', code: 'unavailable' });
    expect((await call('POST', '/api/kit/bookings', 'not json')).json).toMatchObject({ error: 'invalid' });
  });

  it('answers 402 plan_required when Meet Hour says the plan lacks the feature (live mode)', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'webinar';
    fakeFetch({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'webinar/schedule': { success: false, code: 1181, message: 'Upgrade', status: 403 } });
    const r = await call('POST', '/api/kit/host/sessions', { title: 'Launch', startsAt: new Date(Date.now() + 3_600_000).toISOString() }, { 'X-Host-Code': 'x' });
    expect(r.status).toBe(401); // live mode needs HOST_ACCESS_CODE
    process.env.HOST_ACCESS_CODE = 'x';
    const r2 = await call('POST', '/api/kit/host/sessions', { title: 'Launch', startsAt: new Date(Date.now() + 3_600_000).toISOString() }, { 'X-Host-Code': 'x' });
    expect(r2.status).toBe(402);
    expect(r2.json).toEqual({ error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' });
    fakeFetch({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'webinar/schedule': { success: false, message: 'Server error', status: 500 } });
    expect((await call('POST', '/api/kit/host/sessions', { title: 'Launch', startsAt: new Date(Date.now() + 3_600_000).toISOString() }, { 'X-Host-Code': 'x' })).json).toMatchObject({ error: 'meethour' });
  });

  it('pays, sells and takes Stripe webhooks over HTTP', async () => {
    process.env.KIT_USE_CASE = 'live-shopping';
    const products = (await call('GET', '/api/kit/products')).json.products;
    const order = await call('POST', '/api/kit/orders', { productId: products[0].id, quantity: 2, name: 'Sam', email: 'sam@example.com' });
    expect(order.status).toBe(201);
    expect(order.json.order.status).toBe('paid');
    expect((await call('GET', `/api/kit/orders/${order.json.order.id}`, undefined, { 'X-Order-Token': order.json.orderToken })).json.order.amount).toBe(products[0].price * 2);
    expect((await call('GET', `/api/kit/orders/${order.json.order.id}`, undefined, { 'X-Order-Token': 'wrong' })).status).toBe(404);
    expect((await call('GET', `/api/kit/orders/${order.json.order.id}?order_token=${order.json.orderToken}`)).json.order.status).toBe('paid');
    expect((await call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).json.orders[0].id).toBe(order.json.order.id);
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_1';
    const event = '{"type":"checkout.session.completed","data":{"object":{"payment_status":"paid","metadata":{}}}}';
    expect((await call('POST', '/api/webhooks/stripe', event, { 'Stripe-Signature': 't=1,v1=bad' })).status).toBe(400);
    expect((await call('POST', '/api/webhooks/stripe', event)).status).toBe(400);
    const ok = await call('POST', '/api/webhooks/stripe', event, { 'Stripe-Signature': signStripe(event, 'whsec_1') });
    expect(ok.status).toBe(200);
    expect(ok.json).toEqual({ received: true });
    process.env.KIT_USE_CASE = 'paid-sessions';
    process.env.KIT_STORE_PATH += '.paid'; // a fresh store: the class timetable of this use case
    const s = (await call('GET', '/api/kit/sessions')).json.sessions[0];
    const b = await call('POST', '/api/kit/bookings', { name: 'Jordan', email: 'jordan@example.com', sessionId: s.id });
    const tok = { 'X-Booking-Token': b.json.guestToken };
    expect((await call('POST', `/api/kit/bookings/${b.json.booking.id}/join`, undefined, tok)).status).toBe(402);
    const paid = await call('POST', `/api/kit/bookings/${b.json.booking.id}/pay`, {}, tok);
    expect(paid.json.booking.paymentStatus).toBe('paid');
  });

  it('observes silently only where the use case has an observer', async () => {
    fakeFetch({ 'demo/token': demoAnswer });
    const sid = (await call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).json.upcoming[0].session.id;
    expect((await call('POST', `/api/kit/host/sessions/${sid}/observe`, {}, { 'X-Host-Code': 'demo' })).status).toBe(404);
    process.env.KIT_USE_CASE = 'quality-review';
    const r = await call('POST', `/api/kit/host/sessions/${sid}/observe`, {}, { 'X-Host-Code': 'demo' });
    expect(r.json.join).toMatchObject({ role: 'observer', observerVisible: true, displayName: 'Quality reviewer' });
  });

  it('answers unknown routes with 404 JSON and other methods with 405', async () => {
    expect((await call('GET', '/api/kit/nope')).json).toEqual({ error: 'not_found', message: 'No such kit API route.' });
    expect((await call('GET', '/api/other')).status).toBe(404);
    expect((await call('PUT', '/api/kit/health')).status).toBe(405);
    expect((await call('GET', '/api/webhooks/meethour')).status).toBe(405);
  });
});

describe('host auth', () => {
  const hostRoutes: [string, string][] = [
    ['GET', '/api/kit/host/overview'], ['POST', '/api/kit/host/sessions'], ['POST', '/api/kit/host/bookings/b_x/admit'],
    ['POST', '/api/kit/host/sessions/s_x/join'], ['POST', '/api/kit/host/sessions/s_x/observe'], ['GET', '/api/kit/host/contacts'],
    ['GET', '/api/kit/host/recordings'], ['POST', '/api/kit/host/webhook-test'], ['GET', '/api/kit/host/conference'],
    ['POST', '/api/kit/host/conference'], ['POST', '/api/kit/host/conference/reset'], ['GET', '/api/kit/host/unknown'],
  ];
  it('answers 401 host_auth on every host route without the code', async () => {
    for (const [method, path] of hostRoutes) {
      expect((await call(method, path)).json, path).toEqual({ error: 'host_auth', message: 'Sign in with the host code.' });
      expect((await call(method, path, undefined, { 'X-Host-Code': 'wrong' })).status).toBe(401);
      expect((await call(method, path, undefined, { Cookie: 'kit_host=forged' })).status).toBe(401);
    }
  });

  it('signs in with an httpOnly SameSite=Lax cookie (the hash of the code, 12 h) and signs out', async () => {
    expect((await call('POST', '/api/kit/host/login', { code: 'nope' })).json).toEqual({ error: 'host_auth', message: 'That host code is not right.' });
    const r = await call('POST', '/api/kit/host/login', { code: 'demo' });
    expect(r.json).toEqual({ ok: true });
    const cookie = r.headers.get('set-cookie')!;
    expect(cookie).toContain(hostCookie());
    expect(cookie).toMatch(/Max-Age=43200/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).not.toMatch(/Secure/);
    expect((await call('GET', '/api/kit/host/overview', undefined, { Cookie: hostCookie() })).json).toMatchObject({ mode: 'demo', waiting: expect.any(Array), upcoming: expect.any(Array), events: [], orders: [] });
    expect((await call('POST', '/api/kit/host/login', { code: 'demo' }, { 'X-Forwarded-Proto': 'https' })).headers.get('set-cookie')).toMatch(/Secure/);
    const out = await call('POST', '/api/kit/host/logout');
    expect(out.headers.get('set-cookie')).toMatch(/kit_host=;.*Expires=Thu, 01 Jan 1970/);
  });

  it('takes X-Host-Code (mobile) and follows HOST_ACCESS_CODE', async () => {
    expect((await call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).status).toBe(200);
    process.env.HOST_ACCESS_CODE = 'clinic-2026';
    expect((await call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'demo' })).status).toBe(401);
    expect((await call('GET', '/api/kit/host/overview', undefined, { 'X-Host-Code': 'clinic-2026' })).status).toBe(200);
    expect((await call('GET', '/api/kit/host/overview', undefined, { Cookie: hostCookie('demo') })).status).toBe(401); // the old code's cookie
    expect((await call('GET', '/api/kit/host/overview', undefined, { Cookie: hostCookie('clinic-2026') })).status).toBe(200);
  });

  it('saves and resets the meeting settings', async () => {
    const h = { 'X-Host-Code': 'demo' };
    const conf = await call('GET', '/api/kit/host/conference', undefined, h);
    expect(conf.json.toolbar.length).toBeGreaterThan(40);
    expect(conf.json.configOptions.map((o: any) => o.key)).toContain('customResolution');
    const saved = await call('POST', '/api/kit/host/conference', { toolbar: ['microphone', 'nope', 'hangup'], themeColors: false }, h);
    expect(saved.json.settings.toolbar).toEqual(['microphone', 'hangup']);
    expect((await call('POST', '/api/kit/host/conference/reset', undefined, h)).json.settings.toolbar).toEqual(useCase().conference.toolbar);
  });
});

describe('Meet Hour webhooks', () => {
  const sign = (body: string, secret = 'demo-secret') => createHmac('sha256', secret).update(body).digest('hex');
  it('accepts only bodies signed over the raw bytes, and marks the session live on join_meeting', async () => {
    const body = '{"event_type":"join_meeting","event_id":"e1","timestamp":1,"data":{"meeting_id":"MHX","name":"Zoë"}}';
    expect((await call('POST', '/api/webhooks/meethour', body, { 'X-Signature': 'bad' })).status).toBe(401);
    expect((await call('POST', '/api/webhooks/meethour', body)).status).toBe(401);
    expect((await call('POST', '/api/webhooks/meethour', body.replace('Zoë', 'Zoe'), { 'X-Signature': sign(body) })).status).toBe(401);
    expect(load().events).toHaveLength(0);
    const ok = await call('POST', '/api/webhooks/meethour', body, { 'X-Signature': sign(body).toUpperCase() });
    expect(ok.status).toBe(200);
    expect(ok.json).toEqual({ ok: true });
    expect(load().events.at(-1)).toMatchObject({ id: 'e1', type: 'join_meeting', meetingId: 'MHX', verified: true });
    process.env.MEETHOUR_WEBHOOK_SECRET = 'whk';
    expect((await call('POST', '/api/webhooks/meethour', body, { 'X-Signature': sign(body) })).status).toBe(401);
    expect((await call('POST', '/api/webhooks/meethour', body, { 'X-Signature': sign(body, 'whk') })).status).toBe(200);
  });

  it('the webhook test posts a signed sample to the server’s own address, not the Host header', async () => {
    const r = await call('POST', '/api/kit/host/webhook-test', undefined, { 'X-Host-Code': 'demo', Host: 'attacker.example:1' });
    expect(r.status).toBe(200);
    expect(r.json.event).toMatchObject({ type: 'test', meetingId: 'TEST', verified: true });
  });
});

describe('pages', () => {
  it('render on the server with the theme colours, the boot script, the hero text and the page data', async () => {
    const r = await call('GET', '/');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/html');
    const t = theme();
    expect(r.text).toContain(`<h1>${t.texts.text1}</h1>`);
    expect(r.text).toContain(`<title>${t.name}</title>`);
    expect(r.text).toContain(`<meta name="description" content="${t.texts.text2}" />`);
    expect(r.text).toContain(':root{--primary:');
    expect(r.text).toContain(`localStorage.getItem('kit-scheme')`);
    expect(r.text).toContain('<script type="application/json" id="kit-data">');
    expect(r.text).toContain('url(/themes/clinic.jpg)');
    expect(r.text).toContain('Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a>');
    expect(r.text).not.toContain('<!--kit-');
  });

  it('answer every page address with 200 (hard reloads) and unknown ones with the themed 404', async () => {
    for (const [path, title] of [['/book', 'Book'], ['/visit/b_1/waiting?t=x', 'Waiting room'], ['/visit/b_1?t=x', 'Video call'], ['/host?tab=settings', 'Host dashboard'], ['/host/session/s_1', 'Host']]) {
      const r = await call('GET', path);
      expect(r.status, path).toBe(200);
      expect(r.text).toContain(`<title>${title} · Clinic</title>`);
    }
    expect((await call('GET', '/visit/b_1')).text.replaceAll('<!-- -->', '')).toContain('Getting your visit ready…');
    for (const path of ['/nowhere', '/visit/a.b', '/Book', '/index.html']) {
      const r = await call('GET', path);
      expect(r.status, path).toBe(404);
      expect(r.text).toContain('This page could not be found');
      expect(r.text).toContain('class="brand"');
    }
    const slash = await call('GET', '/book/?x=1');
    expect(slash.status).toBe(308);
    expect(slash.headers.get('location')).toBe('/book?x=1');
    expect((await call('GET', '//evil.example/')).headers.get('location')).toBe('/evil.example');
  });

  it('keep the page data safe inside the script tag', async () => {
    process.env.KIT_THEME = 'my-brand';
    process.env.KIT_BRAND_NAME = '</script><script>alert(1)</script>';
    const r = await call('GET', '/');
    expect(r.text).not.toContain('</script><script>alert(1)');
    expect(r.text).toContain('\\u003c/script>');
  });
});
