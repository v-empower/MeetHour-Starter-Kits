#!/usr/bin/env node
// Smoke test for a running kit (any web stack): health, config, every page, the booking flow of its use case, the host
// dashboard (sign in, overview, admit, Meeting settings), the webhook path, and joining (a demo token answer or a
// clean demo_unavailable when the portal's demo endpoint is not reachable).
//   node scripts/smoke.mjs http://localhost:3000 [hostCode]
const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const hostCode = process.argv[3] || 'demo';
let failures = 0;
let cookie = '';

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
ok((await call('GET', `/api/kit/bookings/${bid}`, null, { 'X-Booking-Token': 'wrong' })).status === 404, 'a wrong booking token is refused');
ok((await call('GET', `/api/kit/bookings/${bid}`, null, tokenHeader)).status === 200, 'booking readable with its token');
for (const page of [`/visit/${bid}/waiting?t=${booking.json?.guestToken}`, `/visit/${bid}?t=${booking.json?.guestToken}`]) {
  ok((await call('GET', page, null, { Accept: 'text/html' })).status === 200, `page ${page.split('?')[0]}`);
}

// Host.
ok((await call('GET', '/api/kit/host/overview')).status === 401, 'host overview needs the host code');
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
const hook = await call('POST', '/api/kit/host/webhook-test');
ok(hook.status === 200 && hook.json?.event?.type === 'test', 'signed test webhook received');
ok((await call('POST', '/api/webhooks/meethour', { event_type: 'join_meeting' }, { 'X-Signature': 'bad' })).status === 401, 'unsigned webhook refused');

// Join: a demo meeting, or a clean "demo unavailable" while the portal endpoint is not deployed.
const join = await call('POST', `/api/kit/bookings/${bid}/join`, null, tokenHeader);
if (join.status === 200) {
  ok(join.json.join.jwt && join.json.join.meetingId && join.json.join.conference?.toolbar?.length, `guest joined ${join.json.join.meetingId}`);
} else {
  ok(join.status === 503 && join.json?.error === 'demo_unavailable', `join answered ${join.status} ${join.json?.error} (demo endpoint not reachable)`);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
