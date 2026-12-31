// Tokens by role (contract "Tokens by role"), over the kit API routes: the host code gives a moderator token, a booking
// token a participant token, the observer a visible guest (demo) or a hidden moderator (live); host and guests of a
// session join the same meeting; no host or observer token without the host code.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calls, cleanup, demoAnswer, fakeMeetHour, isModerator, jar, liveMode, nextWeekday, request, setup } from './helpers';

beforeEach(() => setup());
afterEach(cleanup);

/** Book the use case's way over the API; answers the booking, its session and the guest's token header. */
async function book(useCase: string, sessionId?: string) {
  process.env.KIT_USE_CASE = useCase;
  const config = (await request('GET', '/api/kit/config')).json;
  const flow = config.useCase.flow;
  let body: Record<string, unknown> = { name: 'Priya Nair', email: 'priya@example.com' };
  if (flow === 'one_to_one') body.startsAt = (await request('GET', `/api/kit/slots?date=${nextWeekday()}`)).json.slots.find((s: any) => s.available).startsAt;
  if (flow === 'group' || flow === 'webinar') body.sessionId = sessionId ?? (await request('GET', '/api/kit/sessions')).json.sessions[0].id;
  if (flow === 'queue') body = { name: 'Priya Nair' };
  const r = await request('POST', '/api/kit/bookings', { body });
  expect(r.status, useCase).toBe(201);
  const headers = { 'X-Booking-Token': r.json.guestToken };
  if (config.payments?.mode === 'booking') await request('POST', `/api/kit/bookings/${r.json.booking.id}/pay`, { headers, body: {} });
  return { ...r.json, headers, useCase: config.useCase };
}

describe('demo mode (the portal demo token)', () => {
  for (const useCase of ['telehealth', 'booking', 'classroom', 'webinar', 'support', 'paid-sessions', 'live-shopping', 'quality-review']) {
    it(`${useCase}: the guest is a participant, the host a moderator, in the same meeting`, async () => {
      fakeMeetHour({ 'demo/token': demoAnswer });
      const { booking, session, headers, useCase: u } = await book(useCase);
      const cookies = jar();
      // No host token without the host code.
      expect((await request('POST', `/api/kit/host/sessions/${session.id}/join`, { body: {} })).status).toBe(401);
      await request('POST', '/api/kit/host/login', { body: { code: 'demo' }, cookies });
      if (u.admit) {
        await request('POST', `/api/kit/bookings/${booking.id}/checkin`, { headers });
        await request('POST', `/api/kit/host/bookings/${booking.id}/admit`, { cookies });
      }
      const guest = await request('POST', `/api/kit/bookings/${booking.id}/join`, { headers });
      expect(guest.status, JSON.stringify(guest.json)).toBe(200);
      expect(guest.json.join.role).toBe('guest');
      expect(isModerator(guest.json.join.jwt)).toBe(false);
      const host = await request('POST', `/api/kit/host/sessions/${session.id}/join`, { cookies, body: {} });
      expect(host.json.join.role).toBe('host');
      expect(isModerator(host.json.join.jwt)).toBe(true);
      expect(host.json.join.meetingId).toBe(guest.json.join.meetingId);
      // The role sent to the demo service comes from the kit's records, not the request.
      expect(calls.filter((c) => c.url.includes('demo/token')).map((c) => c.body.role)).toEqual(['guest', 'host']);
      const observe = await request('POST', `/api/kit/host/sessions/${session.id}/observe`, { cookies, body: {} });
      if (u.observer) {
        expect(observe.json.join).toMatchObject({ role: 'observer', observerVisible: true });
        expect(isModerator(observe.json.join.jwt)).toBe(false);
        expect(observe.json.join.meetingId).toBe(guest.json.join.meetingId);
        expect((await request('POST', `/api/kit/host/sessions/${session.id}/observe`, { body: {} })).status).toBe(401);
      } else {
        expect(observe.status).toBe(404);
      }
    });
  }

  it('a guest body cannot ask for the host role', async () => {
    fakeMeetHour({ 'demo/token': demoAnswer });
    const { booking, headers } = await book('booking');
    const r = await request('POST', `/api/kit/bookings/${booking.id}/join`, { headers, body: { role: 'host', is_host: 1, userId: 'host' } });
    expect(isModerator(r.json.join.jwt)).toBe(false);
  });
});

describe('live mode (Generate JWT for app users)', () => {
  const answers = {
    'oauth/token': { access_token: 'at', expires_in: 3600 },
    'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHL1', passcode: 'pw' } },
    getjwt: (b: any) => ({ success: true, jwt: `jwt-${b.role}-${b.app_user_id}` }),
    'webinar/schedule': { success: true, room: 'WEBL1' },
    'webinar/registrants/create': { success: true },
    'webinar/token': (b: any) => ({ success: true, jwt: `web-${b.role}-${b.user_id}` }),
  };
  const host = { 'X-Host-Code': 'live-code' };

  it('host: moderator with is_host 1; guest: participant with is_host 0 and the booking id; same meeting', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'interviews';
    fakeMeetHour(answers);
    const { booking, session, headers } = await book('interviews');
    await request('POST', `/api/kit/bookings/${booking.id}/checkin`, { headers });
    await request('POST', `/api/kit/host/bookings/${booking.id}/admit`, { headers: host });
    const guest = (await request('POST', `/api/kit/bookings/${booking.id}/join`, { headers })).json.join;
    const h = (await request('POST', `/api/kit/host/sessions/${session.id}/join`, { headers: host, body: { name: 'Hiring manager' } })).json.join;
    const bodies = calls.filter((c) => c.url.includes('getjwt')).map((c) => c.body);
    expect(bodies[0]).toMatchObject({ meeting_id: 'MHL1', app_user_id: `guest-${booking.id}`, is_host: 0, role: 'participant' });
    expect(bodies[1]).toMatchObject({ meeting_id: 'MHL1', app_user_id: 'host', app_user_name: 'Hiring manager', is_host: 1, role: 'moderator' });
    expect([guest.jwt, h.jwt]).toEqual([`jwt-participant-guest-${booking.id}`, 'jwt-moderator-host']);
    expect(guest.meetingId).toBe(h.meetingId);
    expect(calls.filter((c) => c.url.includes('schedulemeeting'))).toHaveLength(1);
  });

  it('webinar: the host gets the moderator role, registrants the visitor role', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'webinar';
    fakeMeetHour(answers);
    // Live mode has no sample data: the host schedules the webinar (in 5 minutes: inside the join window).
    const created = await request('POST', '/api/kit/host/sessions', { headers: host, body: { title: 'Launch', startsAt: new Date(Date.now() + 300_000).toISOString() } });
    expect(created.status).toBe(201);
    const { booking, session, headers } = await book('webinar', created.json.session.id);
    expect(calls.find((c) => c.url.includes('registrants/create'))!.body).toMatchObject({ meeting_id: 'WEBL1', email: 'priya@example.com' });
    const guest = (await request('POST', `/api/kit/bookings/${booking.id}/join`, { headers })).json;
    expect(guest.join.jwt).toBe(`web-visitor-guest-${booking.id}`);
    expect((await request('POST', `/api/kit/host/sessions/${session.id}/join`, { headers: host, body: {} })).json.join.jwt).toBe('web-moderator-host');
  });

  it('observer: a moderator token for the account e-mail in a ghost_owner meeting, only with the host code', async () => {
    liveMode();
    fakeMeetHour(answers);
    const { session } = await book('quality-review');
    expect((await request('POST', `/api/kit/host/sessions/${session.id}/observe`, { body: {} })).status).toBe(401);
    const o = (await request('POST', `/api/kit/host/sessions/${session.id}/observe`, { headers: host, body: { name: 'QA lead' } })).json.join;
    expect(o).toMatchObject({ role: 'observer', observerVisible: false, jwt: 'jwt-moderator-observer' });
    expect(calls.find((c) => c.url.includes('schedulemeeting'))!.body.ghost_owner).toBe(1);
    expect(calls.find((c) => c.url.includes('getjwt'))!.body).toMatchObject({ app_user_email: 'owner@example.com', role: 'moderator' });
  });
});
