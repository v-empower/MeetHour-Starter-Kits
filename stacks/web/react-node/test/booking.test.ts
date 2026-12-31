import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { useCase } from '../server/lib/kit';
import * as mh from '../server/lib/meethour';
import * as kit from '../server/lib/service';
import { load, update } from '../server/lib/store';
import { calls, demoAnswer, fakeFetch, liveMode, nextWeekday, setupKit } from './helpers';

setupKit();

describe('slots (one-to-one)', () => {
  it('offers every durationMin from 09:00 to 17:00 on weekdays, in the kit time zone', () => {
    const day = nextWeekday();
    const { slots, timezone } = kit.slots(day);
    expect(timezone).toBe('UTC');
    expect(slots).toHaveLength(16); // 30-minute visits
    expect(slots[0].startsAt).toBe(`${day}T09:00:00.000Z`);
    expect(slots.at(-1)!.startsAt).toBe(`${day}T16:30:00.000Z`);
    process.env.KIT_TIMEZONE = 'America/New_York';
    expect(new Date(kit.slots(day).slots[0].startsAt).getUTCHours()).toBeGreaterThanOrEqual(13);
  });
  it('has nothing on weekends or in the past, and refuses bad dates', () => {
    const d = new Date(Date.now() + 86_400_000);
    while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1);
    expect(kit.slots(d.toISOString().slice(0, 10)).slots).toEqual([]);
    expect(kit.slots('2020-01-06').slots).toEqual([]);
    expect(() => kit.slots('tomorrow')).toThrow(expect.objectContaining({ code: 'invalid_date', status: 422 }));
  });
});

describe('booking and joining (demo mode)', () => {
  it('books a free slot, refuses a clash, waits, is admitted and joins a demo meeting with the kit settings', async () => {
    fakeFetch({ 'starter-kits/demo/token': demoAnswer });
    const slot = kit.slots(nextWeekday()).slots.find((s) => s.available)!;
    const { booking, session, guestToken } = await kit.createBooking({ name: 'Jordan Reyes', email: 'Jordan@Example.com', startsAt: slot.startsAt });
    expect(booking).toMatchObject({ status: 'booked', email: 'jordan@example.com', paymentStatus: 'none' });
    expect(session).toMatchObject({ kind: 'slot', capacity: 1, seatsLeft: 0 });
    expect(guestToken.length).toBeGreaterThanOrEqual(43);
    expect(kit.slots(slot.startsAt.slice(0, 10)).slots.find((s) => s.startsAt === slot.startsAt)!.available).toBe(false);
    await expect(kit.createBooking({ name: 'Sam', email: 'sam@example.com', startsAt: slot.startsAt })).rejects.toMatchObject({ code: 'taken', status: 409 });
    await expect(kit.createBooking({ name: 'Sam', email: 'sam@example.com', startsAt: '2020-01-06T09:00:00Z' })).rejects.toMatchObject({ code: 'invalid_slot', status: 422 });
    await expect(kit.join(booking.id, guestToken)).rejects.toMatchObject({ code: 'not_admitted', status: 409 });
    await expect(kit.join(booking.id, 'wrong-token')).rejects.toMatchObject({ status: 404 });
    expect(kit.checkin(booking.id, guestToken).booking.status).toBe('waiting');
    expect(kit.admit(booking.id).booking.status).toBe('admitted');
    const { join } = await kit.join(booking.id, guestToken);
    expect(join).toMatchObject({ meetingId: 'MH26123099', jwt: 'jwt-guest', demo: true, role: 'guest', displayName: 'Jordan Reyes',
      joinUrl: 'https://meethour.io/MH26123099?pcode=pass1234&mt=jwt-guest' });
    expect(join.conference.toolbar).toEqual(useCase().conference.toolbar);
    expect((await kit.getBooking(booking.id, guestToken)).booking.status).toBe('joined');
    const sent = calls.find((c) => c.url.includes('demo/token'))!.body;
    expect(sent).toMatchObject({ role: 'guest', name: 'Jordan Reyes', lobby: false });
    expect(sent.ui_config.TOOLBAR_BUTTONS).toEqual(useCase().conference.toolbar);
    expect(sent.ui_config.applyMeetingSettings).toBe('true');
    expect(sent.config).toMatchObject({ prejoinPageEnabled: true });
    expect(sent.options).toContain('ALLOW_GUEST');
    // The host joins the same demo meeting.
    const host = await kit.hostJoin(booking.sessionId);
    expect(host.join).toMatchObject({ meetingId: 'MH26123099', role: 'host', jwt: 'jwt-host' });
    expect(calls.at(-1)!.body).toMatchObject({ meeting_id: 'MH26123099', role: 'host' });
  });

  it('uses the conference domain of the demo answer, and host and guests share its meeting', async () => {
    process.env.MEETHOUR_CONFERENCE_DOMAIN = 'video.example.com';
    fakeFetch({ 'demo/token': (body: any) => ({ ...demoAnswer(body), domain: 'demo.meethour.io' }) });
    const waiting = kit.overview().waiting[0];
    const host = (await kit.hostJoin(waiting.session.id)).join;
    expect(host).toMatchObject({ domain: 'demo.meethour.io', role: 'host', joinUrl: 'https://demo.meethour.io/MH26123099?pcode=pass1234&mt=jwt-host' });
    expect(calls.at(-1)!.body).toMatchObject({ role: 'host' });
    kit.admit(waiting.booking.id);
    update((db) => { db.bookings.find((b) => b.id === waiting.booking.id)!.tokenHash = createHash('sha256').update('tok').digest('hex'); });
    const guest = (await kit.join(waiting.booking.id, 'tok')).join;
    expect(guest).toMatchObject({ domain: 'demo.meethour.io', role: 'guest', meetingId: host.meetingId });
    expect(calls.at(-1)!.body).toMatchObject({ role: 'guest', meeting_id: host.meetingId });
    delete process.env.MEETHOUR_CONFERENCE_DOMAIN;
  });

  it('keeps only the hash of the guest token', async () => {
    const slot = kit.slots(nextWeekday()).slots[0];
    const r = await kit.createBooking({ name: 'Lena Fischer', email: 'lena@example.com', startsAt: slot.startsAt });
    const stored = load().bookings.find((b) => b.id === r.booking.id)!;
    expect(stored.tokenHash).not.toContain(r.guestToken);
    expect(JSON.stringify(load())).not.toContain(r.guestToken);
    expect('tokenHash' in r.booking).toBe(false);
  });

  it('checks the name and e-mail', async () => {
    const slot = kit.slots(nextWeekday()).slots[0];
    await expect(kit.createBooking({ name: ' ', email: 'a@b.co', startsAt: slot.startsAt })).rejects.toMatchObject({ code: 'invalid', status: 422 });
    await expect(kit.createBooking({ name: 'Sam', email: 'nope', startsAt: slot.startsAt })).rejects.toMatchObject({ code: 'invalid', status: 422 });
    const r = await kit.createBooking({ name: 'x'.repeat(80), email: 'a@b.co', startsAt: slot.startsAt });
    expect(r.booking.name).toHaveLength(60);
  });

  it('gets a new demo meeting when the old one is unknown to the portal', async () => {
    let n = 0;
    fakeFetch({ 'demo/token': (body: any) => (body.meeting_id && n++ === 0 ? { success: false, reason: 'unknown_meeting', message: 'Meeting ended', status: 404 } : demoAnswer({ ...body, meeting_id: body.meeting_id ?? 'MHNEW' })) });
    const waiting = kit.overview().waiting[0];
    update((db) => { const s = db.sessions.find((x) => x.id === waiting.session.id)!; s.meetingId = 'MHOLD'; s.demoExpiresAt = new Date(Date.now() + 300_000).toISOString(); });
    const { join } = await kit.hostJoin(waiting.session.id);
    expect(join.meetingId).toBe('MHNEW');
    expect(calls.filter((c) => c.url.includes('demo/token')).map((c) => c.body.meeting_id)).toEqual(['MHOLD', undefined]);
    expect(load().sessions.find((s) => s.id === waiting.session.id)!.meetingId).toBe('MHNEW');
  });

  it('says demo meetings are unavailable when the portal refuses', async () => {
    fakeFetch({ 'starter-kits/demo/token': { success: false, reason: 'unavailable', message: 'Demo meetings are off.', status: 503 } });
    const waiting = kit.overview().waiting[0];
    kit.admit(waiting.booking.id);
    await expect(kit.hostJoin(waiting.session.id)).rejects.toBeInstanceOf(mh.MeetHourError);
    fakeFetch({ 'starter-kits/demo/token': { status: 404 } });
    await expect(kit.hostJoin(waiting.session.id)).rejects.toMatchObject({ message: 'Demo meetings are not available right now.', status: 503 });
  });

  it('seeds a class timetable for group use cases and enforces seats (409 full)', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const { sessions } = kit.sessions();
    expect(sessions.length).toBeGreaterThanOrEqual(3);
    const s = sessions[0];
    const r = await kit.createBooking({ name: 'Lena Fischer', email: 'lena@example.com', sessionId: s.id });
    expect(r.session.seatsLeft).toBe(s.seatsLeft - 1);
    update((db) => { db.sessions.find((x) => x.id === s.id)!.capacity = 4; }); // 3 sample guests + Lena
    await expect(kit.createBooking({ name: 'Sam Okafor', email: 'sam@example.com', sessionId: s.id })).rejects.toMatchObject({ code: 'full', status: 409 });
    await expect(kit.createBooking({ name: 'Sam Okafor', email: 'sam@example.com', sessionId: 's_missing' })).rejects.toMatchObject({ code: 'not_found', status: 404 });
  });

  it('queues support calls: no e-mail needed, waiting at once, joined after the host admits', async () => {
    process.env.KIT_USE_CASE = 'support';
    fakeFetch({ 'demo/token': demoAnswer });
    const r = await kit.createBooking({ name: 'Mateo García' });
    expect(r.booking.status).toBe('waiting');
    expect(r.session.kind).toBe('queue');
    expect(kit.overview().waiting.some((w) => w.booking.id === r.booking.id)).toBe(true);
    await expect(kit.join(r.booking.id, r.guestToken)).rejects.toMatchObject({ code: 'not_admitted' });
    kit.admit(r.booking.id);
    expect((await kit.join(r.booking.id, r.guestToken)).join.role).toBe('guest');
  });

  it('lets guests join any time in demo mode, and from 10 minutes before the start in live mode', async () => {
    process.env.KIT_USE_CASE = 'booking';
    fakeFetch({ 'demo/token': demoAnswer, 'oauth/token': { access_token: 'at', expires_in: 3600 }, schedulemeeting: { success: true, data: { meeting_id: 'MHR9' } }, getjwt: { success: true, jwt: 'j' } });
    const slot = kit.slots(nextWeekday()).slots.at(-1)!;
    const demo = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot.startsAt });
    expect((await kit.join(demo.booking.id, demo.guestToken)).join.demo).toBe(true);
    liveMode();
    const slot2 = kit.slots(nextWeekday()).slots.at(-2)!;
    const live = await kit.createBooking({ name: 'Sam Okafor', email: 'sam@example.com', startsAt: slot2.startsAt });
    await expect(kit.join(live.booking.id, live.guestToken)).rejects.toMatchObject({ code: 'too_early', status: 409, extra: { startsAt: slot2.startsAt } });
    vi.setSystemTime(new Date(Date.parse(slot2.startsAt) - 9 * 60_000));
    expect((await kit.join(live.booking.id, live.guestToken)).join.demo).toBe(false);
    vi.setSystemTime(new Date(Date.parse(slot2.startsAt) + 31 * 60_000));
    await expect(kit.join(live.booking.id, live.guestToken)).rejects.toMatchObject({ code: 'ended' });
    vi.useRealTimers();
  });

  it('lets the host add sessions for group and webinar use cases only', async () => {
    const start = new Date(Date.now() + 3_600_000).toISOString();
    await expect(kit.createSession({ title: 'Yoga', startsAt: start })).rejects.toMatchObject({ code: 'invalid', status: 422 });
    process.env.KIT_USE_CASE = 'webinar';
    const { session } = await kit.createSession({ title: 'Launch', startsAt: start, durationMin: 2, capacity: 0 });
    expect(session).toMatchObject({ title: 'Launch', kind: 'webinar', durationMin: 5, capacity: useCase().session.capacity });
    await expect(kit.createSession({ title: '', startsAt: start })).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('silent observer (quality review)', () => {
  it('joins with the ghost toolbar; in demo mode as a visible guest', async () => {
    process.env.KIT_USE_CASE = 'quality-review';
    fakeFetch({ 'demo/token': demoAnswer });
    const s = kit.overview().upcoming[0].session;
    const { join } = await kit.observe(s.id, 'Dana');
    expect(join).toMatchObject({ role: 'observer', observerVisible: true, displayName: 'Dana' });
    expect(join.conference.toolbar).toEqual(kit.GHOST_TOOLBAR);
    expect(join.conference.featureFlags).toMatchObject({ 'recording.enabled': false, 'invite.enabled': false, 'live-streaming.enabled': false });
    expect(join.conference.featureFlags).not.toHaveProperty('chat.enabled');
    const sent = calls.at(-1)!.body;
    expect(sent).toMatchObject({ role: 'guest', name: 'Dana (observer)' });
    expect(sent.ui_config.TOOLBAR_BUTTONS).toEqual(kit.GHOST_TOOLBAR);
    expect(sent.ui_config.applyMeetingSettings).toBe('true');
    expect((await kit.observe(s.id)).join.displayName).toBe('Quality reviewer');
  });
  it('is only there for use cases with an observer', async () => {
    const s = kit.overview().upcoming[0].session;
    await expect(kit.observe(s.id)).rejects.toMatchObject({ code: 'not_found', status: 404 });
    process.env.KIT_USE_CASE = 'quality-review';
    await expect(kit.observe('s_missing')).rejects.toMatchObject({ status: 404 });
  });
});
