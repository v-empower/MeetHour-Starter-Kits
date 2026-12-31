// The kit API as the pages and the mobile apps call it (server/utils/router.ts, behind server/api/kit/[...path].ts):
// answers and status codes, host sign-in (cookie and X-Host-Code), tokens by role, errors in the contract's shape.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleKit, HOST_COOKIE, type KitRequest } from '../../server/utils/router';
import { catalog } from '../../server/utils/kit';
import { calls, cleanup, demoAnswer, fakeMeetHour, fresh, live, moderatorOf, nextWeekday } from './helpers';

let cookie = '';

async function call(method: string, path: string, o: { body?: Record<string, unknown>; headers?: Record<string, string>; query?: string; noCookie?: boolean } = {}) {
  const req: KitRequest = {
    method, path, query: new URLSearchParams(o.query ?? ''), headers: o.headers ?? {}, cookies: !o.noCookie && cookie ? { [HOST_COOKIE]: cookie } : {},
    body: o.body ?? {}, origin: 'http://localhost:3000', selfUrl: 'http://127.0.0.1:9', secure: false,
  };
  const answer = await handleKit(req);
  const set = answer.cookies?.find((c) => c.name === HOST_COOKIE);
  if (set) cookie = set.maxAge > 0 ? set.value : '';
  return { status: answer.status, json: answer.body as any, cookies: answer.cookies };
}

beforeEach(() => {
  fresh();
  cookie = '';
  fakeMeetHour({ 'demo/token': demoAnswer });
});
afterEach(cleanup);

describe('public routes', () => {
  it('health and config', async () => {
    const health = await call('GET', '/health');
    expect(health.json).toEqual({ ok: true, mode: 'demo', theme: 'clinic', useCase: 'telehealth', version: catalog().version });
    const config = await call('GET', '/config');
    expect(config.json).toMatchObject({ mode: 'demo', appName: 'Clinic', hostCodeHint: 'demo', brand: null, conference: { domain: 'meethour.io' }, payments: null });
    expect(config.json.theme.photoUrl).toBe('http://localhost:3000/themes/clinic.jpg');
    expect(config.json.useCase.key).toBe('telehealth');
  });

  it('my-brand: config carries the brand as used', async () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Acme Health', KIT_BRAND_PRIMARY: '#1f6feb', KIT_BRAND_ACCENT: '#f59e0b' });
    const config = await call('GET', '/config');
    expect(config.json.appName).toBe('Acme Health');
    expect(config.json.brand).toMatchObject({ name: 'Acme Health', logo: null, colors: { primary: '#1f6feb', accent: '#f59e0b' } });
  });

  it('answers 404 in the contract shape for unknown routes, and validation errors as 422', async () => {
    expect(await call('GET', '/nope')).toMatchObject({ status: 404, json: { error: 'not_found' } });
    expect(await call('GET', '/slots', { query: 'date=tomorrow' })).toMatchObject({ status: 422, json: { error: 'invalid_date' } });
    expect(await call('POST', '/bookings', { body: { name: '', email: 'x' } })).toMatchObject({ status: 422, json: { error: 'invalid' } });
  });

  it('books a slot (201, the token only once), refuses the same slot, protects the booking with its token', async () => {
    const day = nextWeekday();
    const slot = (await call('GET', '/slots', { query: `date=${day}` })).json.slots.find((s: any) => s.available);
    const booked = await call('POST', '/bookings', { body: { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt } });
    expect(booked.status).toBe(201);
    expect(booked.json.guestToken.length).toBeGreaterThanOrEqual(43);
    expect(booked.json.booking).not.toHaveProperty('tokenHash');
    expect((await call('POST', '/bookings', { body: { name: 'Sam', email: 'sam@example.com', startsAt: slot.startsAt } })).status).toBe(409);
    const id = booked.json.booking.id;
    expect((await call('GET', `/bookings/${id}`, { headers: { 'x-booking-token': 'wrong' } })).status).toBe(404);
    expect((await call('GET', `/bookings/${id}`, { headers: { 'x-booking-token': booked.json.guestToken } })).json.booking.id).toBe(id);
    expect((await call('GET', `/bookings/${id}`, { query: `token=${booked.json.guestToken}` })).status).toBe(200);
  });
});

describe('host sign-in and tokens by role', () => {
  it('needs the host code: cookie from /host/login (httpOnly, SameSite=Lax) or X-Host-Code', async () => {
    expect((await call('GET', '/host/overview')).status).toBe(401);
    expect((await call('POST', '/host/login', { body: { code: 'wrong' } })).json).toMatchObject({ error: 'host_auth' });
    const login = await call('POST', '/host/login', { body: { code: 'demo' } });
    expect(login.cookies?.[0]).toMatchObject({ name: 'kit_host', httpOnly: true, sameSite: 'lax', path: '/' });
    expect(login.cookies?.[0]?.value).not.toBe('demo');
    expect((await call('GET', '/host/overview')).status).toBe(200);
    expect((await call('GET', '/host/overview', { noCookie: true, headers: { 'x-host-code': 'demo' } })).status).toBe(200);
    await call('POST', '/host/logout');
    expect((await call('GET', '/host/overview')).status).toBe(401);
  });

  it('live mode needs HOST_ACCESS_CODE: no host code at all is never accepted', async () => {
    live();
    expect((await call('POST', '/host/login', { body: { code: '' } })).status).toBe(401);
    expect((await call('POST', '/host/login', { body: { code: 'demo' } })).status).toBe(401);
    process.env.HOST_ACCESS_CODE = 'front-desk-42';
    expect((await call('POST', '/host/login', { body: { code: 'front-desk-42' } })).status).toBe(200);
  });

  it('a guest is a participant, the host a moderator, in the same meeting; no host token without the code', async () => {
    const slot = (await call('GET', '/slots', { query: `date=${nextWeekday()}` })).json.slots.find((s: any) => s.available);
    const { json } = await call('POST', '/bookings', { body: { name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt } });
    const headers = { 'x-booking-token': json.guestToken };
    expect((await call('POST', `/host/sessions/${json.session.id}/join`)).status).toBe(401);
    await call('POST', `/bookings/${json.booking.id}/checkin`, { headers });
    expect((await call('POST', `/bookings/${json.booking.id}/join`, { headers })).json).toMatchObject({ error: 'not_admitted' });
    await call('POST', '/host/login', { body: { code: 'demo' } });
    await call('POST', `/host/bookings/${json.booking.id}/admit`);
    const guest = await call('POST', `/bookings/${json.booking.id}/join`, { headers, body: { role: 'host', is_host: 1 } });
    expect(guest.json.join.role).toBe('guest');
    expect(moderatorOf(guest.json.join.jwt)).toBe(false);
    const host = await call('POST', `/host/sessions/${json.session.id}/join`);
    expect(host.json.join.role).toBe('host');
    expect(moderatorOf(host.json.join.jwt)).toBe(true);
    expect(host.json.join.meetingId).toBe(guest.json.join.meetingId);
    expect(guest.json.join.joinUrl).toBe(`https://meethour.io/${guest.json.join.meetingId}?pcode=pass1234&mt=${guest.json.join.jwt}`);
    expect(calls.filter((c) => c.url.includes('demo/token')).map((c) => c.body.role)).toEqual(['guest', 'host']);
  });

  it('the observer (quality review): host code only; demo: a visible guest with the ghost toolbar', async () => {
    process.env.KIT_USE_CASE = 'quality-review';
    const slot = (await call('GET', '/slots', { query: `date=${nextWeekday()}` })).json.slots.find((s: any) => s.available);
    const { json } = await call('POST', '/bookings', { body: { name: 'Ada', email: 'ada@example.com', startsAt: slot.startsAt } });
    expect((await call('POST', `/host/sessions/${json.session.id}/observe`)).status).toBe(401);
    await call('POST', '/host/login', { body: { code: 'demo' } });
    const observe = await call('POST', `/host/sessions/${json.session.id}/observe`);
    expect(observe.json.join).toMatchObject({ role: 'observer', observerVisible: true });
    expect(moderatorOf(observe.json.join.jwt)).toBe(false);
    expect(observe.json.join.conference.toolbar).not.toContain('microphone');
  });

  it('the test webhook is signed and recorded (the server checks it itself when it cannot reach its own port)', async () => {
    await call('POST', '/host/login', { body: { code: 'demo' } });
    const hook = await call('POST', '/host/webhook-test');
    expect(hook.status).toBe(200);
    expect(hook.json.event).toMatchObject({ type: 'test', verified: true });
    expect((await call('GET', '/host/overview')).json.events[0].type).toBe('test');
  });
});

describe('errors from Meet Hour', () => {
  it('demo: an unreachable demo service is 503 demo_unavailable', async () => {
    fakeMeetHour({ 'demo/token': { success: false, reason: 'unavailable', httpStatus: 503 } });
    await call('POST', '/host/login', { body: { code: 'demo' } });
    const sessionId = (await call('GET', '/host/overview')).json.upcoming[0].session.id;
    expect(await call('POST', `/host/sessions/${sessionId}/join`)).toMatchObject({ status: 503, json: { error: 'demo_unavailable' } });
  });

  it('live: a missing plan feature (403, code 1181) is 402 plan_required with the plan', async () => {
    live();
    process.env.HOST_ACCESS_CODE = 'code';
    process.env.KIT_USE_CASE = 'webinar';
    fakeMeetHour({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'webinar/schedule': { success: false, code: 1181, message: 'Upgrade', httpStatus: 403 } });
    const r = await call('POST', '/host/sessions', { headers: { 'x-host-code': 'code' }, body: { title: 'Town hall', startsAt: new Date(Date.now() + 86_400_000).toISOString(), durationMin: 60, capacity: 100 } });
    expect(r).toMatchObject({ status: 402, json: { error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' } });
  });
});
