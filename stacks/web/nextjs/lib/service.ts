// The kit API's logic (contract/kit-api.md): slots, sessions, bookings, waiting room, joining, host dashboard, webhooks.
// Routes in app/api/kit/[...path]/route.ts call these functions; nothing here knows about HTTP.
import { createHash, randomBytes } from 'node:crypto';
import { env, mode, theme, useCase } from './kit';
import * as mh from './meethour';
import * as look from './conference';
import { Booking, Db, id, load, Session, SessionKind, update, WebhookEvent } from './store';

export class KitError extends Error {
  constructor(public code: string, message: string, public status = 400, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

const now = () => Date.now();
const iso = (t: number) => new Date(t).toISOString();
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const endOf = (s: Session) => Date.parse(s.startsAt) + s.durationMin * 60_000;
const active = (b: Booking) => b.status !== 'cancelled';
const SAMPLE_NAMES = ['Jordan Reyes', 'Priya Nair', 'Sam Okafor', 'Lena Fischer', 'Mateo García', 'Aiko Tanaka'];

export function sessionKind(): SessionKind {
  return ({ one_to_one: 'slot', queue: 'queue', group: 'group', webinar: 'webinar' } as const)[useCase().flow];
}

export function publicSession(s: Session, db: Db) {
  const taken = db.bookings.filter((b) => b.sessionId === s.id && active(b)).length;
  const status = s.status === 'scheduled' && endOf(s) < now() ? 'ended' : s.status;
  return { id: s.id, title: s.title, kind: s.kind, startsAt: s.startsAt, durationMin: s.durationMin, capacity: s.capacity,
    seatsLeft: Math.max(0, s.capacity - taken), status, hasMeeting: Boolean(s.meetingId) };
}

export function publicBooking(b: Booking) {
  const { tokenHash: _hidden, ...rest } = b;
  return rest;
}

/** Sample data for demo mode (and the first run of group / webinar kits), relative to now. */
export function ensureSeeded(): void {
  const db = load();
  if (db.seeded) return;
  update((d) => {
    if (d.seeded) return;
    const u = useCase();
    const t = theme();
    const kind = sessionKind();
    const start = (minutes: number) => iso(Math.ceil((now() + minutes * 60_000) / 300_000) * 300_000);
    const mk = (title: string, minutes: number): Session => ({
      id: id('s'), title, kind, startsAt: start(minutes), durationMin: u.session.durationMin, capacity: u.session.capacity,
      status: 'scheduled', createdAt: iso(now()),
    });
    const book = (s: Session, name: string, status: Booking['status']): Booking => ({
      id: id('b'), sessionId: s.id, name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, notes: '',
      status, createdAt: iso(now()), updatedAt: iso(now()), tokenHash: hash(randomBytes(24).toString('base64url')),
    });
    if (mode() === 'demo') {
      if (kind === 'group' || kind === 'webinar') {
        const sessions = [mk(t.texts.title || u.shortName, 5), mk(t.texts.title || u.shortName, 24 * 60), mk(t.texts.title || u.shortName, 3 * 24 * 60)];
        d.sessions.push(...sessions);
        SAMPLE_NAMES.slice(0, 3).forEach((n) => d.bookings.push(book(sessions[0], n, 'booked')));
      } else {
        const visit = mk(u.copy.visit.title ?? 'Video call', 0);
        visit.title = u.shortName;
        const later = mk(u.shortName, 26 * 60);
        d.sessions.push(visit, later);
        d.bookings.push(book(visit, SAMPLE_NAMES[0], u.admit ? 'waiting' : 'booked'), book(later, SAMPLE_NAMES[1], 'booked'));
      }
    }
    d.seeded = iso(now());
  });
}

/** Wall-clock time in a time zone → UTC instant. */
export function zoned(date: string, hour: number, minute: number, timeZone: string): number {
  const [y, m, d] = date.split('-').map(Number);
  let guess = Date.UTC(y, m - 1, d, hour, minute);
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
      .formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
    const shown = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute));
    guess -= shown - Date.UTC(y, m - 1, d, hour, minute);
  }
  return guess;
}

export function slots(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new KitError('invalid_date', 'Use a date like 2026-12-30.', 422);
  ensureSeeded();
  const db = load();
  const u = useCase();
  const tz = env.timezone;
  const weekday = new Date(zoned(date, 12, 0, tz)).toLocaleDateString('en-US', { timeZone: tz, weekday: 'short' });
  const taken = new Set(db.sessions.filter((s) => s.kind === 'slot' && db.bookings.some((b) => b.sessionId === s.id && active(b))).map((s) => s.startsAt));
  const out: { startsAt: string; available: boolean }[] = [];
  if (!['Sat', 'Sun'].includes(weekday)) {
    for (let minutes = 9 * 60; minutes + u.session.durationMin <= 17 * 60; minutes += u.session.durationMin) {
      const t = zoned(date, Math.floor(minutes / 60), minutes % 60, tz);
      if (t > now()) out.push({ startsAt: iso(t), available: !taken.has(iso(t)) });
    }
  }
  return { date, timezone: tz, slots: out };
}

export function sessions() {
  ensureSeeded();
  const db = load();
  return { sessions: db.sessions.filter((s) => (s.kind === 'group' || s.kind === 'webinar') && endOf(s) > now() && s.status !== 'ended')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((s) => publicSession(s, db)) };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function createBooking(input: { name?: string; email?: string; notes?: string; startsAt?: string; sessionId?: string }) {
  ensureSeeded();
  const u = useCase();
  const kind = sessionKind();
  const name = String(input.name ?? '').trim().slice(0, 60);
  const email = String(input.email ?? '').trim().toLowerCase();
  if (!name) throw new KitError('invalid', 'Please enter your name.', 422);
  if ((kind !== 'queue' || email) && !EMAIL.test(email)) throw new KitError('invalid', 'Please enter a valid e-mail address.', 422);
  const guestToken = randomBytes(32).toString('base64url');

  const { booking, session } = update((db) => {
    let session: Session | undefined;
    if (kind === 'slot') {
      const startsAt = input.startsAt && !Number.isNaN(Date.parse(input.startsAt)) ? iso(Date.parse(input.startsAt)) : '';
      const date = startsAt.slice(0, 10);
      if (!startsAt || Date.parse(startsAt) < now() || !slotOffered(startsAt, date)) throw new KitError('invalid_slot', 'Please pick one of the free times.', 422);
      const clash = db.sessions.find((s) => s.kind === 'slot' && s.startsAt === startsAt && db.bookings.some((b) => b.sessionId === s.id && active(b)));
      if (clash) throw new KitError('taken', 'Someone just booked this time. Please pick another.', 409);
      session = { id: id('s'), title: u.shortName, kind, startsAt, durationMin: u.session.durationMin, capacity: 1, status: 'scheduled', createdAt: iso(now()) };
      db.sessions.push(session);
    } else if (kind === 'queue') {
      session = { id: id('s'), title: u.shortName, kind, startsAt: iso(now()), durationMin: u.session.durationMin, capacity: 1, status: 'scheduled', createdAt: iso(now()) };
      db.sessions.push(session);
    } else {
      session = db.sessions.find((s) => s.id === input.sessionId && s.kind === kind);
      if (!session || endOf(session) < now()) throw new KitError('not_found', 'This session is not available any more.', 404);
      const taken = db.bookings.filter((b) => b.sessionId === session!.id && active(b)).length;
      if (taken >= session.capacity) throw new KitError('full', u.copy.book.full ?? 'This session is full.', 409);
    }
    const booking: Booking = {
      id: id('b'), sessionId: session.id, name, email, notes: String(input.notes ?? '').trim().slice(0, 500),
      status: kind === 'queue' ? 'waiting' : 'booked', createdAt: iso(now()), updatedAt: iso(now()), tokenHash: hash(guestToken),
    };
    db.bookings.push(booking);
    return { booking, session };
  });

  if (mode() === 'live') {
    if (kind === 'webinar') {
      await ensureMeeting(session.id);
      const s = load().sessions.find((x) => x.id === session.id)!;
      if (s.meetingId && email) await mh.addRegistrant({ meetingId: s.meetingId, name, email }).catch(() => undefined);
    } else if (kind === 'slot' || kind === 'queue') {
      await ensureMeeting(session.id);
    }
  }
  const db = load();
  return { booking: publicBooking(booking), session: publicSession(db.sessions.find((s) => s.id === session.id)!, db), guestToken };
}

function slotOffered(startsAt: string, _date: string): boolean {
  const tz = env.timezone;
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(startsAt));
  return slots(local).slots.some((s) => s.startsAt === startsAt);
}

function guestBooking(db: Db, bookingId: string, token: string | null): Booking {
  const b = db.bookings.find((x) => x.id === bookingId);
  if (!b || !token || b.tokenHash !== hash(token)) throw new KitError('not_found', 'This booking was not found.', 404);
  return b;
}

export function getBooking(bookingId: string, token: string | null) {
  const db = load();
  const b = guestBooking(db, bookingId, token);
  return { booking: publicBooking(b), session: publicSession(db.sessions.find((s) => s.id === b.sessionId)!, db) };
}

export function checkin(bookingId: string, token: string | null) {
  return update((db) => {
    const b = guestBooking(db, bookingId, token);
    if (b.status === 'booked') {
      b.status = 'waiting';
      b.updatedAt = iso(now());
    }
    return { booking: publicBooking(b) };
  });
}

export async function join(bookingId: string, token: string | null) {
  const db = load();
  const b = guestBooking(db, bookingId, token);
  const s = db.sessions.find((x) => x.id === b.sessionId)!;
  const u = useCase();
  if (b.status === 'cancelled') throw new KitError('cancelled', 'This booking was cancelled.', 409);
  if (u.admit && !['admitted', 'joined'].includes(b.status)) throw new KitError('not_admitted', 'Please wait to be let in.', 409);
  if (!u.admit && mode() === 'live') {
    if (now() < Date.parse(s.startsAt) - env.joinEarlyMinutes * 60_000) throw new KitError('too_early', 'It is too early to join.', 409, { startsAt: s.startsAt });
    if (now() > endOf(s)) throw new KitError('ended', 'This session has ended.', 409);
  }
  const joinInfo = await meetingJoin(s.id, { role: 'guest', name: b.name, email: b.email, userId: `guest-${b.id}` });
  update((d) => {
    const x = d.bookings.find((y) => y.id === b.id)!;
    x.status = 'joined';
    x.updatedAt = iso(now());
  });
  return { join: joinInfo };
}

/** Create the Meet Hour meeting for a session when it has none yet (live mode). */
async function ensureMeeting(sessionId: string): Promise<void> {
  const s = load().sessions.find((x) => x.id === sessionId)!;
  if (s.meetingId) return;
  const passcode = randomBytes(6).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x').slice(0, 8);
  const created = s.kind === 'webinar'
    ? await mh.scheduleWebinar({ title: s.title, startsAt: new Date(s.startsAt), durationMin: s.durationMin })
    : await mh.scheduleMeeting({ title: s.title, startsAt: new Date(s.startsAt), durationMin: s.durationMin, passcode, options: look.settings().meetingOptions });
  update((db) => {
    const x = db.sessions.find((y) => y.id === sessionId)!;
    x.meetingId = created.meetingId;
    x.passcode = created.passcode || passcode;
  });
}

interface Who { role: 'host' | 'guest'; name: string; email?: string; userId: string }

/** The SDK join payload for a session: demo token in demo mode, the account's own meeting in live mode. */
async function meetingJoin(sessionId: string, who: Who) {
  const conf = look.settings();
  const ui = look.uiConfig(conf);
  const config = look.configFor(conf);
  const base = { domain: env.domain, displayName: who.name, role: who.role, scriptUrl: `${env.apiBase}/libs/${env.sdkRelease}/external_api.min.js`, apiBase: env.apiBase,
    conference: look.forJoin(conf) };
  if (mode() === 'demo') {
    let s = load().sessions.find((x) => x.id === sessionId)!;
    const valid = s.meetingId && s.demoExpiresAt && Date.parse(s.demoExpiresAt) > now() + 30_000;
    let t: mh.DemoToken;
    try {
      t = await mh.demoToken({ role: who.role, name: who.name, meetingId: valid ? s.meetingId : undefined, lobby: false, options: conf.meetingOptions, ui, config: conf.config });
    } catch (e) {
      if (e instanceof mh.MeetHourError && e.code === 'unknown_meeting') t = await mh.demoToken({ role: who.role, name: who.name, options: conf.meetingOptions, ui, config: conf.config });
      else throw e;
    }
    update((db) => {
      const x = db.sessions.find((y) => y.id === sessionId)!;
      x.meetingId = t.meeting_id;
      x.passcode = t.passcode;
      x.demoExpiresAt = t.expires_at;
      s = x;
    });
    const domain = t.domain || env.domain;
    return { ...base, domain, meetingId: t.meeting_id, jwt: t.jwt, passcode: t.passcode, apiKey: t.api_key ?? '', demo: true, expiresAt: t.expires_at,
      joinUrl: joinUrl(domain, t.meeting_id, t.passcode, t.jwt) };
  }
  await ensureMeeting(sessionId);
  const s = load().sessions.find((x) => x.id === sessionId)!;
  const jwt = s.kind === 'webinar'
    ? await mh.webinarToken({ meetingId: s.meetingId!, host: who.role === 'host', name: who.name, email: who.email, userId: who.userId })
    : await mh.joinToken({ meetingId: s.meetingId!, userId: who.userId, name: who.name, email: who.email, host: who.role === 'host', ui, config });
  return { ...base, meetingId: s.meetingId!, jwt, passcode: s.passcode ?? '', apiKey: env.apiKey, demo: false, expiresAt: iso(endOf(s)),
    joinUrl: joinUrl(env.domain, s.meetingId!, s.passcode ?? '', jwt) };
}

/** This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token. */
export function joinUrl(domain: string, meetingId: string, passcode: string, jwt: string): string {
  const q = new URLSearchParams();
  if (passcode) q.set('pcode', passcode);
  q.set('mt', jwt);
  return `https://${domain}/${encodeURIComponent(meetingId)}?${q.toString()}`;
}

// ---- Host ----------------------------------------------------------------------------------------------------------

export function hostCookieValue(): string {
  return hash(`${env.hostCode}:meethour-kit-host`);
}

export function hostAllowed(code: string | null | undefined, cookie: string | null | undefined): boolean {
  if (!env.hostCode) return false;
  return (code != null && code === env.hostCode) || (cookie != null && cookie === hostCookieValue());
}

export function overview() {
  ensureSeeded();
  const db = load();
  const pairs = db.bookings.filter(active).map((b) => ({ booking: publicBooking(b), session: db.sessions.find((s) => s.id === b.sessionId)! }))
    .filter((p) => p.session);
  const waiting = pairs.filter((p) => p.booking.status === 'waiting' && endOf(p.session) > now() - 60 * 60_000)
    .map((p) => ({ booking: p.booking, session: publicSession(p.session, db) }));
  const upcoming = db.sessions.filter((s) => endOf(s) > now() && s.status !== 'ended').sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 20)
    .map((s) => ({ session: publicSession(s, db), bookings: db.bookings.filter((b) => b.sessionId === s.id && active(b)).map(publicBooking) }));
  return { waiting, upcoming, events: db.events.slice(-20).reverse(), mode: mode() };
}

export async function createSession(input: { title?: string; startsAt?: string; durationMin?: number; capacity?: number }) {
  const kind = sessionKind();
  if (kind !== 'group' && kind !== 'webinar') throw new KitError('invalid', 'This kit books sessions from free times instead.', 422);
  const title = String(input.title ?? '').trim().slice(0, 120);
  const startsAt = input.startsAt && !Number.isNaN(Date.parse(input.startsAt)) ? iso(Date.parse(input.startsAt)) : '';
  const durationMin = Math.max(5, Math.min(480, Number(input.durationMin) || useCase().session.durationMin));
  const capacity = Math.max(1, Math.min(10000, Number(input.capacity) || useCase().session.capacity));
  if (!title || !startsAt || Date.parse(startsAt) < now() - 60_000) throw new KitError('invalid', 'Enter a title and a start time in the future.', 422);
  const session = update((db) => {
    const s: Session = { id: id('s'), title, kind, startsAt, durationMin, capacity, status: 'scheduled', createdAt: iso(now()) };
    db.sessions.push(s);
    return s;
  });
  if (mode() === 'live') await ensureMeeting(session.id);
  const db = load();
  return { session: publicSession(db.sessions.find((s) => s.id === session.id)!, db) };
}

export function admit(bookingId: string) {
  return update((db) => {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) throw new KitError('not_found', 'This booking was not found.', 404);
    b.status = 'admitted';
    b.updatedAt = iso(now());
    return { booking: publicBooking(b) };
  });
}

export async function hostJoin(sessionId: string, name?: string) {
  const s = load().sessions.find((x) => x.id === sessionId);
  if (!s) throw new KitError('not_found', 'This session was not found.', 404);
  const join = await meetingJoin(s.id, { role: 'host', name: String(name || useCase().hostLabel).slice(0, 60), userId: 'host' });
  update((db) => {
    const x = db.sessions.find((y) => y.id === s.id)!;
    x.status = 'live';
  });
  return { join };
}

export async function hostContacts() {
  if (mode() === 'demo') return { contacts: SAMPLE_NAMES.map((n, i) => ({ id: `demo-${i + 1}`, name: n, email: `${n.split(' ')[0].toLowerCase()}@example.com` })) };
  return { contacts: await mh.contacts() };
}

export async function hostRecordings() {
  if (mode() === 'demo') return { recordings: [] };
  return { recordings: await mh.recordings() };
}

/** Record a webhook from Meet Hour after checking its signature. */
export function receiveWebhook(raw: string, signature: string | null) {
  if (!mh.verifySignature(raw, signature, env.webhookSecret)) throw new KitError('bad_signature', 'The webhook signature does not match.', 401);
  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new KitError('invalid', 'The webhook body is not JSON.', 422);
  }
  const meetingId = String(body?.data?.meeting_id ?? body?.data?.room ?? '');
  const event: WebhookEvent = { id: String(body?.event_id ?? id('e')), type: String(body?.event_type ?? 'unknown'), meetingId, receivedAt: iso(now()), verified: true, data: body?.data ?? null };
  update((db) => {
    db.events.push(event);
    db.events = db.events.slice(-200);
    if (event.type === 'join_meeting' && meetingId) db.sessions.filter((s) => s.meetingId === meetingId).forEach((s) => (s.status = 'live'));
  });
  return { ok: true };
}

/** A signed sample event, sent to this kit's own receiver, so the host sees the webhook path work. */
export async function webhookTest(origin: string) {
  const body = JSON.stringify({ event_type: 'test', event_id: id('e'), timestamp: Math.floor(now() / 1000), data: { meeting_id: 'TEST', message: 'Webhook test from the kit' } });
  const res = await fetch(`${origin}/api/webhooks/meethour`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': mh.sign(body, env.webhookSecret) }, body, cache: 'no-store' });
  if (!res.ok) throw new KitError('webhook_failed', 'The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.', 502);
  return { event: load().events.at(-1) };
}
