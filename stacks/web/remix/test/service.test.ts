// The kit's logic (app/.server/service.ts) with Meet Hour and the demo token service faked: themes, the conference
// settings layers, booking and joining in demo mode, live-mode request bodies (app users, never contacts), webhooks.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { contrast, tokens } from '../app/.server/theme';
import { catalog, theme, useCase } from '../app/.server/kit';
import * as mh from '../app/.server/meethour';
import * as look from '../app/.server/conference';
import * as kit from '../app/.server/service';
import { load } from '../app/.server/store';

let dir = '';
const calls: { url: string; body: any }[] = [];

function fakeFetch(answers: Record<string, any>) {
  mh.setFetch((async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), body });
    const key = Object.keys(answers).find((k) => String(url).includes(k));
    const answer = key ? answers[key] : { success: false, message: 'no fake' };
    return new Response(JSON.stringify(typeof answer === 'function' ? answer(body) : answer), { status: answer?.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch);
}

const demoAnswer = (body: any) => ({
  success: true, meeting_id: body.meeting_id ?? 'MH26123099', passcode: 'pass1234', jwt: `jwt-${body.role}`, domain: 'meethour.io', api_key: 'key',
  starts_at: new Date().toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kit-'));
  process.env.KIT_STORE_PATH = join(dir, 'store.json');
  for (const k of ['MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD', 'KIT_THEME', 'KIT_USE_CASE', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'KIT_PRICE', 'KIT_CURRENCY']) delete process.env[k];
  calls.length = 0;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('themes', () => {
  it('reads all 22 dashboard themes', () => {
    expect(catalog().themes).toHaveLength(22);
    expect(theme().key).toBe('clinic');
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
  it('sends config only when the kit uses its own Config Settings (live mode)', () => {
    process.env.MEETHOUR_CLIENT_ID = 'id'; process.env.MEETHOUR_CLIENT_SECRET = 's'; process.env.MEETHOUR_USERNAME = 'u'; process.env.MEETHOUR_PASSWORD = 'p';
    expect(look.settings().configSource).toBe('account');
    expect(look.configFor()).toBeUndefined();
    look.saveHostChoice({ configSource: 'kit' });
    expect(look.configFor()).toMatchObject({ prejoinPageEnabled: true });
  });
});

describe('booking and joining (demo mode)', () => {
  it('books a free slot, waits, is admitted and joins a demo meeting with the kit settings', async () => {
    fakeFetch({ 'starter-kits/demo/token': demoAnswer });
    const day = new Date(Date.now() + 86_400_000 * (new Date().getDay() >= 5 ? 3 : 1)).toISOString().slice(0, 10);
    const slot = kit.slots(day).slots.find((s) => s.available)!;
    const { booking, guestToken } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    await expect(kit.createBooking({ name: 'Sam', email: 'sam@example.com', startsAt: slot.startsAt })).rejects.toMatchObject({ code: 'taken' });
    await expect(kit.join(booking.id, guestToken)).rejects.toMatchObject({ code: 'not_admitted' });
    await expect(kit.join(booking.id, 'wrong-token')).rejects.toMatchObject({ status: 404 });
    kit.checkin(booking.id, guestToken);
    kit.admit(booking.id);
    const { join } = await kit.join(booking.id, guestToken);
    expect(join).toMatchObject({ meetingId: 'MH26123099', jwt: 'jwt-guest', demo: true, role: 'guest' });
    expect(join.conference.toolbar).toEqual(useCase().conference.toolbar);
    const sent = calls.find((c) => c.url.includes('demo/token'))!.body;
    expect(sent.ui_config.TOOLBAR_BUTTONS).toEqual(useCase().conference.toolbar);
    expect(sent.config).toMatchObject({ prejoinPageEnabled: true });
    expect(sent.options).toContain('ALLOW_GUEST');
    // The host joins the same demo meeting.
    const host = await kit.hostJoin(booking.sessionId);
    expect(host.join.meetingId).toBe('MH26123099');
    expect(calls.at(-1)!.body.meeting_id).toBe('MH26123099');
  });

  it('says demo meetings are unavailable when the portal refuses', async () => {
    fakeFetch({ 'starter-kits/demo/token': { success: false, reason: 'unavailable', message: 'Demo meetings are not available right now.', status: 503 } });
    const { overview } = { overview: kit.overview() };
    const waiting = overview.waiting[0];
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
  });
});

describe('live mode', () => {
  it('schedules the meeting with the use case options and sends ui_config to Generate JWT', async () => {
    process.env.MEETHOUR_CLIENT_ID = 'id'; process.env.MEETHOUR_CLIENT_SECRET = 's'; process.env.MEETHOUR_USERNAME = 'u'; process.env.MEETHOUR_PASSWORD = 'p';
    fakeFetch({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR1', passcode: 'pw' } },
      getjwt: { success: true, jwt: 'live-jwt' },
    });
    const day = new Date(Date.now() + 86_400_000 * (new Date().getDay() >= 5 ? 3 : 1)).toISOString().slice(0, 10);
    const slot = kit.slots(day).slots.find((s) => s.available)!;
    const { booking } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot.startsAt });
    const schedule = calls.find((c) => c.url.includes('schedulemeeting'))!.body;
    expect(schedule.options).toEqual(useCase().conference.meeting_options);
    expect(schedule.meeting_date).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    const host = await kit.hostJoin(booking.sessionId);
    expect(host.join.jwt).toBe('live-jwt');
    const jwtBody = calls.find((c) => c.url.includes('getjwt'))!.body;
    expect(jwtBody).toMatchObject({ meeting_id: 'MHR1', is_host: 1, app_user_id: 'host', role: 'moderator' });
    expect(jwtBody.contact_id).toBeUndefined();
    expect(host.join.joinUrl).toBe('https://meethour.io/MHR1?pcode=pw&mt=live-jwt');
    expect(jwtBody.ui_config.TOOLBAR_BUTTONS).toEqual(useCase().conference.toolbar);
    expect(jwtBody.config).toBeUndefined(); // the account's Config Settings apply
  });

  it('joins people as app users: no contact is created, and a guest is always a participant', async () => {
    process.env.MEETHOUR_CLIENT_ID = 'id'; process.env.MEETHOUR_CLIENT_SECRET = 's'; process.env.MEETHOUR_USERNAME = 'u'; process.env.MEETHOUR_PASSWORD = 'p';
    process.env.KIT_USE_CASE = 'booking';
    fakeFetch({
      'oauth/token': { access_token: 'at', expires_in: 3600 },
      'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR2', passcode: 'pw' } },
      getjwt: { success: true, jwt: 'guest-jwt' },
    });
    const slot = kit.slots(new Date(Date.now() + 86_400_000 * (new Date().getDay() >= 5 ? 3 : 1)).toISOString().slice(0, 10)).slots.find((x) => x.available)!;
    const { booking, guestToken } = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot.startsAt });
    vi.setSystemTime(new Date(Date.parse(slot.startsAt) - 5 * 60_000));
    const { join } = await kit.join(booking.id, guestToken);
    vi.useRealTimers();
    const body = calls.find((c) => c.url.includes('getjwt'))!.body;
    expect(body).toMatchObject({ meeting_id: 'MHR2', app_user_id: `guest-${booking.id}`, app_user_name: 'Priya Nair', app_user_email: 'priya@example.com', is_host: 0, role: 'participant' });
    expect(body.contact_id).toBeUndefined();
    expect(join.role).toBe('guest');
    const schedule = calls.find((c) => c.url.includes('schedulemeeting'))!.body;
    expect(schedule.attend).toBeUndefined();
    expect(calls.some((c) => c.url.includes('addcontact'))).toBe(false);
    // The guest join has no way to ask for another id or role: they come from the booking, never from the request.
    expect(kit.join.length).toBe(2);
  });
});

describe('webhooks', () => {
  it('accepts only correctly signed bodies', () => {
    const body = JSON.stringify({ event_type: 'join_meeting', event_id: 'e1', data: { meeting_id: 'X' } });
    expect(() => kit.receiveWebhook(body, 'bad')).toThrow();
    expect(() => kit.receiveWebhook(body, null)).toThrow();
    expect(kit.receiveWebhook(body, mh.sign(body, 'demo-secret'))).toEqual({ ok: true });
    expect(load().events.at(-1)).toMatchObject({ type: 'join_meeting', verified: true, meetingId: 'X' });
  });
});
