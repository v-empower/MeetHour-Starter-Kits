// The kit API's logic: themes, conference layering, booking rules per flow, tokens, joining, live-mode Meet Hour calls.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { contrast, tokens } from '../server/lib/theme';
import { catalog, theme, useCase } from '../server/lib/kit';
import * as mh from '../server/lib/meethour';
import * as look from '../server/lib/conference';
import * as kit from '../server/lib/service';
import { load } from '../server/lib/store';
import { calls, demoAnswer, fake, live, nextWeekday, useFreshKit } from './helpers';

useFreshKit();

describe('themes', () => {
  it('reads all 22 dashboard themes', () => {
    expect(catalog().themes).toHaveLength(22);
    expect(theme().key).toBe('clinic');
  });

  it('computes the same light and dark tokens as the Next.js kit for every theme', () => {
    const fixture = JSON.parse(readFileSync(new URL('./fixtures/theme-tokens.json', import.meta.url), 'utf8'));
    expect(Object.keys(fixture)).toHaveLength(22);
    for (const t of catalog().themes) expect(tokens(t), t.key).toEqual(fixture[t.key]);
  });

  it('keeps buttons readable in every theme, light and dark', () => {
    for (const t of catalog().themes) {
      const { light, dark } = tokens(t);
      expect(contrast(light['--primary'], light['--on-primary']), t.key).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light['--text'], light['--bg']), t.key).toBeGreaterThanOrEqual(7);
      expect(contrast(dark['--text'], dark['--bg']), t.key).toBeGreaterThanOrEqual(7);
      expect(contrast(light['--band-text'], light['--band-bg']), t.key).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('builds "my brand" from KIT_BRAND_* over the corporate theme', () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Acme Care', KIT_BRAND_PRIMARY: '#123456', KIT_BRAND_ACCENT: '#ABCDEF' });
    const t = theme();
    expect(t).toMatchObject({ key: 'my-brand', name: 'Acme Care', colors: { primary: '#123456', accent: '#abcdef' } });
    expect(t.texts.text1).toBe(catalog().themes.find((x) => x.key === 'corporate')!.texts.text1);
  });
});

describe('conference settings (Conference UI Settings + Config Settings)', () => {
  it('starts from the use case preset with the theme colours', () => {
    process.env.KIT_USE_CASE = 'classroom';
    const s = look.settings();
    expect(s.toolbar).toContain('whiteboard');
    expect(s.toolbar).toContain('breakout-rooms');
    expect(s.meetingOptions).toContain('ENABLE_BREAKOUT_ROOMS');
    expect(look.uiConfig(s).ACCENT1_COLOR).toBe(theme().colors.primary);
    expect(look.uiConfig(s).TOOLBAR_BUTTONS).toEqual(s.toolbar);
    expect(look.featureFlags(s)['recording.enabled']).toBe(true);
    expect(look.featureFlags(s)).not.toHaveProperty('raise-hand.enabled'); // the mobile meeting ignores it
    expect(look.uiConfig(s).applyMeetingSettings).toBe('true');
    expect(look.featureFlags(s)['invite.enabled']).toBe(false);
  });

  it('lets the host change toolbar, colours and config, and keeps only known values', () => {
    const s = look.saveHostChoice({ toolbar: ['microphone', 'chat', 'not-a-button', 'hangup'], themeColors: false, config: { prejoinPageEnabled: false, customResolution: '9999', startAudioMuted: 500 } as any });
    expect(s.toolbar).toEqual(['microphone', 'chat', 'hangup']);
    expect(look.uiConfig(s).ACCENT1_COLOR).toBeUndefined();
    expect(s.config.prejoinPageEnabled).toBe(false);
    expect(s.config.startAudioMuted).toBe(100);
    expect(s.config.customResolution).toBe('720');
    expect(look.resetHostChoice().toolbar).toEqual(useCase().conference.toolbar);
  });

  it('drops unknown host choices and wrong types', () => {
    const s = look.saveHostChoice({ themeColors: 'yes' as any, configSource: 'mine' as any, config: { notAnOption: true, requireDisplayName: 'true' } as any });
    expect(s.themeColors).toBe(true);
    expect(s.configSource).toBe('kit'); // demo mode always uses the kit's Config Settings
    expect(s.config).not.toHaveProperty('notAnOption');
    expect(s.config.requireDisplayName).toBe(true);
  });

  it('layers preset → theme colours → kit.config.json account → kit.config.json ui/config → host choice', async () => {
    const { kitConfig } = await import('../server/lib/kit');
    const config = kitConfig();
    config.conference = { account: { ui: { APP_NAME: 'Account name', ACCENT2_COLOR: '#000001' }, config: { startAudioMuted: 3 } }, ui: { ACCENT2_COLOR: '#000002' }, config: { startAudioMuted: 5 } };
    const spy = vi.spyOn(await import('../server/lib/kit'), 'kitConfig').mockReturnValue(config);
    let s = look.settings();
    expect(s.ui.APP_NAME).toBe('Account name');
    expect(s.ui.ACCENT2_COLOR).toBe('#000002');
    expect(s.config.startAudioMuted).toBe(5);
    look.saveHostChoice({ config: { startAudioMuted: 7 } });
    s = look.settings();
    expect(s.config.startAudioMuted).toBe(7);
    spy.mockRestore();
  });

  it('sends config only when the kit uses its own Config Settings (live mode)', () => {
    live();
    expect(look.settings().configSource).toBe('account');
    expect(look.configFor()).toBeUndefined();
    look.saveHostChoice({ configSource: 'kit' });
    expect(look.configFor()).toMatchObject({ prejoinPageEnabled: true });
  });
});

describe('booking rules', () => {
  it('books a free slot once: the same slot again is 409 taken', async () => {
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const { booking, session, guestToken } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    expect(booking).toMatchObject({ status: 'booked', paymentStatus: 'none' });
    expect(session.kind).toBe('slot');
    expect(guestToken.length).toBeGreaterThanOrEqual(43);
    expect(load().bookings.find((b) => b.id === booking.id)!.tokenHash).not.toBe(guestToken);
    expect(booking).not.toHaveProperty('tokenHash');
    await expect(kit.createBooking({ name: 'Sam', email: 'sam@example.com', startsAt: slot.startsAt })).rejects.toMatchObject({ code: 'taken', status: 409 });
    expect(kit.slots(slot.startsAt.slice(0, 10)).slots.find((s) => s.startsAt === slot.startsAt)!.available).toBe(false);
  });

  it('offers slots from 09:00 to 17:00 on weekdays only, and refuses times it does not offer', async () => {
    const day = nextWeekday();
    const s = kit.slots(day);
    expect(s.slots[0].startsAt).toBe(`${day}T09:00:00.000Z`);
    expect(s.slots.at(-1)!.startsAt).toBe(`${day}T16:30:00.000Z`);
    const saturday = new Date(`${day}T12:00:00Z`);
    while (saturday.getUTCDay() !== 6) saturday.setUTCDate(saturday.getUTCDate() + 1);
    expect(kit.slots(saturday.toISOString().slice(0, 10)).slots).toEqual([]);
    await expect(kit.createBooking({ name: 'A', email: 'a@example.com', startsAt: `${day}T08:00:00.000Z` })).rejects.toMatchObject({ code: 'invalid_slot', status: 422 });
    expect(() => kit.slots('30-12-2026')).toThrow(kit.KitError);
  });

  it('checks name and e-mail', async () => {
    const slot = kit.slots(nextWeekday()).slots[0];
    await expect(kit.createBooking({ name: '', email: 'a@example.com', startsAt: slot.startsAt })).rejects.toMatchObject({ status: 422 });
    await expect(kit.createBooking({ name: 'A', email: 'not-an-email', startsAt: slot.startsAt })).rejects.toMatchObject({ status: 422 });
  });

  it('seeds a class timetable for group use cases and enforces seats (409 full)', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const { sessions } = kit.sessions();
    expect(sessions.length).toBeGreaterThanOrEqual(3);
    const r = await kit.createBooking({ name: 'Lena Fischer', email: 'lena@example.com', sessionId: sessions[0].id });
    expect(r.session.seatsLeft).toBe(sessions[0].seatsLeft - 1);
    const start = new Date(Date.now() + 86_400_000).toISOString();
    const { session } = await kit.createSession({ title: 'Small group', startsAt: start, durationMin: 30, capacity: 1 });
    await kit.createBooking({ name: 'One', email: 'one@example.com', sessionId: session.id });
    await expect(kit.createBooking({ name: 'Two', email: 'two@example.com', sessionId: session.id })).rejects.toMatchObject({ code: 'full', status: 409 });
    await expect(kit.createBooking({ name: 'Three', email: 'three@example.com', sessionId: 'nope' })).rejects.toMatchObject({ code: 'not_found', status: 404 });
  });

  it('queues people without an e-mail, already waiting (support)', async () => {
    process.env.KIT_USE_CASE = 'support';
    const { booking, session } = await kit.createBooking({ name: 'Mateo García' });
    expect(booking.status).toBe('waiting');
    expect(session.kind).toBe('queue');
    expect(kit.overview().waiting.some((w) => w.booking.id === booking.id)).toBe(true);
  });

  it('only lets hosts add sessions to group and webinar kits', async () => {
    await expect(kit.createSession({ title: 'X', startsAt: new Date(Date.now() + 86_400_000).toISOString() })).rejects.toMatchObject({ status: 422 });
  });
});

describe('guest token, check-in, admit and join (demo mode)', () => {
  it('books, waits, is admitted and joins a demo meeting with the kit settings', async () => {
    fake({ 'starter-kits/demo/token': demoAnswer });
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const { booking, guestToken } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    await expect(kit.getBooking(booking.id, 'wrong-token')).rejects.toMatchObject({ status: 404 });
    await expect(kit.getBooking(booking.id, null)).rejects.toMatchObject({ status: 404 });
    await expect(kit.join(booking.id, guestToken)).rejects.toMatchObject({ code: 'not_admitted', status: 409 });
    await expect(kit.join(booking.id, 'wrong-token')).rejects.toMatchObject({ status: 404 });
    expect(kit.checkin(booking.id, guestToken).booking.status).toBe('waiting');
    expect(kit.admit(booking.id).booking.status).toBe('admitted');
    const { join } = await kit.join(booking.id, guestToken);
    expect(join).toMatchObject({ meetingId: 'MH26123099', jwt: 'jwt-guest', demo: true, role: 'guest', displayName: 'Jordan Reyes' });
    expect(join.joinUrl).toBe('https://meethour.io/MH26123099?pcode=pass1234&mt=jwt-guest');
    expect(join.scriptUrl).toBe('https://api.meethour.io/libs/v2.4.6/external_api.min.js');
    expect(join.conference.toolbar).toEqual(useCase().conference.toolbar);
    expect(join.conference.featureFlags['prejoinpage.enabled']).toBe(true);
    expect((await kit.getBooking(booking.id, guestToken)).booking.status).toBe('joined');
    const sent = calls.find((c) => c.url.includes('demo/token'))!.body;
    expect(sent).toMatchObject({ role: 'guest', name: 'Jordan Reyes', lobby: false });
    expect(sent.ui_config.TOOLBAR_BUTTONS).toEqual(useCase().conference.toolbar);
    expect(sent.config).toMatchObject({ prejoinPageEnabled: true });
    expect(sent.options).toContain('ALLOW_GUEST');
    // The host joins the same demo meeting, as host.
    const host = await kit.hostJoin(booking.sessionId);
    expect(host.join).toMatchObject({ meetingId: 'MH26123099', role: 'host' });
    expect(calls.at(-1)!.body).toMatchObject({ meeting_id: 'MH26123099', role: 'host' });
  });

  it('asks for a new demo meeting when the old one is unknown (unknown_meeting)', async () => {
    let first = true;
    fake({ 'starter-kits/demo/token': (body) => {
      if (body.meeting_id && first) { first = false; return { success: false, reason: 'unknown_meeting', message: 'Gone', status: 404 }; }
      return demoAnswer({ ...body, meeting_id: body.meeting_id ?? 'MHNEW' });
    } });
    const { waiting } = kit.overview();
    const s = waiting[0].session;
    // A stored demo meeting that the portal no longer knows.
    const { update } = await import('../server/lib/store');
    update((db) => { Object.assign(db.sessions.find((x) => x.id === s.id)!, { meetingId: 'MHOLD', demoExpiresAt: new Date(Date.now() + 300_000).toISOString() }); });
    const { join } = await kit.hostJoin(s.id);
    expect(join.meetingId).toBe('MHNEW');
    expect(calls.filter((c) => c.url.includes('demo/token')).map((c) => c.body.meeting_id)).toEqual(['MHOLD', undefined]);
  });

  it('uses the conference domain of the demo answer, and host and guests share its meeting', async () => {
    process.env.KIT_USE_CASE = 'booking';
    process.env.MEETHOUR_CONFERENCE_DOMAIN = 'video.example.com'; // live-mode setting: the demo meeting lives on the portal's own conference
    fake({ 'starter-kits/demo/token': (body) => ({ ...demoAnswer(body), domain: 'demo.meethour.io' }) });
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const { booking, guestToken } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot.startsAt });
    expect(calls.some((c) => c.url.includes('schedulemeeting'))).toBe(false); // demo: nothing scheduled ahead
    const guest = (await kit.join(booking.id, guestToken)).join;
    expect(guest).toMatchObject({ domain: 'demo.meethour.io', role: 'guest' });
    expect(guest.joinUrl.startsWith('https://demo.meethour.io/')).toBe(true);
    const host = (await kit.hostJoin(booking.sessionId)).join;
    expect(host).toMatchObject({ domain: 'demo.meethour.io', role: 'host', meetingId: guest.meetingId });
    expect(calls.filter((c) => c.url.includes('demo/token')).map((c) => c.body.role)).toEqual(['guest', 'host']);
    delete process.env.MEETHOUR_CONFERENCE_DOMAIN;
  });

  it('says demo meetings are unavailable when the portal refuses', async () => {
    fake({ 'starter-kits/demo/token': { success: false, reason: 'unavailable', message: 'Demo meetings are not available right now.', status: 503 } });
    const waiting = kit.overview().waiting[0];
    kit.admit(waiting.booking.id);
    await expect(kit.hostJoin(waiting.session.id)).rejects.toBeInstanceOf(mh.MeetHourError);
  });

  it('allows joining at any time in demo mode, but only from 10 minutes before in live mode', async () => {
    process.env.KIT_USE_CASE = 'booking';
    fake({ 'starter-kits/demo/token': demoAnswer });
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const demo = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot.startsAt });
    expect((await kit.join(demo.booking.id, demo.guestToken)).join.demo).toBe(true);
    live();
    fake({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR3', passcode: 'pw' } }, getjwt: { success: true, jwt: 'j' } });
    const later = kit.slots(nextWeekday()).slots.filter((s) => s.available).at(-1)!;
    const b = await kit.createBooking({ name: 'Sam Okafor', email: 'sam@example.com', startsAt: later.startsAt });
    await expect(kit.join(b.booking.id, b.guestToken)).rejects.toMatchObject({ code: 'too_early', status: 409, extra: { startsAt: later.startsAt } });
  });
});

describe('live mode (Meet Hour calls with a fake HTTP client)', () => {
  it('schedules the meeting with the use case options and sends ui_config to Generate JWT', async () => {
    live();
    fake({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR1', passcode: 'pw' } },
      getjwt: { success: true, jwt: 'live-jwt' },
    });
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const { booking } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    expect(calls[0].body).toMatchObject({ grant_type: 'password', client_id: 'id', username: 'owner@example.com' });
    const schedule = calls.find((c) => c.url.includes('schedulemeeting'))!;
    expect(schedule.headers.Authorization).toBe('Bearer at');
    expect(schedule.body.options).toEqual(useCase().conference.meeting_options);
    expect(schedule.body).toMatchObject({ is_show_portal: 0, send_calendar_invite: 0, timezone: 'UTC' });
    expect(schedule.body.meeting_date).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    expect(schedule.body.attend).toBeUndefined();
    expect(schedule.body.ghost_owner).toBeUndefined();
    const host = await kit.hostJoin(booking.sessionId);
    expect(host.join.jwt).toBe('live-jwt');
    const jwtBody = calls.find((c) => c.url.includes('getjwt'))!.body;
    expect(jwtBody).toMatchObject({ meeting_id: 'MHR1', is_host: 1, app_user_id: 'host', role: 'moderator' });
    expect(jwtBody.contact_id).toBeUndefined();
    expect(host.join.joinUrl).toBe('https://meethour.io/MHR1?pcode=pw&mt=live-jwt');
    expect(jwtBody.ui_config.TOOLBAR_BUTTONS).toEqual(useCase().conference.toolbar);
    expect(jwtBody.config).toBeUndefined(); // the account's Config Settings apply
    expect(calls.filter((c) => c.url.includes('oauth/token'))).toHaveLength(1); // the access token is kept
  });

  it('joins people as app users: no contact is created, and a guest is always a participant', async () => {
    live();
    process.env.KIT_USE_CASE = 'booking';
    fake({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR2', passcode: 'pw' } },
      getjwt: { success: true, jwt: 'guest-jwt' },
    });
    const slot = kit.slots(nextWeekday()).slots.find((x) => x.available)!;
    const { booking, guestToken } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot.startsAt });
    vi.setSystemTime(new Date(Date.parse(slot.startsAt) - 5 * 60_000));
    const { join } = await kit.join(booking.id, guestToken);
    vi.useRealTimers();
    const body = calls.find((c) => c.url.includes('getjwt'))!.body;
    expect(body).toMatchObject({ meeting_id: 'MHR2', app_user_id: `guest-${booking.id}`, app_user_name: 'Priya Nair', app_user_email: 'priya@example.com', is_host: 0, role: 'participant' });
    expect(body.contact_id).toBeUndefined();
    expect(join.role).toBe('guest');
    expect(calls.some((c) => c.url.includes('addcontact'))).toBe(false);
    // The guest join has no way to ask for another id or role: they come from the booking, never from the request.
    expect(kit.join.length).toBe(2);
  });

  it('schedules webinars, registers people and asks for role tokens', async () => {
    live();
    process.env.KIT_USE_CASE = 'webinar';
    fake({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'webinar/schedule': { success: true, room: 'WEB1' },
      'webinar/registrants/create': { success: true },
      'webinar/token': (body) => ({ success: true, jwt: `web-${body.role}` }),
    });
    const { session } = await kit.createSession({ title: 'Launch', startsAt: new Date(Date.now() + 3_600_000).toISOString(), durationMin: 60, capacity: 100 });
    expect(calls.find((c) => c.url.includes('webinar/schedule'))!.body).toMatchObject({ title: 'Launch', topic: 'Launch', timezone: 'UTC' });
    expect(calls.find((c) => c.url.includes('webinar/schedule'))!.body.startAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    await kit.createBooking({ name: 'Aiko Tanaka Mori', email: 'aiko@example.com', sessionId: session.id });
    expect(calls.find((c) => c.url.includes('registrants/create'))!.body).toEqual({ meeting_id: 'WEB1', first_name: 'Aiko', last_name: 'Tanaka Mori', email: 'aiko@example.com' });
    const host = await kit.hostJoin(session.id);
    expect(host.join.jwt).toBe('web-moderator');
    expect(calls.find((c) => c.url.includes('webinar/token'))!.body).toMatchObject({ room: 'WEB1', role: 'moderator', user_id: 'host' });
  });

  it('schedules at once when someone joins the queue (live mode), and the host sees the session has a meeting', async () => {
    live();
    process.env.KIT_USE_CASE = 'support';
    fake({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHQ9', passcode: 'pw' } } });
    const { session } = await kit.createBooking({ name: 'Mateo García' });
    expect(session.hasMeeting).toBe(true);
    expect(calls.filter((c) => c.url.includes('schedulemeeting'))).toHaveLength(1);
    expect(kit.overview().upcoming.find((u) => u.session.id === session.id)!.session.hasMeeting).toBe(true);
  });

  it('reads contacts and recordings from Meet Hour', async () => {
    live();
    fake({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'customer/contacts': { success: true, contacts: [{ id: 7, first_name: 'Lena', last_name: 'Fischer', email: 'lena@example.com' }] },
      videorecordinglist: { success: true, meeting_recordings: [{ recording_name: 'Visit', recording_date: '2026-12-30', duration: '00:30:00', meeting_id: 'MHR1' }] },
    });
    expect((await kit.hostContacts()).contacts).toEqual([{ id: '7', name: 'Lena Fischer', email: 'lena@example.com' }]);
    expect((await kit.hostRecordings()).recordings).toEqual([{ name: 'Visit', date: '2026-12-30', duration: '00:30:00', meetingId: 'MHR1' }]);
    expect(calls.find((c) => c.url.includes('customer/contacts'))!.body).toEqual({ limit: 50, page: 1 });
  });
});

describe('host auth and webhooks', () => {
  it('signs hosts in with the code or the cookie value', () => {
    expect(kit.hostAllowed('demo', null)).toBe(true);
    expect(kit.hostAllowed('wrong', null)).toBe(false);
    expect(kit.hostAllowed(null, kit.hostCookieValue())).toBe(true);
    expect(kit.hostCookieValue()).toMatch(/^[0-9a-f]{64}$/);
    live();
    expect(kit.hostAllowed('demo', null)).toBe(false); // live mode needs HOST_ACCESS_CODE
    process.env.HOST_ACCESS_CODE = 'secret';
    expect(kit.hostAllowed('secret', null)).toBe(true);
  });

  it('accepts only correctly signed webhook bodies', () => {
    const body = JSON.stringify({ event_type: 'join_meeting', event_id: 'e1', data: { meeting_id: 'X' } });
    expect(() => kit.receiveWebhook(body, 'bad')).toThrow();
    expect(() => kit.receiveWebhook(body, null)).toThrow();
    expect(load().events).toHaveLength(0);
    expect(kit.receiveWebhook(body, mh.sign(body, 'demo-secret'))).toEqual({ ok: true });
    expect(load().events.at(-1)).toMatchObject({ type: 'join_meeting', verified: true, meetingId: 'X' });
  });
});
