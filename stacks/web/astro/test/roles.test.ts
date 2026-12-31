// Tokens by role (contract › Tokens by role) and the live-mode Meet Hour calls: the host is a moderator, guests are
// participants, the silent observer is a hidden moderator in live mode and a visible guest in demo mode; app users,
// never contacts; request bodies as the contract says.
import { describe, expect, it } from 'vitest';
import { api, asHost, book, claims, http, LIVE, reset, useKit } from './helpers';

useKit();

const GHOST = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];

describe('demo mode', () => {
  it('gives the guest a participant token and the host a moderator token for the same meeting', async () => {
    reset({ KIT_USE_CASE: 'booking' });
    const { booking, session, guestToken } = await book();
    const guest = await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, { 'X-Booking-Token': guestToken });
    expect(claims(guest.json.join.jwt).context.user.moderator).toBe(false);
    expect(http.to('demo/token')[0].body).toMatchObject({ role: 'guest', name: 'Jordan Reyes', lobby: false });
    expect(http.to('demo/token')[0].body.ui_config.applyMeetingSettings).toBe('true');
    expect((await api('POST', `/api/kit/host/sessions/${session.id}/join`, {})).status).toBe(401);
    const host = await api('POST', `/api/kit/host/sessions/${session.id}/join`, { name: 'Dr. Lee' }, asHost());
    expect(host.json.join).toMatchObject({ role: 'host', displayName: 'Dr. Lee', meetingId: guest.json.join.meetingId });
    expect(claims(host.json.join.jwt).context.user.moderator).toBe(true);
    expect(http.to('demo/token')[1].body).toMatchObject({ role: 'host', meeting_id: guest.json.join.meetingId });
  });
  it('lets the observer watch as a visible guest with the ghost toolbar (quality review)', async () => {
    reset({ KIT_USE_CASE: 'quality-review' });
    const { session } = await book();
    expect((await api('POST', `/api/kit/host/sessions/${session.id}/observe`, {})).status).toBe(401);
    const r = await api('POST', `/api/kit/host/sessions/${session.id}/observe`, { name: 'Pat' }, asHost());
    expect(r.status).toBe(200);
    expect(r.json.join).toMatchObject({ role: 'observer', observerVisible: true, displayName: 'Pat' });
    expect(r.json.join.conference.toolbar).toEqual(GHOST);
    expect(r.json.join.conference.featureFlags['invite.enabled']).toBe(false);
    expect(claims(r.json.join.jwt).context.user.moderator).toBe(false);
    expect(http.to('demo/token')[0].body).toMatchObject({ role: 'guest', name: 'Pat (observer)' });
    expect(http.to('demo/token')[0].body.ui_config.TOOLBAR_BUTTONS).toEqual(GHOST);
  });
  it('has no observer for other use cases', async () => {
    const { session } = await book();
    const r = await api('POST', `/api/kit/host/sessions/${session.id}/observe`, {}, asHost());
    expect([r.status, r.json.error]).toEqual([404, 'not_found']);
  });
});

describe('live mode (Meet Hour API v1.2)', () => {
  it('schedules at booking and asks getjwt for app users with the role from the kit\'s records', async () => {
    reset({ ...LIVE, KIT_USE_CASE: 'booking', KIT_JOIN_EARLY_MINUTES: '20000' });
    const { booking, session, guestToken } = await book();
    expect(session.hasMeeting).toBe(true);
    const schedule = http.to('/meeting/schedulemeeting')[0];
    expect(schedule.headers.Authorization).toBe('Bearer access-1');
    expect(schedule.body).toMatchObject({ meeting_name: session.title, timezone: 'UTC', is_show_portal: 0, send_calendar_invite: 0, duration_hr: 0, duration_min: 30 });
    expect(schedule.body.meeting_date).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    expect(schedule.body.meeting_meridiem).toMatch(/^(AM|PM)$/);
    expect(schedule.body.attend).toBeUndefined();
    expect(schedule.body.ghost_owner).toBeUndefined();
    expect(http.to('/oauth/token')[0].body).toMatchObject({ grant_type: 'password', client_id: 'client', username: 'owner@example.com' });

    // The token comes from the kit's own records: a guest cannot ask to be a host.
    const guest = await api('POST', `/api/kit/bookings/${booking.id}/join`, { role: 'host', is_host: 1 }, { 'X-Booking-Token': guestToken });
    expect(guest.status).toBe(200);
    const g = http.to('/getjwt')[0].body;
    expect(g).toMatchObject({ app_user_id: `guest-${booking.id}`, app_user_name: 'Jordan Reyes', app_user_email: 'jordan@example.com', is_host: 0, role: 'participant' });
    expect(g.contact_id).toBeUndefined();
    expect(g.ui_config).toMatchObject({ applyMeetingSettings: 'true', APP_NAME: 'Clinic' });
    expect(Array.isArray(g.ui_config.TOOLBAR_BUTTONS)).toBe(true);
    expect(claims(guest.json.join.jwt).context.user.moderator).toBe(false);
    expect(guest.json.join).toMatchObject({ demo: false, apiKey: 'api-key', domain: 'meethour.io' });
    const j = guest.json.join;
    expect(j.joinUrl).toBe(`https://meethour.io/${j.meetingId}?pcode=${j.passcode}&mt=${j.jwt}`);

    const host = await api('POST', `/api/kit/host/sessions/${session.id}/join`, {}, asHost('host-code'));
    const h = http.to('/getjwt')[1].body;
    expect(h).toMatchObject({ app_user_id: 'host', is_host: 1, role: 'moderator', meeting_id: guest.json.join.meetingId });
    expect(claims(host.json.join.jwt).context.user.moderator).toBe(true);
    expect(http.to('/oauth/token')).toHaveLength(1); // the access token is kept until it expires
  });
  it('sends Config Settings only when the kit uses its own', async () => {
    reset({ ...LIVE, KIT_USE_CASE: 'booking', KIT_JOIN_EARLY_MINUTES: '20000' });
    const { booking, guestToken } = await book();
    await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, { 'X-Booking-Token': guestToken });
    expect(http.to('/getjwt')[0].body.config).toBeUndefined();
    await api('POST', '/api/kit/host/conference', { configSource: 'kit' }, asHost('host-code'));
    await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, { 'X-Booking-Token': guestToken });
    expect(http.to('/getjwt')[1].body.config).toBeTypeOf('object');
  });
  it('schedules quality review with ghost_owner and gives the observer a hidden moderator token', async () => {
    reset({ ...LIVE, KIT_USE_CASE: 'quality-review' });
    const { session } = await book();
    expect(http.to('/meeting/schedulemeeting')[0].body.ghost_owner).toBe(1);
    const r = await api('POST', `/api/kit/host/sessions/${session.id}/observe`, { name: 'Pat' }, asHost('host-code'));
    expect(r.json.join).toMatchObject({ role: 'observer', observerVisible: false });
    const body = http.to('/getjwt')[0].body;
    expect(body).toMatchObject({ app_user_id: 'observer', app_user_name: 'Pat', app_user_email: 'owner@example.com', role: 'moderator', is_host: 1 });
    expect(body.ui_config.TOOLBAR_BUTTONS).toEqual(GHOST);
    expect(claims(r.json.join.jwt).context.user.moderator).toBe(true);
  });
  it('uses the webinar calls for webinars: schedule, registrant, role tokens', async () => {
    reset({ ...LIVE, KIT_USE_CASE: 'webinar' });
    const created = await api('POST', '/api/kit/host/sessions', { title: 'Launch', startsAt: new Date(Date.now() + 120_000).toISOString(), durationMin: 60, capacity: 500 }, asHost('host-code'));
    expect(created.status).toBe(201);
    expect(http.to('/webinar/schedule')[0].body).toMatchObject({ title: 'Launch', topic: 'Launch', timezone: 'UTC' });
    expect(http.to('/webinar/schedule')[0].body.startAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    const b = await api('POST', '/api/kit/bookings', { name: 'Ana Lima', email: 'ana@example.com', sessionId: created.json.session.id });
    expect(http.to('/webinar/registrants/create')[0].body).toMatchObject({ first_name: 'Ana', last_name: 'Lima', email: 'ana@example.com' });
    const guest = await api('POST', `/api/kit/bookings/${b.json.booking.id}/join`, {}, { 'X-Booking-Token': b.json.guestToken });
    expect(http.to('/webinar/token')[0].body).toMatchObject({ role: 'visitor', name: 'Ana Lima', user_id: `guest-${b.json.booking.id}` });
    expect(claims(guest.json.join.jwt).context.user.moderator).toBe(false);
    await api('POST', `/api/kit/host/sessions/${created.json.session.id}/join`, {}, asHost('host-code'));
    expect(http.to('/webinar/token')[1].body).toMatchObject({ role: 'moderator', user_id: 'host' });
  });
  it('turns Meet Hour\'s plan error (403, code 1181) into plan_required', async () => {
    reset({ ...LIVE, KIT_USE_CASE: 'town-hall' });
    http.on(/webinar\/schedule/, { status: 403, json: { success: false, code: 1181, message: 'Upgrade your plan' } });
    const r = await api('POST', '/api/kit/host/sessions', { title: 'All hands', startsAt: new Date(Date.now() + 3_600_000).toISOString() }, asHost('host-code'));
    expect(r.status).toBe(402);
    expect(r.json).toEqual({ error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' });
  });
  it('answers meethour (502) for other Meet Hour failures, and needs a host code', async () => {
    reset({ ...LIVE, KIT_USE_CASE: 'booking', HOST_ACCESS_CODE: '' });
    expect((await api('POST', '/api/kit/host/login', { code: '' })).status).toBe(401);
    expect((await api('POST', '/api/kit/host/login', { code: 'demo' })).status).toBe(401);
    reset({ ...LIVE, KIT_USE_CASE: 'booking', KIT_JOIN_EARLY_MINUTES: '20000' });
    http.on(/schedulemeeting/, { status: 500, json: { success: false, message: 'Down' } });
    const r = await api('POST', '/api/kit/bookings', { name: 'Ana', email: 'ana@example.com', startsAt: (await (async () => {
      for (let d = 1; d <= 7; d++) {
        const day = new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
        const s = (await api('GET', `/api/kit/slots?date=${day}`)).json.slots[0];
        if (s) return s.startsAt;
      }
      return '';
    })()) });
    expect([r.status, r.json.error, r.json.message]).toEqual([502, 'meethour', 'Down']);
  });
});
