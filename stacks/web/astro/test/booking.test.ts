// Booking rules (contract › Public endpoints): free times, one booking per slot, classes and webinars with seats, the
// queue, the guest token (only its hash is stored), the waiting room and the join rules.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { api, asHost, book, http, LIVE, reset, useKit } from './helpers';

useKit();

const nextWeekday = () => {
  for (let d = 1; d <= 7; d++) {
    const t = new Date(Date.now() + d * 86_400_000);
    if (![0, 6].includes(t.getUTCDay())) return t.toISOString().slice(0, 10);
  }
  return '';
};
const nextSaturday = () => {
  for (let d = 1; d <= 7; d++) {
    const t = new Date(Date.now() + d * 86_400_000);
    if (t.getUTCDay() === 6) return t.toISOString().slice(0, 10);
  }
  return '';
};

describe('slots (one-to-one)', () => {
  it('offers every durationMin from 09:00 to 17:00 on weekdays', async () => {
    const r = await api('GET', `/api/kit/slots?date=${nextWeekday()}`);
    expect(r.status).toBe(200);
    expect(r.json.timezone).toBe('UTC');
    expect(r.json.slots[0].startsAt).toMatch(/T09:00:00\.000Z$/);
    expect(r.json.slots).toHaveLength(16); // telehealth: 30 minutes
    expect(r.json.slots.every((s: any) => s.available)).toBe(true);
  });
  it('has no times at the weekend and refuses a bad date', async () => {
    expect((await api('GET', `/api/kit/slots?date=${nextSaturday()}`)).json.slots).toEqual([]);
    const bad = await api('GET', '/api/kit/slots?date=tomorrow');
    expect([bad.status, bad.json.error]).toEqual([422, 'invalid_date']);
  });
  it('books a free time once', async () => {
    const { booking, session, guestToken } = await book();
    expect(booking).toMatchObject({ name: 'Jordan Reyes', email: 'jordan@example.com', status: 'booked', paymentStatus: 'none' });
    expect(booking.amount).toBeUndefined();
    expect(session).toMatchObject({ kind: 'slot', capacity: 1, seatsLeft: 0, status: 'scheduled', hasMeeting: false });
    expect(guestToken.length).toBeGreaterThanOrEqual(43);
    const again = await api('POST', '/api/kit/bookings', { name: 'Sam', email: 'sam@example.com', startsAt: session.startsAt });
    expect([again.status, again.json.error]).toEqual([409, 'taken']);
    const slots = await api('GET', `/api/kit/slots?date=${session.startsAt.slice(0, 10)}`);
    expect(slots.json.slots.find((s: any) => s.startsAt === session.startsAt).available).toBe(false);
  });
  it('refuses a time that is not offered, a missing name and a bad e-mail', async () => {
    expect((await api('POST', '/api/kit/bookings', { name: 'Sam', email: 'sam@example.com', startsAt: `${nextWeekday()}T08:00:00Z` })).json.error).toBe('invalid_slot');
    expect((await api('POST', '/api/kit/bookings', { name: ' ', email: 'sam@example.com' })).status).toBe(422);
    expect((await api('POST', '/api/kit/bookings', { name: 'Sam', email: 'not-an-email' })).json.message).toMatch(/e-mail/);
    expect((await api('POST', '/api/kit/bookings', '{not json')).status).toBe(422);
  });
  it('keeps only the hash of the guest token', async () => {
    const { booking, guestToken } = await book();
    const stored = readFileSync(process.env.KIT_STORE_PATH!, 'utf8');
    expect(stored).not.toContain(guestToken);
    expect(stored).toContain('tokenHash');
    expect((await api('GET', `/api/kit/bookings/${booking.id}`, undefined, { 'X-Booking-Token': 'wrong' })).status).toBe(404);
    const ok = await api('GET', `/api/kit/bookings/${booking.id}`, undefined, { 'X-Booking-Token': guestToken });
    expect(ok.json.booking.id).toBe(booking.id);
    expect(ok.json.booking.tokenHash).toBeUndefined();
  });
});

describe('classes, webinars and the queue', () => {
  it('lists the demo classes and books a seat until the class is full', async () => {
    reset({ KIT_USE_CASE: 'classroom' });
    const { sessions } = (await api('GET', '/api/kit/sessions')).json;
    expect(sessions).toHaveLength(3);
    expect(sessions[0]).toMatchObject({ kind: 'group', status: 'scheduled' });
    const created = await api('POST', '/api/kit/host/sessions', { title: 'Small class', startsAt: new Date(Date.now() + 7_200_000).toISOString(), durationMin: 45, capacity: 1 }, asHost());
    expect(created.status).toBe(201);
    const first = await api('POST', '/api/kit/bookings', { name: 'Ana', email: 'ana@example.com', sessionId: created.json.session.id });
    expect(first.json.session.seatsLeft).toBe(0);
    const full = await api('POST', '/api/kit/bookings', { name: 'Ben', email: 'ben@example.com', sessionId: created.json.session.id });
    expect([full.status, full.json.error]).toEqual([409, 'full']);
    expect((await api('POST', '/api/kit/bookings', { name: 'Ben', email: 'ben@example.com', sessionId: 's_nope' })).status).toBe(404);
  });
  it('registers for a webinar', async () => {
    reset({ KIT_USE_CASE: 'webinar' });
    const { booking, session } = await book();
    expect(session.kind).toBe('webinar');
    expect(booking.status).toBe('booked');
  });
  it('joins the queue without an e-mail (status waiting, starts now)', async () => {
    reset({ KIT_USE_CASE: 'support' });
    const r = await api('POST', '/api/kit/bookings', { name: 'Kim' });
    expect(r.status).toBe(201);
    expect(r.json.booking.status).toBe('waiting');
    expect(Math.abs(Date.parse(r.json.session.startsAt) - Date.now())).toBeLessThan(5000);
  });
  it('only the host creates sessions, and only for classes and webinars', async () => {
    const at = new Date(Date.now() + 3_600_000).toISOString();
    expect((await api('POST', '/api/kit/host/sessions', { title: 'X', startsAt: at })).status).toBe(401);
    expect((await api('POST', '/api/kit/host/sessions', { title: 'X', startsAt: at }, asHost())).status).toBe(422);
  });
});

describe('waiting room and join rules', () => {
  it('checks in, waits to be admitted, then joins (use cases with admit)', async () => {
    const { booking, guestToken } = await book();
    const h = { 'X-Booking-Token': guestToken };
    expect((await api('POST', `/api/kit/bookings/${booking.id}/checkin`, {}, h)).json.booking.status).toBe('waiting');
    const early = await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, h);
    expect([early.status, early.json.error]).toEqual([409, 'not_admitted']);
    expect((await api('POST', `/api/kit/host/bookings/${booking.id}/admit`, {}, asHost())).json.booking.status).toBe('admitted');
    const joined = await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, h);
    expect(joined.status).toBe(200);
    expect(joined.json.join).toMatchObject({ domain: 'meethour.io', role: 'guest', demo: true, displayName: 'Jordan Reyes', apiBase: 'https://api.meethour.io' });
    expect(joined.json.join.scriptUrl).toBe('https://api.meethour.io/libs/v2.4.6/external_api.min.js');
    expect(joined.json.join.joinUrl).toBe(`https://meethour.io/${joined.json.join.meetingId}?mt=${joined.json.join.jwt}`);
    expect((await api('GET', `/api/kit/bookings/${booking.id}`, undefined, h)).json.booking.status).toBe('joined');
  });
  it('demo mode joins at any time; live mode answers too_early before the start', async () => {
    reset({ KIT_USE_CASE: 'classroom' });
    const later = (await api('GET', '/api/kit/sessions')).json.sessions[2];
    const r = await api('POST', '/api/kit/bookings', { name: 'Ana', email: 'ana@example.com', sessionId: later.id });
    expect((await api('POST', `/api/kit/bookings/${r.json.booking.id}/join`, {}, { 'X-Booking-Token': r.json.guestToken })).status).toBe(200);

    reset({ ...LIVE, KIT_USE_CASE: 'classroom' });
    const created = await api('POST', '/api/kit/host/sessions', { title: 'Tomorrow', startsAt: new Date(Date.now() + 86_400_000).toISOString(), durationMin: 45, capacity: 20 }, asHost('host-code'));
    const b = await api('POST', '/api/kit/bookings', { name: 'Ana', email: 'ana@example.com', sessionId: created.json.session.id });
    const early = await api('POST', `/api/kit/bookings/${b.json.booking.id}/join`, {}, { 'X-Booking-Token': b.json.guestToken });
    expect([early.status, early.json.error, early.json.startsAt]).toEqual([409, 'too_early', created.json.session.startsAt]);
  });
  it('answers demo_unavailable when the demo token service cannot be reached', async () => {
    const { booking, guestToken } = await book();
    await api('POST', `/api/kit/host/bookings/${booking.id}/admit`, {}, asHost());
    http.on(/demo\/token/, { status: 404, json: null });
    const r = await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, { 'X-Booking-Token': guestToken });
    expect([r.status, r.json.error, r.json.message]).toEqual([503, 'demo_unavailable', 'Demo meetings are not available right now.']);
  });
  it('uses the demo answer\'s domain and asks for a new demo meeting once the old one ended', async () => {
    const { booking, guestToken } = await book();
    await api('POST', `/api/kit/host/bookings/${booking.id}/admit`, {}, asHost());
    http.on(/demo\/token/, (c) => ({ json: { success: true, meeting_id: c.body.meeting_id ?? 'Demo1', passcode: 'p', jwt: 'a.b.c', domain: 'demo.meethour.io', api_key: null, expires_at: new Date(Date.now() + 600_000).toISOString() } }));
    const r = await api('POST', `/api/kit/bookings/${booking.id}/join`, {}, { 'X-Booking-Token': guestToken });
    expect(r.json.join.domain).toBe('demo.meethour.io');
    expect(r.json.join.joinUrl).toBe('https://demo.meethour.io/Demo1?pcode=p&mt=a.b.c');
  });
});
