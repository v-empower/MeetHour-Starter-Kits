#!/usr/bin/env node
// Smoke test for a running kit (any web stack, contract 1.1): health, config, every page, the booking flow of its use
// case, payments (test payments: paid bookings, products and orders, the Stripe webhook check), the host dashboard (sign
// in, overview, admit, Meeting settings, silent observer), the webhook path, and joining (a demo token answer, or a clean
// demo_unavailable when the portal's demo endpoint is not reachable). Run it for every use case: KIT_USE_CASE=<key>.
//   node scripts/smoke.mjs http://localhost:3000 [hostCode]
const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const hostCode = process.argv[3] || 'demo';
let failures = 0;
let cookie = '';

/** A JWT's payload (no signature check: the kit's server got it from Meet Hour). null when it is not a JWT. */
const claims = (jwt) => { try { return JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8')); } catch { return null; } };
const isModerator = (jwt) => claims(jwt)?.context?.user?.moderator;

const ok = (cond, what) => {
  console.log(`${cond ? '✓' : '✗'} ${what}`);
  if (!cond) failures++;
};

async function call(method, path, body, headers = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const set = res.headers.get('set-cookie');
  if (set && set.includes('kit_host=')) cookie = set.split(';')[0];
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* page */ }
  return { status: res.status, json, text };
}

const health = await call('GET', '/api/kit/health');
ok(health.status === 200 && health.json?.ok, `health (${health.json?.mode}, ${health.json?.theme} × ${health.json?.useCase})`);
const config = await call('GET', '/api/kit/config');
ok(config.status === 200 && config.json?.theme?.texts?.text1, 'config has theme texts');
const u = config.json.useCase;
const t = config.json.theme;

for (const page of ['/', '/book', '/host']) {
  const r = await call('GET', page, null, { Accept: 'text/html' });
  ok(r.status === 200 && r.text.includes(page === '/' ? t.texts.text1.slice(0, 20).replace(/'/g, '&#x27;').split('&')[0] : '<'), `page ${page} → ${r.status}`);
}
const photo = await fetch(`${base}/${t.photo}`);
ok(photo.status === 200 && (photo.headers.get('content-type') || '').includes('image'), `theme photo ${t.photo}`);

// Book the use case's way.
let booking;
if (u.flow === 'one_to_one') {
  let slot = null;
  for (let d = 1; d <= 7 && !slot; d++) {
    const day = new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
    const r = await call('GET', `/api/kit/slots?date=${day}`);
    slot = r.json?.slots?.find((s) => s.available);
  }
  ok(Boolean(slot), 'a free slot this week');
  booking = await call('POST', '/api/kit/bookings', { name: 'Smoke Test', email: 'smoke@example.com', startsAt: slot?.startsAt });
  const again = await call('POST', '/api/kit/bookings', { name: 'Smoke Two', email: 'two@example.com', startsAt: slot?.startsAt });
  ok(again.status === 409, 'the same slot cannot be booked twice');
} else if (u.flow === 'group' || u.flow === 'webinar') {
  const r = await call('GET', '/api/kit/sessions');
  ok(r.status === 200 && r.json.sessions.length > 0, `sessions (${r.json?.sessions?.length})`);
  booking = await call('POST', '/api/kit/bookings', { name: 'Smoke Test', email: 'smoke@example.com', sessionId: r.json.sessions[0]?.id });
} else {
  booking = await call('POST', '/api/kit/bookings', { name: 'Smoke Test' });
}
ok(booking.status === 201 && booking.json?.guestToken, `booking created (${booking.status})`);
const bid = booking.json?.booking?.id;
const tokenHeader = { 'X-Booking-Token': booking.json?.guestToken ?? '' };
const pay = config.json.payments ?? null;
ok(u.payment ? pay?.provider === 'test' && pay?.mode === u.payment.mode : pay == null || pay.mode == null, `config.payments ${pay ? `${pay.provider}/${pay.mode}` : 'none'}`);
const paidBooking = u.payment?.mode === 'booking';
ok(booking.json?.booking?.paymentStatus === (paidBooking ? 'unpaid' : 'none'), `booking paymentStatus ${booking.json?.booking?.paymentStatus}`);
if (paidBooking) {
  ok(booking.json.booking.amount > 0 && booking.json.booking.currency, `booking amount ${booking.json.booking.amount} ${booking.json.booking.currency}`);
  if (!u.admit) {
    const unpaid = await call('POST', `/api/kit/bookings/${bid}/join`, null, tokenHeader);
    ok(unpaid.status === 402 && unpaid.json?.error === 'payment_required', `an unpaid booking cannot join (${unpaid.status})`);
  }
  ok((await call('POST', `/api/kit/bookings/${bid}/pay`, {}, { 'X-Booking-Token': 'wrong' })).status === 404, 'pay needs the booking token');
  const paid = await call('POST', `/api/kit/bookings/${bid}/pay`, {}, tokenHeader);
  ok(paid.status === 200 && paid.json?.booking?.paymentStatus === 'paid' && !paid.json?.checkoutUrl, 'test payment marks the booking paid');
}
const products = await call('GET', '/api/kit/products');
ok(products.status === 200 && Array.isArray(products.json?.products) && (u.payment?.mode === 'products' ? products.json.products.length > 0 : products.json.products.length === 0), `products (${products.json?.products?.length})`);
let orderId = null;
if (u.payment?.mode === 'products') {
  const p0 = products.json.products[0];
  ok(p0.id && p0.name && p0.price > 0 && p0.currency && 'imageUrl' in p0, 'product shape');
  ok((await call('POST', '/api/kit/orders', { productId: 'nope', name: 'Smoke Test', email: 'smoke@example.com' })).status === 404, 'unknown product refused');
  const order = await call('POST', '/api/kit/orders', { productId: p0.id, quantity: 2, name: 'Smoke Test', email: 'smoke@example.com' });
  ok(order.status === 201 && order.json?.orderToken && order.json?.order?.status === 'paid' && order.json.order.amount === p0.price * 2, `test order paid (${order.status})`);
  orderId = order.json?.order?.id;
  ok((await call('GET', `/api/kit/orders/${orderId}`, null, { 'X-Order-Token': 'wrong' })).status === 404, 'a wrong order token is refused');
  ok((await call('GET', `/api/kit/orders/${orderId}`, null, { 'X-Order-Token': order.json?.orderToken ?? '' })).json?.order?.id === orderId, 'order readable with its token');
}
ok((await call('POST', '/api/webhooks/stripe', { type: 'checkout.session.completed' }, { 'Stripe-Signature': 't=1,v1=bad' })).status === 400, 'unsigned Stripe webhook refused');
ok((await call('GET', `/api/kit/bookings/${bid}`, null, { 'X-Booking-Token': 'wrong' })).status === 404, 'a wrong booking token is refused');
ok((await call('GET', `/api/kit/bookings/${bid}`, null, tokenHeader)).status === 200, 'booking readable with its token');
for (const page of [`/visit/${bid}/waiting?t=${booking.json?.guestToken}`, `/visit/${bid}?t=${booking.json?.guestToken}`]) {
  ok((await call('GET', page, null, { Accept: 'text/html' })).status === 200, `page ${page.split('?')[0]}`);
}

// Host.
ok((await call('GET', '/api/kit/host/overview')).status === 401, 'host overview needs the host code');
ok((await call('POST', `/api/kit/host/sessions/${booking.json?.session?.id}/join`, {})).status === 401, 'no host token without the host code');
ok((await call('POST', '/api/kit/host/login', { code: 'wrong-code' })).status === 401, 'a wrong host code is refused');
ok((await call('POST', '/api/kit/host/login', { code: hostCode })).status === 200 && cookie, 'host signs in');
const overview = await call('GET', '/api/kit/host/overview');
ok(overview.status === 200 && Array.isArray(overview.json?.upcoming), `host overview (${overview.json?.upcoming?.length} upcoming)`);
ok((await call('GET', '/api/kit/host/overview', null, { Cookie: '', 'X-Host-Code': hostCode })).status === 200, 'host code header works (mobile)');
if (u.admit) {
  await call('POST', `/api/kit/bookings/${bid}/checkin`, null, tokenHeader);
  const early = await call('POST', `/api/kit/bookings/${bid}/join`, null, tokenHeader);
  ok(early.status === 409 && early.json?.error === 'not_admitted', 'cannot join before the host admits');
  ok((await call('POST', `/api/kit/host/bookings/${bid}/admit`)).status === 200, 'host admits');
}
const conf = await call('GET', '/api/kit/host/conference');
ok(conf.status === 200 && conf.json.settings.toolbar.length > 0 && conf.json.toolbar.length > 40, `meeting settings (${conf.json?.settings?.toolbar?.length} toolbar buttons)`);
const saved = await call('POST', '/api/kit/host/conference', { toolbar: ['microphone', 'camera', 'nope', 'hangup'], themeColors: false });
ok(JSON.stringify(saved.json?.settings?.toolbar) === JSON.stringify(['microphone', 'camera', 'hangup']), 'meeting settings saved (unknown buttons dropped)');
ok((await call('POST', '/api/kit/host/conference/reset')).json?.settings?.toolbar?.length === conf.json.settings.toolbar.length, 'meeting settings reset to the use case');
for (const tab of ['contacts', 'recordings']) ok((await call('GET', `/api/kit/host/${tab}`)).status === 200, `host ${tab}`);
if (u.whiteLabel) ok(conf.json.settings.ui?.SHOW_MEET_HOUR_WATERMARK === 'false' && conf.json.settings.ui?.SHOW_POWERED_BY === 'true', 'white-label: no Meet Hour branding in the meeting');
if (orderId) ok((await call('GET', '/api/kit/host/overview')).json?.orders?.some((o) => o.id === orderId), 'host sees the order');
const sid = booking.json?.session?.id;
const observe = await call('POST', `/api/kit/host/sessions/${sid}/observe`, {});
if (u.observer) {
  if (observe.status === 200) ok(observe.json.join.role === 'observer' && observe.json.join.conference.toolbar.includes('hangup') && !observe.json.join.conference.toolbar.includes('microphone') && observe.json.join.observerVisible === true, 'observer joins with the ghost toolbar (demo: visible)');
  else ok(observe.status === 503 && observe.json?.error === 'demo_unavailable', `observe answered ${observe.status} ${observe.json?.error} (demo endpoint not reachable)`);
} else {
  ok(observe.status === 404, 'no silent observer for this use case');
}
const hook = await call('POST', '/api/kit/host/webhook-test');
ok(hook.status === 200 && hook.json?.event?.type === 'test', 'signed test webhook received');
ok((await call('POST', '/api/webhooks/meethour', { event_type: 'join_meeting' }, { 'X-Signature': 'bad' })).status === 401, 'unsigned webhook refused');

// Join: a demo meeting, or a clean "demo unavailable" while the portal endpoint is not deployed.
const join = await call('POST', `/api/kit/bookings/${bid}/join`, null, tokenHeader);
if (join.status === 200) {
  ok(typeof join.json.join.jwt === 'string' && join.json.join.meetingId && join.json.join.conference?.toolbar?.length && join.json.join.role === 'guest', `guest joined ${join.json.join.meetingId}`);
  // Tokens by role: a guest (booking token) is a participant, the host (host code) a moderator, in the same meeting.
  ok(isModerator(join.json.join.jwt) === false, 'the guest token is a participant (context.user.moderator false)');
  const host = await call('POST', `/api/kit/host/sessions/${booking.json?.session?.id}/join`, {});
  ok(host.status === 200 && host.json?.join?.role === 'host' && isModerator(host.json.join.jwt) === true, 'the host token is a moderator (context.user.moderator true)');
  ok(host.json?.join?.meetingId === join.json.join.meetingId, 'host and guest join the same meeting');
  if (u.observer && observe.status === 200) ok(isModerator(observe.json.join.jwt) === (observe.json.join.observerVisible ? false : true), 'the observer token: a visible guest in demo, a hidden moderator in live mode');
} else {
  ok(join.status === 503 && join.json?.error === 'demo_unavailable', `join answered ${join.status} ${join.json?.error} (demo endpoint not reachable)`);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
