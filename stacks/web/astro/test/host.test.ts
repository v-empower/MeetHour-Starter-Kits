// Host endpoints (contract › Host endpoints): sign-in (cookie or X-Host-Code), overview, admit, contacts, recordings,
// the webhook test, and the webhook receivers with their signature checks.
import { describe, expect, it } from 'vitest';
import { sign } from '../src/lib/server/meethour';
import { api, asHost, book, http, LIVE, reset, useKit } from './helpers';

useKit();

describe('host sign-in', () => {
  it('sets an httpOnly, SameSite=Lax cookie that is a hash of the code', async () => {
    expect((await api('GET', '/api/kit/host/overview')).status).toBe(401);
    const wrong = await api('POST', '/api/kit/host/login', { code: 'nope' });
    expect([wrong.status, wrong.json.error]).toEqual([401, 'host_auth']);
    const ok = await api('POST', '/api/kit/host/login', { code: 'demo' });
    expect(ok.json).toEqual({ ok: true });
    const cookie = ok.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^kit_host=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=43200$/);
    expect(cookie).not.toContain('demo');
    const value = cookie.split(';')[0];
    expect((await api('GET', '/api/kit/host/overview', undefined, { Cookie: value })).status).toBe(200);
    expect((await api('GET', '/api/kit/host/overview', undefined, { Cookie: 'kit_host=forged' })).status).toBe(401);
    expect((await api('POST', '/api/kit/host/logout', {})).headers.get('set-cookie')).toMatch(/^kit_host=; .*Max-Age=0/);
  });
  it('marks the cookie Secure with an https KIT_PUBLIC_URL', async () => {
    reset({ KIT_PUBLIC_URL: 'https://kit.example.com' });
    expect((await api('POST', '/api/kit/host/login', { code: 'demo' })).headers.get('set-cookie')).toContain('; Secure');
  });
  it('takes the host code as X-Host-Code (mobile) and HOST_ACCESS_CODE over the demo code', async () => {
    expect((await api('GET', '/api/kit/host/overview', undefined, asHost())).status).toBe(200);
    reset({ HOST_ACCESS_CODE: 'secret-code' });
    expect((await api('GET', '/api/kit/host/overview', undefined, asHost())).status).toBe(401);
    expect((await api('GET', '/api/kit/host/overview', undefined, asHost('secret-code'))).status).toBe(200);
  });
  it('limits sign-in tries to 30 a minute per address', async () => {
    const { handleKitApi } = await import('../src/lib/server/api');
    const login = () => handleKitApi(new Request('http://localhost/api/kit/host/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"code":"x"}' }), 'host/login', () => '10.0.0.9');
    for (let i = 0; i < 30; i++) expect((await login()).status).toBe(401);
    expect((await login()).status).toBe(429);
  });
});

describe('host dashboard', () => {
  it('shows who is waiting and the upcoming sessions with their bookings (demo sample data)', async () => {
    const o = (await api('GET', '/api/kit/host/overview', undefined, asHost())).json;
    expect(o.mode).toBe('demo');
    expect(o.waiting).toHaveLength(1);
    expect(o.waiting[0].booking).toMatchObject({ name: 'Jordan Reyes', status: 'waiting' });
    expect(o.upcoming.length).toBeGreaterThanOrEqual(2);
    expect(o.upcoming[0].bookings[0].tokenHash).toBeUndefined();
    expect(o.events).toEqual([]);
    expect(o.orders).toEqual([]);
  });
  it('admits a guest; an unknown booking is not found', async () => {
    const { booking } = await book();
    expect((await api('POST', `/api/kit/host/bookings/${booking.id}/admit`, {}, asHost())).json.booking.status).toBe('admitted');
    expect((await api('POST', '/api/kit/host/bookings/b_nope/admit', {}, asHost())).status).toBe(404);
    expect((await api('POST', '/api/kit/host/sessions/s_nope/join', {}, asHost())).status).toBe(404);
  });
  it('shows sample contacts and no recordings in demo mode; Meet Hour\'s in live mode', async () => {
    expect((await api('GET', '/api/kit/host/contacts', undefined, asHost())).json.contacts).toHaveLength(6);
    expect((await api('GET', '/api/kit/host/recordings', undefined, asHost())).json.recordings).toEqual([]);
    reset(LIVE);
    expect((await api('GET', '/api/kit/host/contacts', undefined, asHost('host-code'))).json.contacts).toEqual([{ id: '7', name: 'Ada Lovelace', email: 'ada@example.com' }]);
    expect(http.to('/customer/contacts')[0].body).toEqual({ limit: 50, page: 1 });
    expect((await api('GET', '/api/kit/host/recordings', undefined, asHost('host-code'))).json.recordings).toEqual([{ name: 'Visit', date: '2026-12-30', duration: '00:20:00', meetingId: 'MHR1' }]);
    expect(http.to('/customer/videorecordinglist')[0].body).toEqual({ limit: 20, page: 1 });
  });
  it('the webhook test signs a sample event and the receiver records it', async () => {
    const r = await api('POST', '/api/kit/host/webhook-test', {}, asHost());
    expect(r.status).toBe(200);
    expect(r.json.event).toMatchObject({ type: 'test', meetingId: 'TEST', verified: true });
    expect((await api('GET', '/api/kit/host/overview', undefined, asHost())).json.events[0].type).toBe('test');
  });
  it('answers JSON 404 for unknown kit routes', async () => {
    expect((await api('GET', '/api/kit/nope')).json).toEqual({ error: 'not_found', message: 'No such kit API route.' });
    expect((await api('GET', '/api/kit/host/nope', undefined, asHost())).status).toBe(404);
  });
});

describe('Meet Hour webhook receiver', () => {
  const body = (type: string, meetingId: string) => JSON.stringify({ event_type: type, event_id: 'e_1', timestamp: 1, data: { meeting_id: meetingId } });
  it('refuses a missing or wrong X-Signature and stores nothing', async () => {
    expect((await api('POST', '/api/webhooks/meethour', body('test', 'X'))).status).toBe(401);
    expect((await api('POST', '/api/webhooks/meethour', body('test', 'X'), { 'X-Signature': 'bad' })).status).toBe(401);
    expect((await api('POST', '/api/webhooks/meethour', body('test', 'X'), { 'X-Signature': sign(body('test', 'X'), 'other') })).status).toBe(401);
    expect((await api('GET', '/api/kit/host/overview', undefined, asHost())).json.events).toEqual([]);
  });
  it('records a signed event; join_meeting marks the session live', async () => {
    reset({ KIT_USE_CASE: 'booking' });
    const { booking, guestToken, session } = await book();
    const join = (await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, { 'X-Booking-Token': guestToken })).json.join;
    const raw = body('join_meeting', join.meetingId);
    const r = await api('POST', '/api/webhooks/meethour', raw, { 'X-Signature': sign(raw, 'demo-secret') });
    expect([r.status, r.json]).toEqual([200, { ok: true }]);
    const o = (await api('GET', '/api/kit/host/overview', undefined, asHost())).json;
    expect(o.events[0]).toMatchObject({ id: 'e_1', type: 'join_meeting', meetingId: join.meetingId, verified: true });
    expect(o.upcoming.find((u: any) => u.session.id === session.id).session.status).toBe('live');
  });
  it('uses MEETHOUR_WEBHOOK_SECRET in live mode', async () => {
    reset(LIVE);
    const raw = body('test', 'X');
    expect((await api('POST', '/api/webhooks/meethour', raw, { 'X-Signature': sign(raw, 'demo-secret') })).status).toBe(401);
    expect((await api('POST', '/api/webhooks/meethour', raw, { 'X-Signature': sign(raw, 'whsec').toUpperCase() })).status).toBe(200);
  });
});
