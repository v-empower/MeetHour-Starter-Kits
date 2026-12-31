// Themes, settings, conference layering, booking rules, joining (demo and live mode), and the Meet Hour webhook check.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contrast, hexToRgb, mix, readableOn, safe, themeCss, tokens } from '$lib/theme';
import { appName, catalog, mixDark, parseEnv, theme, useCase } from '$lib/server/kit';
import * as mh from '$lib/server/meethour';
import * as look from '$lib/server/conference';
import * as kit from '$lib/server/service';
import { load, save } from '$lib/server/store';
import { calls, cleanup, demoAnswer, fakeMeetHour, liveMode, nextWeekday, setup, writeKitConfig } from './helpers';

beforeEach(() => setup());
afterEach(cleanup);

describe('themes', () => {
  it('reads all 22 dashboard themes', () => {
    expect(catalog().themes).toHaveLength(22);
    expect(theme().key).toBe('clinic');
  });

  it('computes the same tokens as the other kit stacks for every theme', () => {
    // fixtures/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes (the same file as Laravel's).
    const expected = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'theme-tokens.json'), 'utf8'));
    for (const t of catalog().themes) expect(tokens(t), t.key).toEqual(expected[t.key]);
  });

  it('keeps buttons, links and text readable in every theme, light and dark', () => {
    for (const t of catalog().themes) {
      const { light, dark } = tokens(t);
      expect(contrast(light['--primary'], light['--on-primary']), t.key).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light['--text'], light['--bg']), t.key).toBeGreaterThanOrEqual(7);
      expect(contrast(dark['--text'], dark['--bg']), t.key).toBeGreaterThanOrEqual(7);
      expect(contrast(light['--band-text'], light['--band-bg']), t.key).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light['--link'], light['--bg']), t.key).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('does the colour maths like the other stacks', () => {
    expect(hexToRgb('#f80')).toEqual([255, 136, 0]);
    expect(hexToRgb('nothing')).toEqual([0, 0, 0]);
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 3);
    expect(contrast(readableOn('#ffcc00', '#ffffff'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(safe('red;}</style>')).toBe('#000000');
    expect(mixDark('#7c3aed')).toBe('#381a6b');
  });

  it('writes light, system dark and switch dark rules', () => {
    const { light, dark } = tokens(theme());
    const css = themeCss(theme());
    expect(css.startsWith(`:root{--primary:${light['--primary']}`)).toBe(true);
    expect(css).toContain('@media (prefers-color-scheme: dark){:root:not([data-scheme="light"]){--primary:');
    expect(css).toContain(':root[data-scheme="dark"]{--primary:');
    expect(css).toContain(`--bg:${dark['--bg']}`);
  });

  it('takes KIT_THEME over kit.config.json, and unknown keys fall back to clinic', () => {
    process.env.KIT_THEME = 'legal';
    expect(theme().key).toBe('legal');
    process.env.KIT_THEME = 'no-such-theme';
    expect(theme().key).toBe('clinic');
  });

  it('takes the use case from KIT_USE_CASE, then kit.config.json, then the theme default', () => {
    writeKitConfig({ theme: 'education' });
    expect(useCase().key).toBe('classroom');
    writeKitConfig({ theme: 'education', useCase: 'webinar' });
    expect(useCase().key).toBe('webinar');
    process.env.KIT_USE_CASE = 'booking';
    expect(useCase().key).toBe('booking');
    process.env.KIT_USE_CASE = 'constructor';
    expect(useCase().key).toBe('telehealth');
  });

  it('builds My brand from KIT_BRAND_* over the corporate theme', () => {
    Object.assign(process.env, { KIT_THEME: 'my-brand', KIT_BRAND_NAME: 'Acme Health', KIT_BRAND_PRIMARY: '#1F6FEB', KIT_BRAND_ACCENT: '#f59e0b', KIT_BRAND_LOGO_URL: 'http://not-https.example/logo.png' });
    const t = theme();
    expect(t).toMatchObject({ key: 'my-brand', name: 'Acme Health', logo: null });
    expect(t.colors).toMatchObject({ primary: '#1f6feb', accent: '#f59e0b', dark: mixDark('#1f6feb') });
    expect(t.texts.text1).toBe(catalog().themes.find((x) => x.key === 'corporate')!.texts.text1);
    expect(appName()).toBe('Acme Health');
    process.env.KIT_BRAND_LOGO_URL = 'https://cdn.example/logo.png';
    expect(theme().logo).toBe('https://cdn.example/logo.png');
  });

  it('has all 18 use cases with their 1.1 texts', () => {
    const cases = Object.values(catalog().useCases);
    expect(cases).toHaveLength(18);
    for (const u of cases) for (const k of ['pay', 'shop', 'observer', 'plan'] as const) expect(u.copy[k], `${u.key} copy.${k}`).toBeTruthy();
  });

  it('reads .env files like docker compose does', () => {
    expect(parseEnv('A=1\nexport B="two words"\nC=\'x\' \nD=plain # note\n# E=no\nF=')).toEqual({ A: '1', B: 'two words', C: 'x', D: 'plain', F: '' });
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
    expect(look.uiConfig(s).applyMeetingSettings).toBe('true');
    expect(look.featureFlags(s)['recording.enabled']).toBe(true);
    expect(look.featureFlags(s)['invite.enabled']).toBe(false);
    // The mobile meeting ignores these: they are not sent.
    for (const flag of ['raise-hand.enabled', 'chat.enabled', 'close-captions.enabled']) expect(look.featureFlags(s)).not.toHaveProperty(flag);
  });

  it('layers kit.config.json conference settings over the use case preset', () => {
    writeKitConfig({ theme: 'clinic', useCase: 'telehealth', conference: { account: { ui: { SHOW_PROMOTIONAL_CLOSE_PAGE: 'false' } }, ui: { TOOLBAR_BUTTONS: ['microphone', 'hangup'] }, config: { startAudioMuted: 3 } } });
    const s = look.settings();
    expect(s.toolbar).toEqual(['microphone', 'hangup']);
    expect(s.ui.SHOW_PROMOTIONAL_CLOSE_PAGE).toBe('false');
    expect(s.config.startAudioMuted).toBe(3);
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

  it('sends config only when the kit uses its own Config Settings (live mode)', () => {
    liveMode();
    expect(look.settings().configSource).toBe('account');
    expect(look.configFor()).toBeUndefined();
    look.saveHostChoice({ configSource: 'kit' });
    expect(look.configFor()).toMatchObject({ prejoinPageEnabled: true });
  });
});

describe('booking and joining (demo mode)', () => {
  it('books a free slot, waits, is admitted and joins a demo meeting with the kit settings', async () => {
    fakeMeetHour({ 'starter-kits/demo/token': demoAnswer });
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const { booking, guestToken } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    expect(guestToken.length).toBeGreaterThanOrEqual(43); // 32 random bytes, url-safe
    await expect(kit.createBooking({ name: 'Sam', email: 'sam@example.com', startsAt: slot.startsAt })).rejects.toMatchObject({ code: 'taken', status: 409 });
    await expect(kit.join(booking.id, guestToken)).rejects.toMatchObject({ code: 'not_admitted', status: 409 });
    await expect(kit.join(booking.id, 'wrong-token')).rejects.toMatchObject({ status: 404 });
    expect(kit.checkin(booking.id, guestToken).booking.status).toBe('waiting');
    expect(kit.admit(booking.id).booking.status).toBe('admitted');
    const { join } = await kit.join(booking.id, guestToken);
    expect(join).toMatchObject({ meetingId: 'MH26123099', demo: true, role: 'guest', domain: 'meethour.io', apiKey: 'key' });
    expect(join.scriptUrl).toBe('https://api.meethour.io/libs/v2.4.6/external_api.min.js');
    expect(join.joinUrl).toBe(`https://meethour.io/MH26123099?pcode=pass1234&mt=${join.jwt}`);
    expect(join.conference.toolbar).toEqual(useCase().conference.toolbar);
    expect(load().bookings.find((b) => b.id === booking.id)!.status).toBe('joined');
    const sent = calls.find((c) => c.url.includes('demo/token'))!.body;
    expect(sent).toMatchObject({ role: 'guest', name: 'Jordan Reyes', lobby: false });
    expect(sent.ui_config.TOOLBAR_BUTTONS).toEqual(useCase().conference.toolbar);
    expect(sent.config).toMatchObject({ prejoinPageEnabled: true });
    expect(sent.options).toContain('ALLOW_GUEST');
    // The host joins the same demo meeting.
    const host = await kit.hostJoin(booking.sessionId);
    expect(host.join.meetingId).toBe('MH26123099');
    expect(calls.at(-1)!.body).toMatchObject({ role: 'host', meeting_id: 'MH26123099' });
  });

  it('uses the domain of the demo answer, and starts a new demo meeting after the old one ended', async () => {
    let n = 0;
    fakeMeetHour({ 'demo/token': (body: any) => (body.meeting_id === 'OLD' ? { success: false, reason: 'unknown_meeting', message: 'This demo meeting has ended.', httpStatus: 404 } : { ...demoAnswer(body), meeting_id: n++ ? 'NEW' : 'OLD', domain: 'conf.meethour.io' }) });
    const s = kit.overview().waiting[0].session;
    const first = await kit.hostJoin(s.id);
    expect(first.join).toMatchObject({ meetingId: 'OLD', domain: 'conf.meethour.io' });
    const second = await kit.hostJoin(s.id);
    expect(second.join.meetingId).toBe('NEW');
  });

  it('says demo meetings are unavailable when the portal refuses', async () => {
    fakeMeetHour({ 'starter-kits/demo/token': { success: false, reason: 'unavailable', message: 'Demo meetings are not available right now.', httpStatus: 503 } });
    const waiting = kit.overview().waiting[0];
    kit.admit(waiting.booking.id);
    await expect(kit.hostJoin(waiting.session.id)).rejects.toBeInstanceOf(mh.MeetHourError);
  });

  it('seeds a class timetable for group use cases and enforces seats', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const { sessions } = kit.sessions();
    expect(sessions.length).toBeGreaterThanOrEqual(3);
    const s = sessions[0];
    const r = await kit.createBooking({ name: 'Lena Fischer', email: 'lena@example.com', sessionId: s.id });
    expect(r.session.seatsLeft).toBe(s.seatsLeft - 1);
    expect(load().bookings.find((b) => b.id === r.booking.id)!.tokenHash).not.toBe(r.guestToken);
    expect(JSON.stringify(load())).not.toContain(r.guestToken); // only the hash is stored
  });

  it('refuses a full session, a bad name or e-mail, and a slot that is not offered', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const s = (await kit.createSession({ title: 'Tiny class', startsAt: new Date(Date.now() + 3_600_000).toISOString(), capacity: 1 })).session;
    await kit.createBooking({ name: 'One', email: 'one@example.com', sessionId: s.id });
    await expect(kit.createBooking({ name: 'Two', email: 'two@example.com', sessionId: s.id })).rejects.toMatchObject({ code: 'full', status: 409 });
    await expect(kit.createBooking({ name: '', email: 'x@example.com', sessionId: s.id })).rejects.toMatchObject({ status: 422 });
    await expect(kit.createBooking({ name: 'Bad', email: 'not-an-email', sessionId: s.id })).rejects.toMatchObject({ status: 422 });
    process.env.KIT_USE_CASE = 'telehealth';
    await expect(kit.createBooking({ name: 'Ada', email: 'ada@example.com', startsAt: `${nextWeekday()}T03:07:00.000Z` })).rejects.toMatchObject({ code: 'invalid_slot' });
  });

  it('puts queue callers straight in the waiting list (e-mail optional)', async () => {
    process.env.KIT_USE_CASE = 'support';
    const { booking, session } = await kit.createBooking({ name: 'Walk-in' });
    expect(booking.status).toBe('waiting');
    expect(session.kind).toBe('queue');
    expect(kit.overview().waiting.some((w) => w.booking.id === booking.id)).toBe(true);
  });

  it('offers weekday slots from 09:00 to 17:00 in the kit time zone, in the future only', () => {
    process.env.KIT_TIMEZONE = 'America/New_York';
    const r = kit.slots(nextWeekday());
    expect(r.timezone).toBe('America/New_York');
    expect(r.slots).toHaveLength(Math.floor((8 * 60) / useCase().session.durationMin));
    expect(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }).format(new Date(r.slots[0].startsAt))).toBe('09:00');
    expect(() => kit.slots('tomorrow')).toThrow();
  });
});

describe('live mode', () => {
  const liveAnswers = (meetingId: string, jwt: string) => ({
    'oauth/token': { access_token: 'at', expires_in: 3600 },
    'meeting/schedulemeeting': { success: true, data: { meeting_id: meetingId, passcode: 'pw' } },
    getjwt: { success: true, jwt },
  });

  it('schedules the meeting at once with the use case options and sends ui_config to Generate JWT', async () => {
    liveMode();
    fakeMeetHour(liveAnswers('MHR1', 'live-jwt'));
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const { booking, session } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    expect(session.hasMeeting).toBe(true);
    const schedule = calls.find((c) => c.url.includes('schedulemeeting'))!;
    expect(schedule.url).toBe('https://api.meethour.io/api/v1.2/meeting/schedulemeeting');
    expect(schedule.headers.authorization).toBe('Bearer at');
    expect(schedule.body.options).toEqual(useCase().conference.meeting_options);
    expect(schedule.body.meeting_date).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    expect(schedule.body).toMatchObject({ is_show_portal: 0, send_calendar_invite: 0 });
    expect(schedule.body.attend).toBeUndefined();
    expect(schedule.body.ghost_owner).toBeUndefined();
    const host = await kit.hostJoin(booking.sessionId);
    expect(host.join).toMatchObject({ jwt: 'live-jwt', demo: false, apiKey: 'live-api-key', role: 'host' });
    const jwtBody = calls.find((c) => c.url.includes('getjwt'))!.body;
    expect(jwtBody).toMatchObject({ meeting_id: 'MHR1', is_host: 1, app_user_id: 'host', role: 'moderator' });
    expect(jwtBody.contact_id).toBeUndefined();
    expect(host.join.joinUrl).toBe('https://meethour.io/MHR1?pcode=pw&mt=live-jwt');
    expect(jwtBody.ui_config.TOOLBAR_BUTTONS).toEqual(useCase().conference.toolbar);
    expect(jwtBody.ui_config.applyMeetingSettings).toBe('true');
    expect(jwtBody.config).toBeUndefined(); // the account's Config Settings apply
    // The access token is kept until it expires.
    expect(calls.filter((c) => c.url.includes('oauth/token'))).toHaveLength(1);
  });

  it('joins people as app users: no contact is created, and a guest is always a participant', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'booking';
    fakeMeetHour(liveAnswers('MHR2', 'guest-jwt'));
    const slot = kit.slots(nextWeekday()).slots.find((x) => x.available)!;
    const { booking, guestToken } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot.startsAt });
    await expect(kit.join(booking.id, guestToken)).rejects.toMatchObject({ code: 'too_early', extra: { startsAt: slot.startsAt } });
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

  it('schedules webinars with the webinar API, registers attendees and asks for webinar tokens', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'webinar';
    fakeMeetHour({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'webinar/schedule': { success: true, room: 'WEB1' },
      'webinar/registrants/create': { success: true },
      'webinar/token': (b: any) => ({ success: true, jwt: `web-${b.role}` }),
    });
    const { session } = await kit.createSession({ title: 'Launch', startsAt: new Date(Date.now() + 3_600_000).toISOString(), durationMin: 45, capacity: 500 });
    expect(calls.find((c) => c.url.includes('webinar/schedule'))!.body).toMatchObject({ title: 'Launch', timezone: 'UTC' });
    const { booking } = await kit.createBooking({ name: 'Ada Lovelace', email: 'ada@example.com', sessionId: session.id });
    expect(calls.find((c) => c.url.includes('registrants/create'))!.body).toEqual({ meeting_id: 'WEB1', first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com' });
    expect((await kit.hostJoin(session.id)).join.jwt).toBe('web-moderator');
    expect(calls.find((c) => c.url.includes('webinar/token'))!.body).toMatchObject({ room: 'WEB1', role: 'moderator' });
    expect(booking.paymentStatus).toBe('none');
  });

  it('lists the account contacts and recordings', async () => {
    liveMode();
    fakeMeetHour({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'customer/contacts': { success: true, contacts: [{ id: 7, first_name: 'Sam', last_name: 'Okafor', email: 'sam@example.com' }] },
      videorecordinglist: { success: true, meeting_recordings: [{ recording_name: 'Visit', recording_date: '2026-12-30', duration: '00:20:00', meeting_id: 'MHR1' }] },
    });
    expect(await kit.hostContacts()).toEqual({ contacts: [{ id: '7', name: 'Sam Okafor', email: 'sam@example.com' }] });
    expect(await kit.hostRecordings()).toEqual({ recordings: [{ name: 'Visit', date: '2026-12-30', duration: '00:20:00', meetingId: 'MHR1' }] });
    expect(calls.find((c) => c.url.includes('customer/contacts'))!.body).toEqual({ limit: 50, page: 1 });
  });
});

describe('webhooks', () => {
  it('accepts only correctly signed bodies, and join_meeting marks the session live', () => {
    const s = kit.overview().upcoming[0].session;
    const db = load();
    db.sessions.find((x) => x.id === s.id)!.meetingId = 'X';
    save(db);
    const body = JSON.stringify({ event_type: 'join_meeting', event_id: 'e1', data: { meeting_id: 'X' } });
    expect(() => kit.receiveWebhook(body, 'bad')).toThrow();
    expect(() => kit.receiveWebhook(body, null)).toThrow();
    expect(() => kit.receiveWebhook(body, mh.sign(body, 'other-secret'))).toThrow();
    expect(load().events).toHaveLength(0);
    expect(kit.receiveWebhook(body, mh.sign(body, 'demo-secret'))).toEqual({ ok: true });
    expect(load().events.at(-1)).toMatchObject({ type: 'join_meeting', verified: true, meetingId: 'X' });
    expect(load().sessions.find((x) => x.id === s.id)!.status).toBe('live');
  });

  it('signs with MEETHOUR_WEBHOOK_SECRET in live mode', () => {
    liveMode();
    process.env.MEETHOUR_WEBHOOK_SECRET = 'whk';
    const body = JSON.stringify({ event_type: 'test', event_id: 'e2', data: {} });
    expect(() => kit.receiveWebhook(body, mh.sign(body, 'demo-secret'))).toThrow();
    expect(kit.receiveWebhook(body, mh.sign(body, 'whk'))).toEqual({ ok: true });
  });
});
