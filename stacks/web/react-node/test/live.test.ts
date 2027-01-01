import { describe, expect, it, vi } from 'vitest';
import { useCase } from '../server/lib/kit';
import * as kit from '../server/lib/service';
import { calls, fakeFetch, liveMode, nextWeekday, setupKit } from './helpers';

setupKit();
const body = (part: string) => calls.find((c) => c.url.includes(part))!.body;

describe('live mode: Meet Hour API calls (fake HTTP client)', () => {
  it('gets an access token once, schedules with the use case options and sends ui_config to Generate JWT', async () => {
    liveMode();
    fakeFetch({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR1', passcode: 'pw' } },
      getjwt: { success: true, jwt: 'live-jwt' },
    });
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const { booking } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    expect(body('oauth/token')).toMatchObject({ grant_type: 'password', client_id: 'id', client_secret: 'secret', username: 'owner@example.com', password: 'pw' });
    const schedule = body('schedulemeeting');
    expect(schedule).toMatchObject({ meeting_name: 'Telehealth', timezone: 'UTC', duration_hr: 0, duration_min: 30, is_show_portal: 0, send_calendar_invite: 0 });
    expect(schedule.options).toEqual(useCase().conference.meeting_options);
    expect(schedule.meeting_date).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    expect(schedule.meeting_time).toBe('09:00');
    expect(schedule.meeting_meridiem).toBe('AM');
    expect(schedule.attend).toBeUndefined();
    expect(schedule.ghost_owner).toBeUndefined();
    expect(calls.find((c) => c.url.includes('schedulemeeting'))!.headers.Authorization).toBe('Bearer at');
    const host = await kit.hostJoin(booking.sessionId);
    expect(host.join).toMatchObject({ jwt: 'live-jwt', role: 'host', demo: false, meetingId: 'MHR1', passcode: 'pw', joinUrl: 'https://meethour.io/MHR1?pcode=pw&mt=live-jwt' });
    const jwt = body('getjwt');
    expect(jwt).toMatchObject({ meeting_id: 'MHR1', is_host: 1, app_user_id: 'host', role: 'moderator', app_user_name: 'Clinician' });
    expect(jwt.contact_id).toBeUndefined();
    expect(jwt.ui_config.TOOLBAR_BUTTONS).toEqual(useCase().conference.toolbar);
    expect(jwt.ui_config.applyMeetingSettings).toBe('true');
    expect(jwt.config).toBeUndefined(); // the account's Config Settings apply
    expect(calls.filter((c) => c.url.includes('oauth/token'))).toHaveLength(1);
  });

  it('joins people as app users: no contact is created, and a guest is always a participant', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'booking';
    fakeFetch({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR2', passcode: 'pw' } },
      getjwt: { success: true, jwt: 'guest-jwt' },
    });
    const slot = kit.slots(nextWeekday()).slots.find((x) => x.available)!;
    const { booking, guestToken } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot.startsAt });
    vi.setSystemTime(new Date(Date.parse(slot.startsAt) - 5 * 60_000));
    const { join } = await kit.join(booking.id, guestToken);
    vi.useRealTimers();
    expect(body('getjwt')).toMatchObject({ meeting_id: 'MHR2', app_user_id: `guest-${booking.id}`, app_user_name: 'Priya Nair', app_user_email: 'priya@example.com', is_host: 0, role: 'participant' });
    expect(body('getjwt').contact_id).toBeUndefined();
    expect(join.role).toBe('guest');
    expect(calls.some((c) => c.url.includes('addcontact'))).toBe(false);
    // The guest join has no way to ask for another id or role: they come from the booking, never from the request.
    expect(kit.join.length).toBe(2);
  });

  it('schedules webinars, registers attendees and uses the webinar role tokens', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'webinar';
    fakeFetch({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'webinar/schedule': { success: true, room: 'WEB1' },
      'webinar/registrants/create': { success: true },
      'webinar/token': (b: any) => ({ success: true, jwt: `w-${b.role}` }),
    });
    const start = new Date(Date.now() + 86_400_000);
    start.setUTCHours(15, 0, 0, 0);
    const { session } = await kit.createSession({ title: 'Launch', startsAt: start.toISOString(), durationMin: 90 });
    expect(body('webinar/schedule')).toMatchObject({ title: 'Launch', topic: 'Launch', timezone: 'UTC', startAt: `${start.toISOString().slice(0, 10)} 15:00`, endAt: `${start.toISOString().slice(0, 10)} 16:30` });
    const r = await kit.createBooking({ name: 'Lena Maria Fischer', email: 'lena@example.com', sessionId: session.id });
    expect(body('registrants/create')).toEqual({ meeting_id: 'WEB1', first_name: 'Lena', last_name: 'Maria Fischer', email: 'lena@example.com' });
    vi.setSystemTime(new Date(start.getTime() - 60_000));
    const guest = await kit.join(r.booking.id, r.guestToken);
    vi.useRealTimers();
    expect(guest.join.jwt).toBe('w-visitor');
    expect(body('webinar/token')).toMatchObject({ room: 'WEB1', role: 'visitor', name: 'Lena Maria Fischer', email: 'lena@example.com', user_id: `guest-${r.booking.id}` });
    expect((await kit.hostJoin(session.id)).join.jwt).toBe('w-moderator');
  });

  it('schedules on Meet Hour at once when someone joins the queue (hasMeeting for the host dashboard)', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'support';
    fakeFetch({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHQ9', passcode: 'pw' } } });
    const r = await kit.createBooking({ name: 'Mateo García' });
    expect(calls.filter((c) => c.url.includes('schedulemeeting'))).toHaveLength(1);
    expect(r.session.hasMeeting).toBe(true);
    expect(kit.overview().upcoming.find((x) => x.session.id === r.session.id)!.session.hasMeeting).toBe(true);
  });

  it('reads contacts and recordings from the account', async () => {
    liveMode();
    fakeFetch({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'customer/contacts': { success: true, contacts: [{ id: 7, first_name: 'Ana', last_name: 'Lima', email: 'ana@example.com' }] },
      videorecordinglist: { success: true, meeting_recordings: [{ recording_name: 'Visit', recording_date: '2026-12-30', duration: '00:20:00', meeting_id: 'MHR1' }] },
    });
    expect(await kit.hostContacts()).toEqual({ contacts: [{ id: '7', name: 'Ana Lima', email: 'ana@example.com' }] });
    expect(body('customer/contacts')).toEqual({ limit: 50, page: 1 });
    expect(await kit.hostRecordings()).toEqual({ recordings: [{ name: 'Visit', date: '2026-12-30', duration: '00:20:00', meetingId: 'MHR1' }] });
    expect(body('videorecordinglist')).toEqual({ limit: 20, page: 1 });
  });

  it('silent observer: schedules with ghost_owner and issues a moderator token for the owner e-mail', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'quality-review';
    fakeFetch({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR3', passcode: 'pw' } },
      getjwt: { success: true, jwt: 'ghost-jwt' },
    });
    const slot = kit.slots(nextWeekday()).slots[0];
    const { booking } = await kit.createBooking({ name: 'Sam Okafor', email: 'sam@example.com', startsAt: slot.startsAt });
    expect(body('schedulemeeting')).toMatchObject({ ghost_owner: 1 });
    expect(body('schedulemeeting').attend).toBeUndefined();
    const { join } = await kit.observe(booking.sessionId, 'Dana');
    expect(join).toMatchObject({ role: 'observer', observerVisible: false, jwt: 'ghost-jwt', displayName: 'Dana' });
    const jwt = body('getjwt');
    expect(jwt).toMatchObject({ meeting_id: 'MHR3', app_user_id: 'observer', app_user_name: 'Dana', app_user_email: 'owner@example.com', role: 'moderator', is_host: 1 });
    expect(jwt.ui_config.TOOLBAR_BUTTONS).toEqual(kit.GHOST_TOOLBAR);
    expect(jwt.contact_id).toBeUndefined();
  });
});
