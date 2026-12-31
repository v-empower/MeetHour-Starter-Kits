const { afterEach, beforeEach, describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { useCase } = require('../api/lib/kit');
const mh = require('../api/lib/meethour');
const kit = require('../api/lib/service');
const { load, update } = require('../api/lib/store');
const { calls, cleanup, demoAnswer, fakeDemo, fakeFetch, firstFreeSlot, liveMode, nextWeekday, respond, sent, setup } = require('./helpers');

beforeEach(setup);
afterEach(() => {
  mock.timers.reset();
  cleanup();
});

/** Expect a KitError with this code (and status). */
async function rejectsWith(/** @type {() => unknown} */ fn, /** @type {string} */ code, /** @type {number} */ status = undefined) {
  await assert.rejects(async () => fn(), (/** @type {any} */ e) => {
    assert.ok(e instanceof kit.KitError, `expected a KitError, got ${e}`);
    assert.equal(e.code, code);
    if (status) assert.equal(e.status, status);
    return true;
  });
}

describe('booking and joining (demo mode)', () => {
  it('books a free slot, waits, is admitted and joins a demo meeting with the kit settings', async () => {
    fakeDemo();
    const slot = firstFreeSlot(kit);
    const { booking, guestToken } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: slot });
    assert.equal(booking.status, 'booked');
    assert.equal(booking.paymentStatus, 'none');
    await rejectsWith(() => kit.createBooking({ name: 'Sam', email: 'sam@example.com', startsAt: slot }), 'taken', 409);
    await rejectsWith(() => kit.join(booking.id, guestToken), 'not_admitted', 409);
    await rejectsWith(() => kit.join(booking.id, 'wrong-token'), 'not_found', 404);
    assert.equal(kit.checkin(booking.id, guestToken).booking.status, 'waiting');
    assert.equal(kit.admit(booking.id).booking.status, 'admitted');

    const { join } = await kit.join(booking.id, guestToken);
    assert.equal(join.meetingId, 'MH26123099');
    assert.equal(join.jwt, 'jwt-guest');
    assert.equal(join.demo, true);
    assert.equal(join.role, 'guest');
    assert.equal(join.displayName, 'Jordan Reyes');
    assert.equal(join.scriptUrl, 'https://api.meethour.io/libs/v2.4.6/external_api.min.js');
    assert.equal(join.joinUrl, 'https://meethour.io/MH26123099?pcode=pass1234&mt=jwt-guest');
    assert.deepEqual(join.conference.toolbar, useCase().conference.toolbar);
    assert.equal(load().bookings.find((b) => b.id === booking.id)?.status, 'joined');

    const body = sent('demo/token');
    assert.equal(body.role, 'guest');
    assert.deepEqual(body.ui_config.TOOLBAR_BUTTONS, useCase().conference.toolbar);
    assert.equal(body.ui_config.applyMeetingSettings, 'true');
    assert.equal(body.config.prejoinPageEnabled, true);
    assert.ok(body.options.includes('ALLOW_GUEST'));
    assert.equal(body.meeting_id, undefined); // a new demo meeting
    assert.equal(body.lobby, false);

    // The host joins the same demo meeting.
    const host = await kit.hostJoin(booking.sessionId);
    assert.equal(host.join.meetingId, 'MH26123099');
    assert.equal(host.join.role, 'host');
    assert.equal(sent('demo/token').meeting_id, 'MH26123099');
    assert.equal(sent('demo/token').role, 'host');
    assert.equal(load().sessions.find((s) => s.id === booking.sessionId)?.status, 'live');
  });

  it('says demo meetings are unavailable when the portal refuses', async () => {
    fakeFetch({ 'starter-kits/demo/token': respond({ success: false, reason: 'unavailable', message: 'Demo meetings are not available right now.' }, 503) });
    const waiting = kit.overview().waiting[0];
    kit.admit(waiting.booking.id);
    await assert.rejects(() => kit.hostJoin(waiting.session.id), (e) => e instanceof mh.MeetHourError && e.status === 503 && e.code === 'unavailable');
  });

  it('says so in plain words when the demo endpoint is not there or Meet Hour cannot be reached', async () => {
    fakeFetch({ 'starter-kits/demo/token': respond('<html>Not Found</html>', 404) });
    const session = kit.overview().upcoming[0].session;
    await assert.rejects(() => kit.hostJoin(session.id), (/** @type {any} */ e) => e.code === 'unavailable' && e.message === 'Demo meetings are not available right now.');
    mh.setFetch(async () => { throw new TypeError('fetch failed'); });
    await assert.rejects(() => kit.hostJoin(session.id), (/** @type {any} */ e) => e instanceof mh.MeetHourError && e.code === 'unreachable');
  });

  it('asks for a new demo meeting when the old one is unknown', async () => {
    let asked = 0;
    fakeFetch({ 'starter-kits/demo/token': (/** @type {any} */ body) => {
      asked++;
      if (body.meeting_id) return respond({ success: false, reason: 'unknown_meeting', message: 'Gone' }, 404);
      return { success: true, meeting_id: 'MHNEW', passcode: 'p', jwt: 'j', domain: '', api_key: null, expires_at: new Date(Date.now() + 600_000).toISOString() };
    } });
    update((db) => { db.sessions.push({ id: 's_old', title: 'T', kind: 'slot', startsAt: new Date().toISOString(), durationMin: 30, capacity: 1, status: 'scheduled', createdAt: new Date().toISOString(), meetingId: 'MHOLD', demoExpiresAt: new Date(Date.now() + 300_000).toISOString() }); });
    const { join } = await kit.hostJoin('s_old');
    assert.equal(asked, 2);
    assert.equal(join.meetingId, 'MHNEW');
    assert.equal(join.domain, 'meethour.io');
    assert.equal(join.apiKey, '');
  });

  it('uses the demo answer domain for the join, the link and the embed, and one meeting for host and guests', async () => {
    process.env.MEETHOUR_CONFERENCE_DOMAIN = 'video.example.com';
    fakeFetch({ 'starter-kits/demo/token': (/** @type {any} */ body) => ({ ...demoAnswer(body), domain: 'demo.meethour.io' }) });
    const waiting = kit.overview().waiting[0];
    kit.admit(waiting.booking.id);
    const host = (await kit.hostJoin(waiting.session.id)).join;
    assert.equal(host.domain, 'demo.meethour.io');
    assert.ok(host.joinUrl.startsWith('https://demo.meethour.io/MH26123099?'));
    const second = (await kit.hostJoin(waiting.session.id)).join;
    assert.equal(second.meetingId, host.meetingId);
    assert.equal(sent('demo/token').meeting_id, host.meetingId);
  });

  it('asks for a new demo meeting when the kept one is about to expire', async () => {
    fakeDemo();
    update((db) => { db.sessions.push({ id: 's_exp', title: 'T', kind: 'slot', startsAt: new Date().toISOString(), durationMin: 30, capacity: 1, status: 'scheduled', createdAt: new Date().toISOString(), meetingId: 'MHOLD', demoExpiresAt: new Date(Date.now() + 10_000).toISOString() }); });
    await kit.hostJoin('s_exp');
    assert.equal(sent('demo/token').meeting_id, undefined);
  });

  it('seeds a class timetable for group use cases and enforces seats', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const { sessions } = kit.sessions();
    assert.ok(sessions.length >= 3);
    const s = sessions[0];
    assert.equal(s.capacity, 30);
    assert.equal(s.seatsLeft, 27); // three sample bookings
    const r = await kit.createBooking({ name: 'Lena Fischer', email: 'lena@example.com', sessionId: s.id });
    assert.equal(r.session.seatsLeft, s.seatsLeft - 1);
    const stored = load().bookings.find((b) => b.id === r.booking.id);
    assert.notEqual(stored?.tokenHash, r.guestToken);
    assert.equal(stored?.tokenHash, createHash('sha256').update(r.guestToken).digest('hex'));
    assert.ok(r.guestToken.length >= 43);
    assert.match(r.guestToken, /^[A-Za-z0-9_-]+$/);
    update((db) => { /** @type {any} */ (db.sessions.find((x) => x.id === s.id)).capacity = 4; });
    await rejectsWith(() => kit.createBooking({ name: 'Mateo', email: 'mateo@example.com', sessionId: s.id }), 'full', 409);
    await rejectsWith(() => kit.createBooking({ name: 'Mateo', email: 'mateo@example.com', sessionId: 'nope' }), 'not_found', 404);
  });

  it('says "full" in the use case words', async () => {
    process.env.KIT_USE_CASE = 'webinar';
    const s = kit.sessions().sessions[0];
    update((db) => { /** @type {any} */ (db.sessions.find((x) => x.id === s.id)).capacity = 3; });
    await assert.rejects(() => kit.createBooking({ name: 'Aiko', email: 'aiko@example.com', sessionId: s.id }), (/** @type {any} */ e) => e.code === 'full' && e.message === 'Registration is full');
  });

  it('puts queue bookings straight into the waiting room, e-mail optional', async () => {
    process.env.KIT_USE_CASE = 'support';
    const r = await kit.createBooking({ name: 'Sam Okafor' });
    assert.equal(r.booking.status, 'waiting');
    assert.equal(r.session.kind, 'queue');
    assert.ok(Math.abs(Date.parse(r.session.startsAt) - Date.now()) < 5000);
    await rejectsWith(() => kit.createBooking({ name: 'Sam', email: 'not-an-email' }), 'invalid', 422);
    assert.ok(kit.overview().waiting.some((w) => w.booking.id === r.booking.id));
  });

  it('validates name, e-mail and the slot', async () => {
    await rejectsWith(() => kit.createBooking({ name: '  ', email: 'a@b.co' }), 'invalid', 422);
    await rejectsWith(() => kit.createBooking({ name: 'Jo', email: 'not-an-email' }), 'invalid', 422);
    await rejectsWith(() => kit.createBooking({ name: 'Jo', email: 'jo@example.com' }), 'invalid_slot', 422);
    await rejectsWith(() => kit.createBooking({ name: 'Jo', email: 'jo@example.com', startsAt: 'tomorrow' }), 'invalid_slot', 422);
    await rejectsWith(() => kit.createBooking({ name: 'Jo', email: 'jo@example.com', startsAt: `${nextWeekday()}T09:07:00Z` }), 'invalid_slot', 422);
    const r = await kit.createBooking({ name: 'é'.repeat(80), email: ' JO@Example.com ', startsAt: firstFreeSlot(kit), notes: 'n'.repeat(900) });
    assert.equal([...r.booking.name].length, 60);
    assert.equal(r.booking.email, 'jo@example.com');
    assert.equal(r.booking.notes.length, 500);
  });

  it('offers weekday slots from 09:00 to 17:00 in the kit time zone, future only, taken ones unavailable', async () => {
    const monday = new Date();
    monday.setUTCDate(monday.getUTCDate() + ((8 - monday.getUTCDay()) % 7 || 7));
    monday.setUTCHours(6, 0, 0, 0); // a Monday, 06:00 UTC
    mock.timers.enable({ apis: ['Date'], now: monday.getTime() });
    process.env.KIT_TIMEZONE = 'America/New_York';
    const day = monday.toISOString().slice(0, 10);
    const r = kit.slots(day);
    assert.equal(r.timezone, 'America/New_York');
    assert.equal(r.slots.length, 16); // 30-minute visits, 09:00-17:00
    const ny = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', weekday: 'short' });
    assert.equal(ny.format(new Date(r.slots[0].startsAt)), 'Mon 09:00');
    assert.equal(ny.format(new Date(Date.parse(r.slots[15].startsAt))), 'Mon 16:30');
    assert.match(r.slots[0].startsAt, /\.000Z$/);
    const saturday = new Date(monday.getTime() + 5 * 86_400_000).toISOString().slice(0, 10);
    assert.deepEqual(kit.slots(saturday).slots, []);
    await kit.createBooking({ name: 'Jo', email: 'jo@example.com', startsAt: r.slots[2].startsAt });
    assert.equal(kit.slots(day).slots[2].available, false);
    // Later the same day only the times still ahead are offered.
    mock.timers.setTime(monday.getTime() + 8 * 3_600_000); // 14:00 UTC = 09:00 New York
    assert.equal(kit.slots(day).slots.length, 15);
    await rejectsWith(() => kit.slots('2026-02-31'), 'invalid_date', 422);
    await rejectsWith(() => kit.slots(''), 'invalid_date', 422);
  });

  it('lets kits without admit join any time in demo mode', async () => {
    process.env.KIT_USE_CASE = 'booking';
    fakeDemo();
    const r = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: firstFreeSlot(kit) });
    assert.equal((await kit.join(r.booking.id, r.guestToken)).join.role, 'guest');
  });

  it('shows the host who is waiting, what is coming and the latest events', () => {
    const o = kit.overview();
    assert.equal(o.mode, 'demo');
    assert.equal(o.waiting.length, 1);
    assert.equal(o.upcoming.length, 2);
    assert.deepEqual(o.events, []);
    assert.deepEqual(o.orders, []);
    assert.equal(o.waiting[0].booking.tokenHash, undefined);
  });

  it('lets the host add sessions to group and webinar kits only', async () => {
    const start = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await rejectsWith(() => kit.createSession({ title: 'Extra', startsAt: start }), 'invalid', 422);
    process.env.KIT_USE_CASE = 'classroom';
    const { session } = await kit.createSession({ title: 'Algebra', startsAt: start, durationMin: 2, capacity: 99999 });
    assert.deepEqual([session.title, session.durationMin, session.capacity, session.kind], ['Algebra', 5, 10000, 'group']);
    await rejectsWith(() => kit.createSession({ title: 'Algebra', startsAt: new Date(Date.now() - 3_600_000).toISOString() }), 'invalid', 422);
    const defaults = (await kit.createSession({ title: 'Defaults', startsAt: start })).session;
    assert.deepEqual([defaults.durationMin, defaults.capacity], [45, 30]);
    await rejectsWith(() => kit.admit('b_nope'), 'not_found', 404);
    await rejectsWith(() => kit.hostJoin('s_nope'), 'not_found', 404);
  });

  it('joins people as app users only: the guest join takes no id or role from the request', () => {
    assert.equal(kit.join.length, 2);
    assert.equal(calls.length, 0);
  });

  it('marks sessions ended once their time is over', async () => {
    liveMode();
    process.env.KIT_USE_CASE = 'classroom';
    update((db) => { db.seeded = 'yes'; db.sessions.push({ id: 's_past', title: 'Past', kind: 'group', startsAt: new Date(Date.now() - 7_200_000).toISOString(), durationMin: 30, capacity: 5, status: 'scheduled', createdAt: '' }); });
    assert.deepEqual(kit.sessions().sessions, []);
    assert.equal(kit.publicSession(load().sessions[0], load()).status, 'ended');
  });
});
