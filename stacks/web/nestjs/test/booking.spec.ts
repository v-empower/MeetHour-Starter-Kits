// Booking rules (contract "Public endpoints"): slots, sessions, the queue, validation, guest tokens (hash only), the
// waiting room and the join rules.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { book, createKit, type Kit, nextWeekday } from './helpers';

let kit: Kit;
beforeAll(async () => { kit = await createKit(); });
afterAll(async () => { await kit.close(); });
beforeEach(() => kit.reset());

describe('slots (one_to_one)', () => {
  it('offers every durationMin from 09:00 to 17:00 on weekdays, in the future only', async () => {
    const date = nextWeekday();
    const r = await kit.api().get(`/api/kit/slots?date=${date}`).expect(200);
    expect(r.body).toMatchObject({ date, timezone: 'UTC' });
    expect(r.body.slots[0]).toEqual({ startsAt: `${date}T09:00:00.000Z`, available: true });
    expect(r.body.slots).toHaveLength(16); // telehealth: 30 minutes
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('has no slots on weekends and refuses a date that is not one', async () => {
    const saturday = (() => { for (let d = 1; ; d++) { const x = new Date(Date.now() + d * 86_400_000); if (x.getUTCDay() === 6) return x.toISOString().slice(0, 10); } })();
    expect((await kit.api().get(`/api/kit/slots?date=${saturday}`).expect(200)).body.slots).toEqual([]);
    const bad = await kit.api().get('/api/kit/slots?date=tomorrow').expect(422);
    expect(bad.body).toEqual({ error: 'invalid_date', message: expect.any(String) });
  });

  it('follows KIT_TIMEZONE', async () => {
    process.env.KIT_TIMEZONE = 'Asia/Kolkata';
    const date = nextWeekday();
    const r = await kit.api().get(`/api/kit/slots?date=${date}`).expect(200);
    expect(r.body.timezone).toBe('Asia/Kolkata');
    expect(r.body.slots[0].startsAt).toBe(`${date}T03:30:00.000Z`);
  });

  it('books a free slot once: the same time again is 409 taken, a time not offered is 422', async () => {
    const { booking, session, guestToken } = await book(kit);
    expect(booking).toMatchObject({ name: 'Jordan Reyes', email: 'jordan@example.com', status: 'booked', paymentStatus: 'none' });
    expect(booking.tokenHash).toBeUndefined();
    expect(session).toMatchObject({ kind: 'slot', capacity: 1, seatsLeft: 0, status: 'scheduled', hasMeeting: false });
    expect(guestToken.length).toBeGreaterThanOrEqual(43);
    const again = await kit.api().post('/api/kit/bookings').send({ name: 'Sam', email: 'sam@example.com', startsAt: session.startsAt }).expect(409);
    expect(again.body.error).toBe('taken');
    const slots = (await kit.api().get(`/api/kit/slots?date=${session.startsAt.slice(0, 10)}`)).body.slots;
    expect(slots.find((s: any) => s.startsAt === session.startsAt).available).toBe(false);
    const odd = await kit.api().post('/api/kit/bookings').send({ name: 'Sam', email: 'sam@example.com', startsAt: `${nextWeekday()}T09:07:00Z` }).expect(422);
    expect(odd.body.error).toBe('invalid_slot');
  });

  it('checks the name and e-mail', async () => {
    expect((await kit.api().post('/api/kit/bookings').send({ email: 'a@example.com' }).expect(422)).body.error).toBe('invalid');
    expect((await kit.api().post('/api/kit/bookings').send({ name: 'A', email: 'nope' }).expect(422)).body.message).toMatch(/e-mail/);
    const long = await book(kit, { name: 'x'.repeat(80) });
    expect(long.booking.name).toHaveLength(60);
  });

  it('a body that is not JSON is a clean 422', async () => {
    const r = await kit.api().post('/api/kit/bookings').set('Content-Type', 'application/json').send('{nope').expect(422);
    expect(r.body).toEqual({ error: 'invalid', message: expect.any(String) });
  });
});

describe('guest tokens', () => {
  it('stores only the hash of the guest token', async () => {
    const { booking, guestToken } = await book(kit);
    const stored = readFileSync(kit.store, 'utf8');
    expect(stored).not.toContain(guestToken);
    expect(stored).toContain(createHash('sha256').update(guestToken).digest('hex'));
    expect((await kit.api().get(`/api/kit/bookings/${booking.id}`).set('X-Booking-Token', 'wrong').expect(404)).body.error).toBe('not_found');
    expect((await kit.api().get(`/api/kit/bookings/${booking.id}`).expect(404)).body.error).toBe('not_found');
    const ok = await kit.api().get(`/api/kit/bookings/${booking.id}`).set('X-Booking-Token', guestToken).expect(200);
    expect(ok.body.booking.id).toBe(booking.id);
    expect(ok.body.session.id).toBe(booking.sessionId);
    await kit.api().get(`/api/kit/bookings/${booking.id}?token=${encodeURIComponent(guestToken)}`).expect(200);
  });
});

describe('sessions (group / webinar)', () => {
  it('lists the sample classes soonest first, and a full class is 409', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const r = await kit.api().get('/api/kit/sessions').expect(200);
    expect(r.body.sessions.length).toBe(3);
    const starts = r.body.sessions.map((s: any) => s.startsAt);
    expect([...starts].sort()).toEqual(starts);
    expect(r.body.sessions[0]).toMatchObject({ kind: 'group', status: 'scheduled' });
    const host = await kit.host();
    const created = await host.post('/api/kit/host/sessions').send({ title: 'Tiny class', startsAt: new Date(Date.now() + 3600_000).toISOString(), durationMin: 45, capacity: 1 }).expect(201);
    expect(created.body.session).toMatchObject({ title: 'Tiny class', capacity: 1, seatsLeft: 1, durationMin: 45 });
    await kit.api().post('/api/kit/bookings').send({ name: 'One', email: 'one@example.com', sessionId: created.body.session.id }).expect(201);
    const full = await kit.api().post('/api/kit/bookings').send({ name: 'Two', email: 'two@example.com', sessionId: created.body.session.id }).expect(409);
    expect(full.body.error).toBe('full');
    expect((await kit.api().post('/api/kit/bookings').send({ name: 'Two', email: 'two@example.com', sessionId: 'nope' }).expect(404)).body.error).toBe('not_found');
  });

  it('host sessions are only for group and webinar kits and need a title and a future time', async () => {
    const host = await kit.host();
    expect((await host.post('/api/kit/host/sessions').send({ title: 'X', startsAt: new Date(Date.now() + 3600_000).toISOString() }).expect(422)).body.error).toBe('invalid');
    process.env.KIT_USE_CASE = 'webinar';
    await host.post('/api/kit/host/sessions').send({ title: '', startsAt: new Date(Date.now() + 3600_000).toISOString() }).expect(422);
    await host.post('/api/kit/host/sessions').send({ title: 'Past', startsAt: '2020-01-01T10:00:00Z' }).expect(422);
  });
});

describe('queue (support)', () => {
  it('joins the queue without an e-mail: a session starting now, status waiting', async () => {
    process.env.KIT_USE_CASE = 'support';
    const r = await kit.api().post('/api/kit/bookings').send({ name: 'Queue Person' }).expect(201);
    expect(r.body.booking.status).toBe('waiting');
    expect(r.body.session.kind).toBe('queue');
    expect(Math.abs(Date.parse(r.body.session.startsAt) - Date.now())).toBeLessThan(5000);
    await kit.api().post('/api/kit/bookings').send({ name: 'Queue Person', email: 'bad' }).expect(422);
  });
});

describe('waiting room and join', () => {
  it('check-in sets waiting; with admit, joining waits for the host to admit', async () => {
    const { booking, guestToken } = await book(kit);
    const t = { 'X-Booking-Token': guestToken };
    expect((await kit.api().post(`/api/kit/bookings/${booking.id}/checkin`).set(t).expect(200)).body.booking.status).toBe('waiting');
    expect((await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set(t).expect(409)).body.error).toBe('not_admitted');
    const host = await kit.host();
    const overview = (await host.get('/api/kit/host/overview').expect(200)).body;
    expect(overview.waiting.some((w: any) => w.booking.id === booking.id)).toBe(true);
    expect((await host.post(`/api/kit/host/bookings/${booking.id}/admit`).expect(200)).body.booking.status).toBe('admitted');
    const joined = await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set(t).expect(200);
    expect(joined.body.join).toMatchObject({ role: 'guest', demo: true, displayName: 'Jordan Reyes', domain: 'meethour.io' });
    expect((await kit.api().get(`/api/kit/bookings/${booking.id}`).set(t)).body.booking.status).toBe('joined');
    expect((await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set({ 'X-Booking-Token': 'x' }).expect(404)).body.error).toBe('not_found');
  });

  it('without admit, demo mode joins at any time (live mode: see live.spec.ts)', async () => {
    process.env.KIT_USE_CASE = 'classroom';
    const { booking, guestToken } = await book(kit);
    await kit.api().post(`/api/kit/bookings/${booking.id}/join`).set('X-Booking-Token', guestToken).expect(200);
  });
});
