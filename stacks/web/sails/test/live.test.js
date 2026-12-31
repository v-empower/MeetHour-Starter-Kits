// Live mode: the Meet Hour API v1.2 calls and their payloads (contract/kit-api.md › Meet Hour calls).
const { afterEach, beforeEach, describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const { useCase } = require('../api/lib/kit');
const mh = require('../api/lib/meethour');
const look = require('../api/lib/conference');
const kit = require('../api/lib/service');
const { calls, cleanup, fakeLive, firstFreeSlot, liveMode, respond, sent, setup } = require('./helpers');

beforeEach(() => {
  setup();
  liveMode();
});
afterEach(() => {
  mock.timers.reset();
  cleanup();
});

describe('live mode', () => {
  it('schedules the meeting with the use case options and sends ui_config to Generate JWT for the host', async () => {
    fakeLive();
    const { booking } = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: firstFreeSlot(kit) });
    const schedule = sent('schedulemeeting');
    assert.deepEqual(schedule.options, useCase().conference.meeting_options);
    assert.match(schedule.meeting_date, /^\d{2}-\d{2}-\d{4}$/);
    assert.match(schedule.meeting_time, /^\d{2}:\d{2}$/);
    assert.ok(['AM', 'PM'].includes(schedule.meeting_meridiem));
    assert.equal(schedule.timezone, 'UTC');
    assert.deepEqual([schedule.duration_hr, schedule.duration_min, schedule.is_show_portal, schedule.send_calendar_invite], [0, 30, 0, 0]);
    assert.equal(schedule.meeting_name, 'Telehealth');
    assert.match(schedule.passcode, /^[A-Za-z0-9]{8}$/);
    assert.equal(schedule.attend, undefined);
    assert.equal(schedule.ghost_owner, undefined);

    const { join } = await kit.hostJoin(booking.sessionId);
    assert.deepEqual([join.jwt, join.meetingId, join.passcode, join.demo, join.apiKey], ['live-jwt', 'MHR1', 'pw', false, 'live-api-key']);
    assert.equal(join.joinUrl, 'https://meethour.io/MHR1?pcode=pw&mt=live-jwt');
    const jwt = sent('getjwt');
    assert.deepEqual({ ...jwt, ui_config: undefined }, { meeting_id: 'MHR1', app_user_id: 'host', app_user_name: 'Clinician', app_user_email: '', is_host: 1, role: 'moderator', ui_config: undefined });
    assert.deepEqual(jwt.ui_config.TOOLBAR_BUTTONS, useCase().conference.toolbar);
    assert.equal(jwt.contact_id, undefined);
    assert.equal(jwt.config, undefined); // the account's Config Settings apply
    assert.equal(calls.find((c) => c.url.includes('getjwt'))?.headers.Authorization, 'Bearer at');
  });

  it('sends config to Generate JWT when the host picks the kit Config Settings, and joins guests as participants', async () => {
    fakeLive();
    look.saveHostChoice({ configSource: 'kit', config: { customResolution: '1080' } });
    const r = await kit.createBooking({ name: 'Jordan Reyes', email: 'jordan@example.com', startsAt: firstFreeSlot(kit) });
    kit.admit(r.booking.id);
    const { join } = await kit.join(r.booking.id, r.guestToken);
    const jwt = sent('getjwt');
    assert.equal(jwt.config.customResolution, '1080');
    assert.deepEqual([jwt.is_host, jwt.app_user_id, jwt.app_user_name, jwt.app_user_email, jwt.role], [0, `guest-${r.booking.id}`, 'Jordan Reyes', 'jordan@example.com', 'participant']);
    assert.equal(jwt.contact_id, undefined);
    assert.equal(join.role, 'guest');
    assert.ok(!calls.some((c) => c.url.includes('addcontact')));
  });

  it('keeps kits without admit to the join window', async () => {
    process.env.KIT_USE_CASE = 'booking';
    fakeLive();
    const slot = firstFreeSlot(kit);
    const r = await kit.createBooking({ name: 'Priya Nair', email: 'priya@example.com', startsAt: slot });
    await assert.rejects(() => kit.join(r.booking.id, r.guestToken), (/** @type {any} */ e) => e.code === 'too_early' && e.status === 409 && e.extra.startsAt === slot);
    mock.timers.enable({ apis: ['Date'], now: Date.parse(slot) - 5 * 60_000 });
    assert.equal((await kit.join(r.booking.id, r.guestToken)).join.jwt, 'live-jwt');
    mock.timers.setTime(Date.parse(slot) + 31 * 60_000);
    await assert.rejects(() => kit.join(r.booking.id, r.guestToken), (/** @type {any} */ e) => e.code === 'ended');
    mock.timers.reset();
    process.env.KIT_JOIN_EARLY_MINUTES = String(60 * 24 * 7);
    assert.equal((await kit.join(r.booking.id, r.guestToken)).join.role, 'guest');
  });

  it('schedules at once when someone joins the queue, and tells the host it is on Meet Hour', async () => {
    process.env.KIT_USE_CASE = 'support';
    fakeLive();
    const r = await kit.createBooking({ name: 'Sam Okafor' });
    assert.equal(r.session.hasMeeting, true);
    assert.equal(sent('schedulemeeting').meeting_name, useCase().shortName);
    assert.equal(kit.overview().upcoming.find((x) => x.session.id === r.session.id)?.session.hasMeeting, true);
  });

  it('keeps the access token until it expires and sends the password grant', async () => {
    fakeLive();
    await mh.accessToken();
    await mh.accessToken();
    assert.equal(calls.filter((c) => c.url.includes('oauth/token')).length, 1);
    assert.deepEqual(sent('oauth/token'), { grant_type: 'password', client_id: 'id', client_secret: 's', username: 'u', password: 'p', scope: '' });
    assert.equal(calls[0].url, 'https://api.meethour.io/oauth/token');
  });

  it('writes the schedule time in the kit time zone', () => {
    const at = new Date(Date.UTC(2026, 11, 30, 23, 30));
    assert.deepEqual(mh.scheduleParts(at, 'UTC'), { meeting_date: '30-12-2026', meeting_time: '11:30', meeting_meridiem: 'PM' });
    assert.deepEqual(mh.scheduleParts(at, 'Europe/Berlin'), { meeting_date: '31-12-2026', meeting_time: '12:30', meeting_meridiem: 'AM' });
    assert.deepEqual(mh.scheduleParts(at, 'Asia/Kolkata'), { meeting_date: '31-12-2026', meeting_time: '05:00', meeting_meridiem: 'AM' });
  });

  it('schedules webinars, registers people and joins them with webinar tokens', async () => {
    process.env.KIT_USE_CASE = 'webinar';
    fakeLive({
      'webinar/schedule': { success: true, room: 'WEB1' },
      'webinar/registrants/create': { success: true },
      'webinar/token': { success: true, jwt: 'webinar-jwt' },
    });
    const start = new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 86_400_000);
    const { session } = await kit.createSession({ title: 'Launch day', startsAt: start.toISOString(), durationMin: 90, capacity: 200 });
    assert.equal(session.hasMeeting, true);
    const schedule = sent('webinar/schedule');
    const local = (/** @type {Date} */ d) => d.toISOString().slice(0, 16).replace('T', ' ');
    assert.deepEqual(schedule, { title: 'Launch day', topic: 'Launch day', startAt: local(start), endAt: local(new Date(start.getTime() + 90 * 60_000)), timezone: 'UTC' });
    const r = await kit.createBooking({ name: 'Priya Nair Rao', email: 'priya@example.com', sessionId: session.id });
    assert.deepEqual(sent('registrants/create'), { meeting_id: 'WEB1', first_name: 'Priya', last_name: 'Nair Rao', email: 'priya@example.com' });
    await kit.hostJoin(session.id);
    assert.deepEqual(sent('webinar/token'), { room: 'WEB1', role: 'moderator', name: 'Organiser', user_id: 'host' });
    mock.timers.enable({ apis: ['Date'], now: start.getTime() });
    const { join } = await kit.join(r.booking.id, r.guestToken);
    assert.equal(join.jwt, 'webinar-jwt');
    assert.deepEqual(sent('webinar/token'), { room: 'WEB1', role: 'visitor', name: 'Priya Nair Rao', email: 'priya@example.com', user_id: `guest-${r.booking.id}` });
  });

  it('reads contacts and recordings from Meet Hour', async () => {
    fakeLive({
      'customer/contacts': { success: true, contacts: [{ id: 7, first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com' }, { id: 8, first_name: 'Solo', last_name: null, email: 's@example.com' }] },
      'customer/videorecordinglist': { success: true, meethour_recordings: [{ recording_name: 'Class 1', recording_date: '2026-12-29', duration: '00:45:00', meeting_id: 'MHR1' }], dropbox_recordings: [{ name: 'Backup' }], total: 2 },
    });
    assert.deepEqual(await kit.hostContacts(), { contacts: [{ id: '7', name: 'Ada Lovelace', email: 'ada@example.com' }, { id: '8', name: 'Solo', email: 's@example.com' }] });
    assert.deepEqual(sent('customer/contacts'), { limit: 50, page: 1 });
    assert.deepEqual(await kit.hostRecordings(), { recordings: [
      { name: 'Class 1', date: '2026-12-29', duration: '00:45:00', meetingId: 'MHR1' }, { name: 'Backup', date: '', duration: '', meetingId: '' },
    ] });
    assert.deepEqual(sent('videorecordinglist'), { limit: 20, page: 1 });
  });

  it('turns Meet Hour error answers into MeetHourError with their message and code', async () => {
    fakeLive({ 'meeting/schedulemeeting': { success: false, message: 'Your plan does not allow this.', code: 403 } });
    await assert.rejects(() => kit.createBooking({ name: 'Jordan', email: 'jordan@example.com', startsAt: firstFreeSlot(kit) }),
      (/** @type {any} */ e) => e instanceof mh.MeetHourError && e.message === 'Your plan does not allow this.' && e.code === 403);
    fakeLive({ 'meeting/schedulemeeting': respond('<html>oops</html>', 500) });
    await assert.rejects(() => mh.scheduleMeeting({ title: 'T', startsAt: new Date(), durationMin: 30, passcode: 'p' }), (/** @type {any} */ e) => e.message === 'Meet Hour answered HTTP 500 without JSON');
  });

  it('schedules quality reviews with a ghost owner and gives the observer the owner token with the ghost toolbar', async () => {
    process.env.KIT_USE_CASE = 'quality-review';
    fakeLive();
    const r = await kit.createBooking({ name: 'Sam Okafor', email: 'sam@example.com', startsAt: firstFreeSlot(kit) });
    assert.equal(sent('schedulemeeting').ghost_owner, 1);
    await kit.hostJoin(r.booking.sessionId, 'Dana');
    const { join } = await kit.hostObserve(r.booking.sessionId, 'Morgan');
    const body = sent('getjwt');
    assert.deepEqual({ ...body, ui_config: undefined }, { meeting_id: 'MHR1', app_user_id: 'observer', app_user_name: 'Morgan', app_user_email: 'u', is_host: 1, role: 'moderator', ui_config: undefined });
    assert.deepEqual(body.ui_config.TOOLBAR_BUTTONS, kit.GHOST_TOOLBAR);
    assert.deepEqual([join.role, join.observerVisible, join.displayName], ['observer', false, 'Morgan']);
    assert.deepEqual(join.conference.toolbar, kit.GHOST_TOOLBAR);
  });
});
