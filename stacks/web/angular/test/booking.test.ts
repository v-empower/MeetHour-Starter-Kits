import { describe, expect, it, vi } from 'vitest';
import { calls, demoAnswer, fakeFetch, liveMode, nextWeekday } from './helpers';
import * as kit from '../src/server/service';
import * as mh from '../src/server/meethour';
import { theme, useCase } from '../src/server/kit';
import { load, update } from '../src/server/store';

const freeSlot = () => kit.slots(nextWeekday()).slots.find((s) => s.available)!.startsAt;

describe('booking and joining (demo mode)', () => {
  it('books a free slot, waits, is admitted and joins a demo meeting with the kit settings', async () => {
    fakeFetch({ 'starter-kits/demo/token': demoAnswer });
    const slot = freeSlot();
    const { booking, guestToken } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot });
    await expect(kit.createBooking({ name: 'Sam', email: 'sam@example.com', startsAt: slot })).rejects.toMatchObject({ code: 'taken', status: 409 });
    await expect(kit.join(booking.id, guestToken)).rejects.toMatchObject({ code: 'not_admitted', status: 409 });
    await expect(kit.join(booking.id, 'wrong-token')).rejects.toMatchObject({ code: 'not_found', status: 404 });
    expect(kit.checkin(booking.id, guestToken).booking.status).toBe('waiting');
    expect(kit.admit(booking.id).booking.status).toBe('admitted');
    const { join } = await kit.join(booking.id, guestToken);
    expect(join).toMatchObject({ demo: true, role: 'guest', meetingId: 'MH26123099', jwt: 'jwt-guest', domain: 'meethour.io', displayName: 'Jordan Reyes' });
    expect(join.joinUrl).toBe('https://meethour.io/MH26123099?pcode=pass1234&mt=jwt-guest');
    expect(join.conference.toolbar).toEqual(useCase().conference.toolbar);
    expect(join.scriptUrl).toBe('https://api.meethour.io/libs/v2.4.6/external_api.min.js');
    const demo = calls.find((c) => c.url.includes('demo/token'))!.body;
    expect(demo).toMatchObject({ role: 'guest', name: 'Jordan Reyes', lobby: false });
    expect(demo.ui_config.TOOLBAR_BUTTONS).toEqual(useCase().conference.toolbar);
    expect(demo.ui_config.ACCENT1_COLOR).toBe(theme().colors.primary);
    expect(demo.config).toMatchObject({ prejoinPageEnabled: true });
    expect(load().bookings.find((b) => b.id === booking.id)!.status).toBe('joined');
    // The host joins the same demo meeting (the session keeps the meeting id while it is valid).
    const host = await kit.hostJoin(booking.sessionId);
    expect(host.join.role).toBe('host');
    expect(calls.filter((c) => c.url.includes('demo/token')).at(-1)!.body).toMatchObject({ role: 'host', meeting_id: 'MH26123099' });
    expect(load().sessions.find((s) => s.id === booking.sessionId)!.status).toBe('live');
  });

  it('uses the demo answer\'s domain, and host and guests of a session share the demo meeting', async () => {
    fakeFetch({ 'starter-kits/demo/token': (body: any) => ({ ...demoAnswer(body), domain: 'meet.example.org', meeting_id: body.meeting_id ?? 'MHSHARED' }) });
    process.env['MEETHOUR_CONFERENCE_DOMAIN'] = 'conference.example.com';
    const waiting = kit.overview().waiting[0];
    kit.admit(waiting.booking.id);
    const host = (await kit.hostJoin(waiting.session.id)).join;
    expect(host).toMatchObject({ domain: 'meet.example.org', meetingId: 'MHSHARED', role: 'host' });
    expect(host.joinUrl).toBe('https://meet.example.org/MHSHARED?pcode=pass1234&mt=jwt-host');
    const r = await kit.createBooking({ name: 'Ada', email: 'ada@example.com', startsAt: freeSlot() });
    const session = r.session.id;
    const first = (await kit.hostJoin(session)).join.meetingId;
    kit.admit(r.booking.id);
    expect((await kit.join(r.booking.id, r.guestToken)).join.meetingId).toBe(first);
    expect(calls.at(-1)!.body).toMatchObject({ role: 'guest', meeting_id: first });
  });

  it('says demo meetings are unavailable when the portal refuses', async () => {
    fakeFetch({ 'starter-kits/demo/token': { success: false, reason: 'disabled', message: 'Demo meetings are switched off.', status: 403 } });
    const waiting = kit.overview().waiting[0];
    kit.admit(waiting.booking.id);
    await expect(kit.hostJoin(waiting.session.id)).rejects.toMatchObject({ message: 'Demo meetings are switched off.', code: 'disabled' });
  });

  it('answers a plain sentence when the demo endpoint is not there (404 without JSON)', async () => {
    mh.setFetch((async () => new Response('Not Found', { status: 404 })) as typeof fetch);
    const session = kit.overview().upcoming[0].session;
    const err = await kit.hostJoin(session.id).catch((e) => e);
    expect(err).toBeInstanceOf(mh.MeetHourError);
    expect(err).toMatchObject({ message: 'Demo meetings are not available right now.', code: 'unavailable', status: 503 });
  });

  it('asks for a new demo meeting when the old one is unknown', async () => {
    const session = kit.overview().upcoming[0].session;
    update((db) => { const s = db.sessions.find((x) => x.id === session.id)!; s.meetingId = 'OLD'; s.demoExpiresAt = new Date(Date.now() + 600_000).toISOString(); });
    fakeFetch({ 'starter-kits/demo/token': (body: any) => (body.meeting_id === 'OLD' ? { success: false, reason: 'unknown_meeting', message: 'Unknown meeting', status: 404 } : demoAnswer({ ...body, meeting_id: 'NEW1' })) });
    const { join } = await kit.hostJoin(session.id);
    expect(join.meetingId).toBe('NEW1');
    expect(calls).toHaveLength(2);
    expect(calls[1].body.meeting_id).toBeUndefined();
    expect(load().sessions.find((s) => s.id === session.id)!.meetingId).toBe('NEW1');
  });

  it('seeds a class timetable for group use cases and enforces seats', async () => {
    process.env['KIT_USE_CASE'] = 'classroom';
    const { sessions } = kit.sessions();
    expect(sessions.length).toBeGreaterThanOrEqual(3);
    const s = sessions[0];
    const r = await kit.createBooking({ name: 'Lena Fischer', email: 'lena@example.com', sessionId: s.id });
    expect(r.session.seatsLeft).toBe(s.seatsLeft - 1);
    expect(r.guestToken.length).toBeGreaterThanOrEqual(43);
    expect(load().bookings.find((b) => b.id === r.booking.id)!.tokenHash).not.toBe(r.guestToken);
    expect(JSON.stringify(r.booking)).not.toContain('tokenHash');
    update((db) => { db.sessions.find((x) => x.id === s.id)!.capacity = 4; });
    await expect(kit.createBooking({ name: 'Mateo', email: 'mateo@example.com', sessionId: s.id })).rejects.toMatchObject({ code: 'full', status: 409, message: useCase().copy.book['full'] });
    await expect(kit.createBooking({ name: 'Mateo', email: 'mateo@example.com', sessionId: 'nope' })).rejects.toMatchObject({ code: 'not_found', status: 404 });
  });

  it('validates name, e-mail and the slot', async () => {
    await expect(kit.createBooking({ name: '  ', email: 'a@b.co' })).rejects.toMatchObject({ code: 'invalid', status: 422 });
    await expect(kit.createBooking({ name: 'Jo', email: 'not-an-email' })).rejects.toMatchObject({ code: 'invalid', status: 422 });
    await expect(kit.createBooking({ name: 'Jo', email: 'jo@example.com' })).rejects.toMatchObject({ code: 'invalid_slot', status: 422 });
    await expect(kit.createBooking({ name: 'Jo', email: 'jo@example.com', startsAt: 'tomorrow' })).rejects.toMatchObject({ code: 'invalid_slot' });
    await expect(kit.createBooking({ name: 'Jo', email: 'jo@example.com', startsAt: `${nextWeekday()}T09:07:00Z` })).rejects.toMatchObject({ code: 'invalid_slot' });
    const r = await kit.createBooking({ name: 'x'.repeat(80), email: ' JO@Example.com ', startsAt: freeSlot(), notes: 'n'.repeat(900) });
    expect(r.booking.name).toHaveLength(60);
    expect(r.booking.email).toBe('jo@example.com');
    expect(r.booking.notes).toHaveLength(500);
    expect(r.booking.paymentStatus).toBe('none');
  });

  it('offers weekday slots 09:00-17:00 in the kit time zone, future only, taken ones unavailable', async () => {
    process.env['KIT_TIMEZONE'] = 'America/New_York';
    const day = nextWeekday(2);
    const r = kit.slots(day);
    expect(r.timezone).toBe('America/New_York');
    expect(r.slots).toHaveLength(16);
    const first = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }).format(new Date(r.slots[0].startsAt));
    expect(first).toBe('09:00');
    let saturday = new Date(Date.now() + 86_400_000);
    while (saturday.getUTCDay() !== 6) saturday = new Date(saturday.getTime() + 86_400_000);
    expect(kit.slots(saturday.toISOString().slice(0, 10)).slots).toEqual([]);
    expect(() => kit.slots('30-12-2026')).toThrow(expect.objectContaining({ code: 'invalid_date', status: 422 }));
    await kit.createBooking({ name: 'Jo', email: 'jo@example.com', startsAt: r.slots[2].startsAt });
    expect(kit.slots(day).slots[2].available).toBe(false);
  });

  it('joins one-to-one kits without admit any time in demo mode, on time in live mode', async () => {
    process.env['KIT_USE_CASE'] = 'booking';
    fakeFetch({ 'starter-kits/demo/token': demoAnswer });
    const r = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: freeSlot() });
    expect((await kit.join(r.booking.id, r.guestToken)).join.demo).toBe(true);

    liveMode();
    fakeFetch({ 'oauth/token': { access_token: 'at', expires_in: 3600 }, 'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR9', passcode: 'pw' } }, getjwt: { success: true, jwt: 'j' } });
    const live = await kit.createBooking({ name: 'Sam Okafor', email: 'sam@example.com', startsAt: freeSlot() });
    await expect(kit.join(live.booking.id, live.guestToken)).rejects.toMatchObject({ code: 'too_early', status: 409, extra: { startsAt: live.session.startsAt } });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.parse(live.session.startsAt) - 5 * 60_000));
    expect((await kit.join(live.booking.id, live.guestToken)).join.demo).toBe(false);
    vi.setSystemTime(new Date(Date.parse(live.session.startsAt) + 31 * 60_000));
    await expect(kit.join(live.booking.id, live.guestToken)).rejects.toMatchObject({ code: 'ended' });
    vi.useRealTimers();
  });

  it('queues support calls with no time; e-mail is optional', async () => {
    process.env['KIT_USE_CASE'] = 'support';
    const r = await kit.createBooking({ name: 'Lena', email: '' });
    expect(r.booking.status).toBe('waiting');
    expect(r.session.kind).toBe('queue');
    await expect(kit.createBooking({ name: 'Lena', email: 'bad' })).rejects.toMatchObject({ code: 'invalid' });
    expect(kit.overview().waiting.some((w) => w.booking.id === r.booking.id)).toBe(true);
  });

  it('does not let cancelled bookings join, and frees their seat', async () => {
    process.env['KIT_USE_CASE'] = 'classroom';
    const s = kit.sessions().sessions[0];
    const r = await kit.createBooking({ name: 'Lena', email: 'lena@example.com', sessionId: s.id });
    update((db) => { db.bookings.find((b) => b.id === r.booking.id)!.status = 'cancelled'; });
    await expect(kit.join(r.booking.id, r.guestToken)).rejects.toMatchObject({ code: 'cancelled', status: 409 });
    expect(kit.sessions().sessions[0].seatsLeft).toBe(s.seatsLeft);
  });

  it('seeds demo sample data for one-to-one kits once; live mode adds none', () => {
    const o = kit.overview();
    expect(o.upcoming).toHaveLength(2);
    expect(o.waiting).toHaveLength(1);
    expect(o.mode).toBe('demo');
    kit.ensureSeeded();
    expect(load().sessions).toHaveLength(2);
  });

  it('adds no sample data in live mode', () => {
    liveMode();
    expect(kit.overview().upcoming).toEqual([]);
    expect(kit.overview().mode).toBe('live');
  });

  it('lets the host add classes and webinars only', async () => {
    await expect(kit.createSession({ title: 'X', startsAt: new Date(Date.now() + 86_400_000).toISOString() })).rejects.toMatchObject({ code: 'invalid' });
    process.env['KIT_USE_CASE'] = 'webinar';
    await expect(kit.createSession({ title: '', startsAt: new Date().toISOString() })).rejects.toMatchObject({ code: 'invalid', status: 422 });
    const { session } = await kit.createSession({ title: 'Launch', startsAt: new Date(Date.now() + 86_400_000).toISOString(), durationMin: 1, capacity: 50 });
    expect(session).toMatchObject({ title: 'Launch', kind: 'webinar', durationMin: 5, capacity: 50, seatsLeft: 50, hasMeeting: false });
  });
});
