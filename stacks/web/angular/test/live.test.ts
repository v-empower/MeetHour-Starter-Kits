import { describe, expect, it, vi } from 'vitest';
import { calls, fakeFetch, liveMode, nextWeekday, startApi } from './helpers';
import * as kit from '../src/server/service';
import * as mh from '../src/server/meethour';
import { useCase } from '../src/server/kit';

const account = { 'oauth/token': { access_token: 'at', expires_in: 3600 } };

describe('live mode (Meet Hour API v1.2, HTTP client faked)', () => {
  it('schedules the meeting with the use case options and sends ui_config to Generate JWT', async () => {
    liveMode();
    fakeFetch({ ...account, 'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR1', passcode: 'pw' } }, getjwt: { success: true, jwt: 'live-jwt' } });
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const { booking } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    const token = calls.find((c) => c.url.endsWith('/oauth/token'))!;
    expect(token.body).toMatchObject({ grant_type: 'password', client_id: 'id', client_secret: 'secret', username: 'owner@example.com', password: 'pw' });
    const schedule = calls.find((c) => c.url.includes('schedulemeeting'))!;
    expect(schedule.headers['Authorization']).toBe('Bearer at');
    expect(schedule.body.options).toEqual(useCase().conference.meeting_options);
    expect(schedule.body).toMatchObject({ meeting_name: 'Telehealth', timezone: 'UTC', duration_hr: 0, duration_min: 30, is_show_portal: 0, send_calendar_invite: 0 });
    expect(schedule.body.meeting_date).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    expect(schedule.body.meeting_time).toMatch(/^\d{2}:\d{2}$/);
    expect(['AM', 'PM']).toContain(schedule.body.meeting_meridiem);
    expect(schedule.body.attend).toBeUndefined();
    expect(schedule.body.ghost_owner).toBeUndefined();
    const host = await kit.hostJoin(booking.sessionId);
    expect(host.join).toMatchObject({ jwt: 'live-jwt', meetingId: 'MHR1', passcode: 'pw', demo: false, role: 'host' });
    const jwtBody = calls.find((c) => c.url.includes('getjwt'))!.body;
    expect(jwtBody).toMatchObject({ meeting_id: 'MHR1', is_host: 1, app_user_id: 'host', role: 'moderator' });
    expect(jwtBody.contact_id).toBeUndefined();
    expect(host.join.joinUrl).toBe('https://meethour.io/MHR1?pcode=pw&mt=live-jwt');
    expect(jwtBody.ui_config.TOOLBAR_BUTTONS).toEqual(useCase().conference.toolbar);
    expect(jwtBody.ui_config.applyMeetingSettings).toBe('true');
    expect(jwtBody.config).toBeUndefined(); // the account's Config Settings apply
    expect(calls.filter((c) => c.url.endsWith('/oauth/token'))).toHaveLength(1); // the access token is kept
  });

  it('joins people as app users: no contact is created, and a guest is always a participant', async () => {
    liveMode();
    process.env['KIT_USE_CASE'] = 'booking';
    fakeFetch({ ...account, 'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR2', passcode: 'pw' } }, getjwt: { success: true, jwt: 'guest-jwt' } });
    const slot = kit.slots(nextWeekday()).slots.find((x) => x.available)!;
    const { booking, guestToken } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot.startsAt });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.parse(slot.startsAt) - 5 * 60_000));
    const { join } = await kit.join(booking.id, guestToken);
    vi.useRealTimers();
    const body = calls.find((c) => c.url.includes('getjwt'))!.body;
    expect(body).toMatchObject({ meeting_id: 'MHR2', app_user_id: `guest-${booking.id}`, app_user_name: 'Priya Nair', app_user_email: 'priya@example.com', is_host: 0, role: 'participant' });
    expect(body.contact_id).toBeUndefined();
    expect(join.role).toBe('guest');
    expect(calls.some((c) => c.url.includes('addcontact'))).toBe(false);
    expect(kit.join.length).toBe(2); // id and role come from the booking, never from the request
  });

  it('keeps the access token until it expires', async () => {
    liveMode();
    fakeFetch({ 'oauth/token': { access_token: 'short', expires_in: 30 } });
    expect(await mh.accessToken()).toBe('short');
    expect(await mh.accessToken()).toBe('short');
    expect(calls).toHaveLength(2); // a token that expires within a minute is asked for again
  });

  it('gives schedule parts in the kit time zone', () => {
    expect(mh.scheduleParts(new Date('2026-12-30T15:05:00Z'), 'UTC')).toEqual({ meeting_date: '30-12-2026', meeting_time: '03:05', meeting_meridiem: 'PM' });
    expect(mh.scheduleParts(new Date('2026-12-30T00:30:00Z'), 'UTC')).toEqual({ meeting_date: '30-12-2026', meeting_time: '12:30', meeting_meridiem: 'AM' });
    expect(mh.scheduleParts(new Date('2026-12-30T15:05:00Z'), 'Asia/Kolkata').meeting_time).toBe('08:35');
  });

  it('schedules webinars, registers people and joins them with webinar tokens', async () => {
    liveMode();
    process.env['KIT_USE_CASE'] = 'webinar';
    fakeFetch({ ...account, 'webinar/schedule': { success: true, room: 'WEB1' }, 'webinar/registrants/create': { success: true }, 'webinar/token': (b: any) => ({ success: true, jwt: `w-${b.role}` }) });
    const { session } = await kit.createSession({ title: 'Launch', startsAt: new Date(Date.now() + 3_600_000).toISOString(), durationMin: 60, capacity: 100 });
    expect(calls.find((c) => c.url.includes('webinar/schedule'))!.body).toMatchObject({ title: 'Launch', topic: 'Launch', timezone: 'UTC' });
    expect(calls.find((c) => c.url.includes('webinar/schedule'))!.body.startAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    const r = await kit.createBooking({ name: 'Ada Lovelace King', email: 'ada@example.com', sessionId: session.id });
    expect(calls.find((c) => c.url.includes('registrants/create'))!.body).toEqual({ meeting_id: 'WEB1', first_name: 'Ada', last_name: 'Lovelace King', email: 'ada@example.com' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.parse(session.startsAt) - 60_000));
    const guest = await kit.join(r.booking.id, r.guestToken);
    vi.useRealTimers();
    expect(guest.join.jwt).toBe('w-visitor');
    expect(calls.find((c) => c.url.includes('webinar/token'))!.body).toMatchObject({ room: 'WEB1', role: 'visitor', name: 'Ada Lovelace King', user_id: `guest-${r.booking.id}` });
    expect((await kit.hostJoin(session.id)).join.jwt).toBe('w-moderator');
  });

  it('reads contacts and recordings from Meet Hour', async () => {
    liveMode();
    fakeFetch({ ...account, 'customer/contacts': { success: true, contacts: [{ id: 7, first_name: 'Ada', last_name: 'King', email: 'ada@example.com' }] },
      videorecordinglist: { success: true, meeting_recordings: [{ recording_name: 'Visit', recording_date: '2026-12-30', duration: '00:20:00', meeting_id: 'MHR1' }] } });
    expect(await kit.hostContacts()).toEqual({ contacts: [{ id: '7', name: 'Ada King', email: 'ada@example.com' }] });
    expect(await kit.hostRecordings()).toEqual({ recordings: [{ name: 'Visit', date: '2026-12-30', duration: '00:20:00', meetingId: 'MHR1' }] });
    expect(calls.find((c) => c.url.includes('customer/contacts'))!.body).toEqual({ limit: 50, page: 1 });
    expect(calls.find((c) => c.url.includes('videorecordinglist'))!.body).toEqual({ limit: 20, page: 1 });
  });

  it('answers Meet Hour errors with 502 meethour, and 403 code 1181 with 402 plan_required', async () => {
    liveMode();
    const api = await startApi();
    try {
      fakeFetch({ ...account, 'customer/contacts': { success: false, message: 'Server trouble', code: 500, status: 500 } });
      let r = await api.call('GET', '/api/kit/host/contacts', undefined, { 'X-Host-Code': 'live-code' });
      expect(r.status).toBe(401); // live mode needs HOST_ACCESS_CODE
      process.env['HOST_ACCESS_CODE'] = 'live-code';
      r = await api.call('GET', '/api/kit/host/contacts', undefined, { 'X-Host-Code': 'live-code' });
      expect(r.status).toBe(502);
      expect(r.json).toMatchObject({ error: 'meethour', message: 'Server trouble' });
      process.env['KIT_USE_CASE'] = 'town-hall';
      fakeFetch({ ...account, 'webinar/schedule': { success: false, message: 'Upgrade', code: 1181, status: 403 } });
      r = await api.call('POST', '/api/kit/host/sessions', { title: 'All hands', startsAt: new Date(Date.now() + 86_400_000).toISOString() }, { 'X-Host-Code': 'live-code' });
      expect(r.status).toBe(402);
      expect(r.json).toEqual({ error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' });
    } finally {
      await api.close();
    }
  });

  it('answers demo token failures with 503 demo_unavailable', async () => {
    const api = await startApi();
    try {
      mh.setFetch((async () => new Response('gone', { status: 404 })) as typeof fetch);
      const session = kit.overview().upcoming[0].session;
      const r = await api.call('POST', `/api/kit/host/sessions/${session.id}/join`, {}, { 'X-Host-Code': 'demo' });
      expect(r.status).toBe(503);
      expect(r.json).toEqual({ error: 'demo_unavailable', message: 'Demo meetings are not available right now.', code: 'unavailable' });
    } finally {
      await api.close();
    }
  });
});
