// Live mode with the HTTP client faked: every Meet Hour call's body matches the contract (app users, never contacts),
// the access token is kept, meetings are scheduled at booking time, webinars, the silent observer (ghost_owner), plan
// errors, contacts and recordings.
import { scheduleParts } from '../src/kit/meethour.service';
import { book, claims, createKit, type Kit, LIVE } from './helpers';

let kit: Kit;
beforeAll(async () => { kit = await createKit(); });
afterAll(async () => { await kit.close(); });
beforeEach(() => kit.reset(LIVE));

const host = () => kit.host('host-code');

it('the schedule date parts are dd-mm-yyyy, hh:mm and AM/PM in the kit time zone', () => {
  expect(scheduleParts(new Date('2026-12-30T00:30:00Z'), 'UTC')).toEqual({ meeting_date: '30-12-2026', meeting_time: '12:30', meeting_meridiem: 'AM' });
  expect(scheduleParts(new Date('2026-12-30T15:05:00Z'), 'Asia/Kolkata')).toEqual({ meeting_date: '30-12-2026', meeting_time: '08:35', meeting_meridiem: 'PM' });
});

it('booking a slot schedules the meeting at once, with no attendees; host and guest get app-user tokens by role', async () => {
  process.env.KIT_USE_CASE = 'booking'; // one_to_one without admit
  const { booking, session, guestToken } = await book(kit);
  expect(session.hasMeeting).toBe(true);
  const [oauth] = kit.http.to('/oauth/token');
  expect(oauth.url).toBe('https://api.meethour.io/oauth/token');
  expect(oauth.body).toEqual({ grant_type: 'password', client_id: 'client', client_secret: 'secret', username: 'owner@example.com', password: 'pw', scope: '' });
  const [schedule] = kit.http.to('/meeting/schedulemeeting');
  expect(schedule.url).toBe('https://api.meethour.io/api/v1.2/meeting/schedulemeeting');
  expect(schedule.headers.Authorization).toBe('Bearer access-1');
  expect(schedule.body).toMatchObject({ meeting_name: session.title, timezone: 'UTC', is_show_portal: 0, send_calendar_invite: 0, ...scheduleParts(new Date(session.startsAt), 'UTC') });
  expect(schedule.body.options).toEqual(expect.arrayContaining(['ALLOW_GUEST']));
  expect(schedule.body.attend).toBeUndefined();
  expect(schedule.body.ghost_owner).toBeUndefined();
  expect(schedule.body.passcode).toMatch(/^[A-Za-z0-9]{8}$/);

  // Too early: more than KIT_JOIN_EARLY_MINUTES before the start.
  const early = await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set('X-Booking-Token', guestToken).expect(409);
  expect(early.body).toEqual({ error: 'too_early', message: expect.any(String), startsAt: session.startsAt });
  process.env.KIT_JOIN_EARLY_MINUTES = String(60 * 24 * 8);
  const g = (await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set('X-Booking-Token', guestToken).expect(200)).body.join;
  const guestCall = kit.http.to('/getjwt').at(-1)!;
  expect(guestCall.body).toMatchObject({ meeting_id: g.meetingId, app_user_id: `guest-${booking.id}`, app_user_name: 'Jordan Reyes', app_user_email: 'jordan@example.com', is_host: 0, role: 'participant' });
  expect(guestCall.body.contact_id).toBeUndefined();
  expect(guestCall.body.ui_config).toMatchObject({ applyMeetingSettings: 'true', TOOLBAR_BUTTONS: g.conference.toolbar, APP_NAME: expect.any(String) });
  expect(claims(g.jwt).context.user.moderator).toBe(false);
  expect(g).toMatchObject({ role: 'guest', demo: false, apiKey: 'key-1', domain: 'meethour.io', scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js', apiBase: 'https://api.meethour.io' });
  expect(g.joinUrl).toBe(`https://meethour.io/${g.meetingId}?pcode=${g.passcode}&mt=${g.jwt}`);

  const h = (await (await host()).post(`/api/kit/host/sessions/${session.id}/join`).send({}).expect(200)).body.join;
  const hostCall = kit.http.to('/getjwt').at(-1)!;
  expect(hostCall.body).toMatchObject({ meeting_id: g.meetingId, app_user_id: 'host', is_host: 1, role: 'moderator' });
  expect(claims(h.jwt).context.user.moderator).toBe(true);
  expect(h.meetingId).toBe(g.meetingId);
  // One access token for all of it; one meeting.
  expect(kit.http.to('/oauth/token')).toHaveLength(1);
  expect(kit.http.to('/meeting/schedulemeeting')).toHaveLength(1);
});

it('Config Settings are sent only when the kit uses its own (configSource "kit")', async () => {
  process.env.KIT_USE_CASE = 'booking';
  process.env.KIT_JOIN_EARLY_MINUTES = String(60 * 24 * 8);
  const { booking, guestToken } = await book(kit);
  const h = await host();
  expect((await h.get('/api/kit/host/conference')).body.settings.configSource).toBe('account');
  await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set('X-Booking-Token', guestToken).expect(200);
  expect(kit.http.to('/getjwt').at(-1)!.body.config).toBeUndefined();
  await h.post('/api/kit/host/conference').send({ configSource: 'kit' }).expect(200);
  await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set('X-Booking-Token', guestToken).expect(200);
  expect(kit.http.to('/getjwt').at(-1)!.body.config).toMatchObject({ prejoinPageEnabled: expect.any(Boolean) });
});

it('webinars: creating one schedules it, registering adds a registrant, tokens are moderator / visitor', async () => {
  process.env.KIT_USE_CASE = 'webinar';
  const h = await host();
  const created = (await h.post('/api/kit/host/sessions').send({ title: 'Launch', startsAt: new Date(Date.now() + 5 * 60_000).toISOString(), durationMin: 60, capacity: 100 }).expect(201)).body.session;
  expect(created.hasMeeting).toBe(true);
  const [schedule] = kit.http.to('/webinar/schedule');
  expect(schedule.body).toMatchObject({ title: 'Launch', topic: 'Launch', timezone: 'UTC', startAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), endAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/) });
  const { booking, guestToken } = await book(kit, { name: 'Ada Lovelace', email: 'ada@example.com' });
  const [reg] = kit.http.to('/webinar/registrants/create');
  expect(reg.body).toEqual({ meeting_id: expect.stringMatching(/^WEB/), first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com' });
  const g = (await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set('X-Booking-Token', guestToken).expect(200)).body.join;
  expect(kit.http.to('/webinar/token').at(-1)!.body).toEqual({ room: g.meetingId, role: 'visitor', name: 'Ada Lovelace', email: 'ada@example.com', user_id: `guest-${booking.id}` });
  await h.post(`/api/kit/host/sessions/${created.id}/join`).send({}).expect(200);
  expect(kit.http.to('/webinar/token').at(-1)!.body).toMatchObject({ role: 'moderator', user_id: 'host' });
  expect(kit.http.to('/getjwt')).toHaveLength(0);
  expect((await h.get('/api/kit/host/overview')).body.upcoming.find((u: any) => u.session.id === created.id).session.hasMeeting).toBe(true);
});

it('the silent observer: the meeting has ghost_owner and the observer token is the owner e-mail as moderator', async () => {
  process.env.KIT_USE_CASE = 'quality-review';
  const { session } = await book(kit);
  expect(kit.http.to('/meeting/schedulemeeting')[0].body.ghost_owner).toBe(1);
  const h = await host();
  await h.post(`/api/kit/host/sessions/${session.id}/join`).send({}).expect(200);
  const o = (await h.post(`/api/kit/host/sessions/${session.id}/observe`).send({ name: 'Supervisor' }).expect(200)).body.join;
  const call = kit.http.to('/getjwt').at(-1)!;
  expect(call.body).toMatchObject({ meeting_id: o.meetingId, app_user_id: 'observer', app_user_name: 'Supervisor', app_user_email: 'owner@example.com', is_host: 1, role: 'moderator' });
  expect(call.body.ui_config.TOOLBAR_BUTTONS).toEqual(['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality']);
  expect(o).toMatchObject({ role: 'observer', observerVisible: false, displayName: 'Supervisor', demo: false });
  expect(claims(o.jwt).context.user.moderator).toBe(true);
});

it('Meet Hour 403 code 1181 becomes 402 plan_required with the use case plan; other errors are 502 meethour', async () => {
  process.env.KIT_USE_CASE = 'town-hall';
  kit.http.on(/webinar\/schedule|schedulemeeting/, { status: 403, json: { success: false, code: 1181, message: 'Plan feature missing' } });
  const h = await host();
  const r = await h.post('/api/kit/host/sessions').send({ title: 'All hands', startsAt: new Date(Date.now() + 3600_000).toISOString() }).expect(402);
  expect(r.body).toEqual({ error: 'plan_required', plan: 'webinar', message: 'This needs the Meet Hour Webinar plan.' });
  kit.http.on(/webinar\/schedule|schedulemeeting/, { status: 500, json: { success: false, message: 'Down' } });
  const e = await h.post('/api/kit/host/sessions').send({ title: 'All hands', startsAt: new Date(Date.now() + 3600_000).toISOString() }).expect(502);
  expect(e.body).toMatchObject({ error: 'meethour', message: 'Down' });
});

it('contacts and recordings come from Meet Hour; the host code hint is null', async () => {
  const h = await host();
  expect((await h.get('/api/kit/host/contacts').expect(200)).body.contacts).toEqual([{ id: '7', name: 'Ada Lovelace', email: 'ada@example.com' }]);
  expect(kit.http.to('/customer/contacts')[0].body).toEqual({ limit: 50, page: 1 });
  expect((await h.get('/api/kit/host/recordings').expect(200)).body.recordings).toEqual([{ name: 'Visit', date: '2026-12-30', duration: '00:20:00', meetingId: 'MHR1' }]);
  expect(kit.http.to('/customer/videorecordinglist')[0].body).toEqual({ limit: 20, page: 1 });
  const c = (await kit.api().get('/api/kit/config')).body;
  expect(c).toMatchObject({ mode: 'live', hostCodeHint: null });
  expect((await h.get('/api/kit/host/overview')).body.upcoming).toEqual([]); // live mode has no sample data
});
