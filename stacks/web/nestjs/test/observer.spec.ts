// The silent observer (quality review) and tokens by role: guest participant, host moderator, observer a visible guest
// in demo mode (a hidden moderator in live mode: live.spec.ts), all in the same meeting; no host or observer token
// without the host code.
import { book, claims, createKit, type Kit } from './helpers';

let kit: Kit;
beforeAll(async () => { kit = await createKit(); });
afterAll(async () => { await kit.close(); });
beforeEach(() => kit.reset({ KIT_USE_CASE: 'quality-review' }));

const GHOST = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];

it('tokens by role in demo mode: guest participant, host moderator, observer a visible guest, one meeting', async () => {
  const { booking, session, guestToken } = await book(kit);
  const t = { 'X-Booking-Token': guestToken };
  await kit.api().post(`/api/kit/host/sessions/${session.id}/join`).send({}).expect(401);
  await kit.api().post(`/api/kit/host/sessions/${session.id}/observe`).send({}).expect(401);
  const host = await kit.host();
  const h = (await host.post(`/api/kit/host/sessions/${session.id}/join`).send({}).expect(200)).body.join;
  expect(h.role).toBe('host');
  expect(claims(h.jwt).context.user.moderator).toBe(true);
  if (booking.status !== 'admitted') await host.post(`/api/kit/host/bookings/${booking.id}/admit`).expect(200);
  const g = (await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set(t).expect(200)).body.join;
  expect(g.role).toBe('guest');
  expect(claims(g.jwt).context.user.moderator).toBe(false);
  const o = (await host.post(`/api/kit/host/sessions/${session.id}/observe`).send({ name: 'Supervisor' }).expect(200)).body.join;
  expect(o).toMatchObject({ role: 'observer', observerVisible: true, displayName: 'Supervisor (observer)', demo: true });
  expect(claims(o.jwt).context.user.moderator).toBe(false);
  expect(o.conference.toolbar).toEqual(GHOST);
  expect(o.conference.config).toMatchObject({ startWithAudioMuted: true, startWithVideoMuted: true });
  expect(o.conference.featureFlags).toMatchObject({ 'invite.enabled': false, 'recording.enabled': false, 'live-streaming.enabled': false });
  expect(new Set([h.meetingId, g.meetingId, o.meetingId]).size).toBe(1);
  // The demo service was asked for a guest token for the observer, with the ghost toolbar.
  const demoCalls = kit.http.to('/starter-kits/demo/token');
  const asked = demoCalls[demoCalls.length - 1].body;
  expect(asked).toMatchObject({ role: 'guest', name: 'Supervisor (observer)', meeting_id: h.meetingId });
  expect(asked.ui_config.TOOLBAR_BUTTONS).toEqual(GHOST);
  expect(asked.ui_config.applyMeetingSettings).toBe('true');
});

it('the guest role and id come from the booking token, never from the request body', async () => {
  const { booking, guestToken } = await book(kit);
  const host = await kit.host();
  await host.post(`/api/kit/host/bookings/${booking.id}/admit`).expect(200);
  const g = (await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set('X-Booking-Token', guestToken).send({ role: 'host', is_host: 1 }).expect(200)).body.join;
  expect(g.role).toBe('guest');
  expect(claims(g.jwt).context.user.moderator).toBe(false);
  expect(kit.http.to('/starter-kits/demo/token').at(-1)!.body.role).toBe('guest');
});

it('the demo meeting is kept while valid and a new one is made after it ended', async () => {
  const { session } = await book(kit);
  const host = await kit.host();
  const first = (await host.post(`/api/kit/host/sessions/${session.id}/join`).send({})).body.join.meetingId;
  expect((await host.post(`/api/kit/host/sessions/${session.id}/join`).send({})).body.join.meetingId).toBe(first);
  kit.http.on(/demo\/token/, (c) => (c.body.meeting_id ? { status: 404, json: { success: false, reason: 'unknown_meeting', message: 'ended' } }
    : { json: { success: true, meeting_id: 'Fresh1', passcode: '', jwt: 'a.e30.b', domain: 'meethour.io', api_key: null, expires_at: new Date(Date.now() + 600_000).toISOString() } }));
  expect((await host.post(`/api/kit/host/sessions/${session.id}/join`).send({})).body.join.meetingId).toBe('Fresh1');
});

it('uses the demo answer domain, and an unreachable demo service is 503 demo_unavailable', async () => {
  const { session } = await book(kit);
  const host = await kit.host();
  kit.http.on(/demo\/token/, { json: { success: true, meeting_id: 'D1', passcode: 'p1', jwt: 'a.e30.b', domain: 'demo.meethour.io', api_key: 'k', expires_at: new Date(Date.now() + 600_000).toISOString() } });
  const j = (await host.post(`/api/kit/host/sessions/${session.id}/join`).send({}).expect(200)).body.join;
  expect(j).toMatchObject({ domain: 'demo.meethour.io', joinUrl: 'https://demo.meethour.io/D1?pcode=p1&mt=a.e30.b', apiKey: 'k' });
  kit.http.on(/demo\/token/, { status: 500, json: { success: false } });
  process.env.KIT_USE_CASE = 'telehealth';
  const sid = (await host.get('/api/kit/host/overview')).body.upcoming.find((u: any) => !u.session.hasMeeting).session.id;
  const r = await host.post(`/api/kit/host/sessions/${sid}/join`).send({}).expect(503);
  expect(r.body.error).toBe('demo_unavailable');
});

it('use cases without the observer answer 404', async () => {
  process.env.KIT_USE_CASE = 'telehealth';
  const { session } = await book(kit);
  const host = await kit.host();
  expect((await host.post(`/api/kit/host/sessions/${session.id}/observe`).send({}).expect(404)).body.error).toBe('not_found');
  await kit.api().get(`/host/session/${session.id}/observe`).expect(404);
});
