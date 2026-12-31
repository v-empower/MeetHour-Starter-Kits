// The kit API's logic (contract/kit-api.md 1.1): slots, sessions, bookings, waiting room, joining (tokens by role),
// payments and orders, the silent observer, the host dashboard, webhooks. src/lib/server/api.ts maps the contract's
// routes onto these functions; nothing here knows about HTTP.
import { createHash, randomBytes } from 'node:crypto';
import * as look from './conference';
import { http } from './http';
import { env, mode, paidBookings, payments, products as productList, theme, useCase } from './kit';
import * as mh from './meethour';
import { load, newId, update, type Booking, type Db, type Order, type Session, type SessionKind, type WebhookEvent } from './store';
import * as stripe from './stripe';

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
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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
  const { tokenHash: _hash, checkoutId: _checkout, ...rest } = b;
  return { ...rest, paymentStatus: b.paymentStatus ?? 'none' };
}

export function publicOrder(o: Order) {
  const { tokenHash: _hash, checkoutId: _checkout, ...rest } = o;
  return rest;
}

/** Payment fields of a new booking: unpaid with the price when the use case sells bookings. */
function bookingPayment(): Pick<Booking, 'paymentStatus' | 'amount' | 'currency'> {
  const p = payments();
  return paidBookings() && p ? { paymentStatus: 'unpaid', amount: p.price ?? 0, currency: p.currency } : { paymentStatus: 'none' };
}

/** Sample data for demo mode, relative to now: sessions to book and a few guests (paid, when the use case sells bookings). */
export function ensureSeeded(): void {
  if (load().seeded) return;
  update((d) => {
    if (d.seeded) return;
    const u = useCase();
    const t = theme();
    const kind = sessionKind();
    const start = (minutes: number) => iso(Math.ceil((now() + minutes * 60_000) / 300_000) * 300_000);
    const mk = (title: string, minutes: number): Session => ({
      id: newId('s'), title, kind, startsAt: start(minutes), durationMin: u.session.durationMin, capacity: u.session.capacity,
      status: 'scheduled', createdAt: iso(now()),
    });
    const pay = bookingPayment();
    const book = (s: Session, name: string, status: Booking['status']): Booking => ({
      id: newId('b'), sessionId: s.id, name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, notes: '',
      status, ...pay, ...(pay.paymentStatus === 'unpaid' ? { paymentStatus: 'paid' as const, paidAt: iso(now()) } : {}),
      createdAt: iso(now()), updatedAt: iso(now()), tokenHash: hash(randomBytes(24).toString('base64url')),
    });
    if (mode() === 'demo') {
      if (kind === 'group' || kind === 'webinar') {
        const title = t.texts.title || u.shortName;
        const sessions = [mk(title, 5), mk(title, 24 * 60), mk(title, 3 * 24 * 60)];
        d.sessions.push(...sessions);
        SAMPLE_NAMES.slice(0, 3).forEach((n) => d.bookings.push(book(sessions[0], n, 'booked')));
      } else {
        const visit = mk(u.shortName, 0);
        const later = mk(u.shortName, 26 * 60);
        d.sessions.push(visit, later);
        d.bookings.push(book(visit, SAMPLE_NAMES[0], u.admit ? 'waiting' : 'booked'), book(later, SAMPLE_NAMES[1], 'booked'));
      }
    }
    d.seeded = iso(now());
  });
}

/** Wall-clock time in a time zone → UTC instant (ms). */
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

/** Free times of a day: every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays, future only. */
export function slots(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`))) throw new KitError('invalid_date', 'Use a date like 2026-12-30.', 422);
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

/** Classes and webinars to book: upcoming and live, soonest first. */
export function sessions() {
  ensureSeeded();
  const db = load();
  return {
    sessions: db.sessions.filter((s) => (s.kind === 'group' || s.kind === 'webinar') && endOf(s) > now() && s.status !== 'ended')
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((s) => publicSession(s, db)),
  };
}

function slotOffered(startsAt: string): boolean {
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: env.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(startsAt));
  return slots(local).slots.some((s) => s.startsAt === startsAt);
}

export async function createBooking(input: { name?: unknown; email?: unknown; notes?: unknown; startsAt?: unknown; sessionId?: unknown }) {
  ensureSeeded();
  const u = useCase();
  const kind = sessionKind();
  const name = String(input.name ?? '').trim().slice(0, 60);
  const email = String(input.email ?? '').trim().toLowerCase();
  if (!name) throw new KitError('invalid', 'Please enter your name.', 422);
  if ((kind !== 'queue' || email) && !EMAIL.test(email)) throw new KitError('invalid', 'Please enter a valid e-mail address.', 422);
  const guestToken = randomBytes(32).toString('base64url');
  const askedStart = typeof input.startsAt === 'string' && !Number.isNaN(Date.parse(input.startsAt)) ? iso(Date.parse(input.startsAt)) : '';
  if (kind === 'slot' && (!askedStart || Date.parse(askedStart) < now() || !slotOffered(askedStart))) {
    throw new KitError('invalid_slot', 'Please pick one of the free times.', 422);
  }

  const { booking, session } = update((db) => {
    let session: Session | undefined;
    if (kind === 'slot') {
      const clash = db.sessions.find((s) => s.kind === 'slot' && s.startsAt === askedStart && db.bookings.some((b) => b.sessionId === s.id && active(b)));
      if (clash) throw new KitError('taken', 'Someone just booked this time. Please pick another.', 409);
      session = { id: newId('s'), title: u.shortName, kind, startsAt: askedStart, durationMin: u.session.durationMin, capacity: 1, status: 'scheduled', createdAt: iso(now()) };
      db.sessions.push(session);
    } else if (kind === 'queue') {
      session = { id: newId('s'), title: u.shortName, kind, startsAt: iso(now()), durationMin: u.session.durationMin, capacity: 1, status: 'scheduled', createdAt: iso(now()) };
      db.sessions.push(session);
    } else {
      session = db.sessions.find((s) => s.id === input.sessionId && s.kind === kind);
      if (!session || endOf(session) < now()) throw new KitError('not_found', 'This session is not available any more.', 404);
      const sid = session.id;
      if (db.bookings.filter((b) => b.sessionId === sid && active(b)).length >= session.capacity) {
        throw new KitError('full', u.copy.book.full ?? 'This session is full.', 409);
      }
    }
    const booking: Booking = {
      id: newId('b'), sessionId: session.id, name, email, notes: String(input.notes ?? '').trim().slice(0, 500),
      status: kind === 'queue' ? 'waiting' : 'booked', ...bookingPayment(), createdAt: iso(now()), updatedAt: iso(now()), tokenHash: hash(guestToken),
    };
    db.bookings.push(booking);
    return { booking, session };
  });

  // Live mode schedules the Meet Hour meeting at once (the host dashboard shows "Scheduled on Meet Hour"); demo mode
  // makes the demo meeting at the first join.
  if (mode() === 'live') {
    await ensureMeeting(session.id);
    if (kind === 'webinar' && email) {
      const s = load().sessions.find((x) => x.id === session.id);
      if (s?.meetingId) await mh.addRegistrant({ meetingId: s.meetingId, name, email }).catch(() => undefined);
    }
  }
  const db = load();
  return { booking: publicBooking(booking), session: publicSession(db.sessions.find((s) => s.id === session.id)!, db), guestToken };
}

function guestBooking(db: Db, bookingId: string, token: string | null): Booking {
  const b = db.bookings.find((x) => x.id === bookingId);
  if (!b || !token || b.tokenHash !== hash(token)) throw new KitError('not_found', 'This booking was not found.', 404);
  return b;
}

export async function getBooking(bookingId: string, token: string | null) {
  let db = load();
  let b = guestBooking(db, bookingId, token);
  // Back from Stripe without a webhook (local development): ask Stripe whether the checkout was paid.
  if (b.paymentStatus === 'unpaid' && b.checkoutId && env.stripeSecretKey && await stripe.checkoutPaid(b.checkoutId).catch(() => false)) {
    markPaid({ bookingId: b.id });
    db = load();
    b = guestBooking(db, bookingId, token);
  }
  return { booking: publicBooking(b), session: publicSession(db.sessions.find((s) => s.id === b.sessionId)!, db) };
}

// ---- Payments (contract "Payments") --------------------------------------------------------------------------------

/** returnUrl when it points back at this kit (KIT_PUBLIC_URL, else the request's address), else the kit's own page. */
function backTo(returnUrl: unknown, origin: string, fallback: string): string {
  const base = env.publicUrl || origin;
  return typeof returnUrl === 'string' && returnUrl.startsWith(base) ? returnUrl : `${base}${fallback}`;
}

function markPaid(ref: { bookingId?: string; orderId?: string }) {
  update((db) => {
    const b = ref.bookingId ? db.bookings.find((x) => x.id === ref.bookingId) : undefined;
    if (b && b.paymentStatus === 'unpaid') Object.assign(b, { paymentStatus: 'paid', paidAt: iso(now()), updatedAt: iso(now()) });
    const o = ref.orderId ? db.orders.find((x) => x.id === ref.orderId) : undefined;
    if (o && o.status !== 'paid') Object.assign(o, { status: 'paid', paidAt: iso(now()) });
  });
}

/** Pay a booking: test payments mark it paid; with Stripe, a Checkout Session the guest is sent to. */
export async function pay(bookingId: string, token: string | null, input: { returnUrl?: unknown }, origin: string) {
  const db = load();
  const b = guestBooking(db, bookingId, token);
  const p = payments();
  if (p?.mode !== 'booking' || b.paymentStatus === 'none' || !b.paymentStatus) throw new KitError('no_payment', 'This booking has nothing to pay.', 409);
  if (b.paymentStatus === 'paid') return { booking: publicBooking(b) };
  if (p.provider === 'test') {
    markPaid({ bookingId: b.id });
    return { booking: publicBooking(load().bookings.find((x) => x.id === b.id)!) };
  }
  const session = db.sessions.find((s) => s.id === b.sessionId)!;
  const page = `/visit/${b.id}/waiting?t=${encodeURIComponent(token ?? '')}`;
  const checkout = await stripe.createCheckout({
    name: `${p.label ?? useCase().shortName}: ${session.title}`.slice(0, 120),
    amount: b.amount ?? p.price ?? 0, currency: b.currency ?? p.currency, email: b.email || undefined,
    reference: b.id, metadata: { booking_id: b.id },
    successUrl: backTo(input.returnUrl, origin, `${page}&paid=1`), cancelUrl: backTo(input.returnUrl, origin, page),
  });
  update((d) => { d.bookings.find((x) => x.id === b.id)!.checkoutId = checkout.id; });
  return { booking: publicBooking(load().bookings.find((x) => x.id === b.id)!), checkoutUrl: checkout.url };
}

export function products() {
  return { products: productList() };
}

export async function createOrder(input: { productId?: unknown; quantity?: unknown; name?: unknown; email?: unknown; returnUrl?: unknown }, origin: string) {
  const p = payments();
  const product = productList().find((x) => x.id === input.productId);
  if (p?.mode !== 'products' || !product) throw new KitError('not_found', 'This product is not available.', 404);
  const quantity = Math.max(1, Math.min(10, Math.floor(Number(input.quantity) || 1)));
  const name = String(input.name ?? '').trim().slice(0, 60);
  const email = String(input.email ?? '').trim().toLowerCase();
  if (!name) throw new KitError('invalid', 'Please enter your name.', 422);
  if (!EMAIL.test(email)) throw new KitError('invalid', 'Please enter a valid e-mail address.', 422);
  const orderToken = randomBytes(32).toString('base64url');
  const order: Order = {
    id: newId('o'), productId: product.id, productName: product.name, quantity, amount: product.price * quantity,
    currency: product.currency, buyerName: name, buyerEmail: email, status: 'unpaid', createdAt: iso(now()), paidAt: null, tokenHash: hash(orderToken),
  };
  update((db) => { db.orders.push(order); db.orders = db.orders.slice(-500); });
  if (p.provider === 'test') {
    markPaid({ orderId: order.id });
    return { order: publicOrder(findOrder(order.id)!), orderToken };
  }
  const checkout = await stripe.createCheckout({
    name: product.name, amount: order.amount, currency: order.currency, quantity, email,
    reference: order.id, metadata: { order_id: order.id },
    successUrl: backTo(input.returnUrl, origin, `/?order=${order.id}&paid=1`), cancelUrl: backTo(input.returnUrl, origin, '/'),
  });
  update((db) => { db.orders.find((x) => x.id === order.id)!.checkoutId = checkout.id; });
  return { order: publicOrder(findOrder(order.id)!), orderToken, checkoutUrl: checkout.url };
}

function findOrder(orderId: string): Order | undefined {
  return load().orders.find((o) => o.id === orderId);
}

export async function getOrder(orderId: string, token: string | null) {
  let o = findOrder(orderId);
  if (!o || !token || o.tokenHash !== hash(token)) throw new KitError('not_found', 'This order was not found.', 404);
  if (o.status === 'unpaid' && o.checkoutId && env.stripeSecretKey && await stripe.checkoutPaid(o.checkoutId).catch(() => false)) {
    markPaid({ orderId: o.id });
    o = findOrder(orderId)!;
  }
  return { order: publicOrder(o) };
}

/** Stripe webhook: checkout.session.completed and paid marks the booking or order paid. */
export function receiveStripeWebhook(raw: string, signature: string | null) {
  if (!stripe.verifyStripeSignature(raw, signature, env.stripeWebhookSecret)) throw new KitError('bad_signature', 'The Stripe signature does not match.', 400);
  let event: any;
  try {
    event = JSON.parse(raw);
  } catch {
    throw new KitError('invalid', 'The webhook body is not JSON.', 400);
  }
  const s = event?.data?.object ?? {};
  if (event?.type === 'checkout.session.completed' && s.payment_status === 'paid') {
    markPaid({ bookingId: s.metadata?.booking_id, orderId: s.metadata?.order_id });
  }
  return { received: true };
}

// ---- Waiting room and joining --------------------------------------------------------------------------------------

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
  if (b.paymentStatus === 'unpaid') throw new KitError('payment_required', u.copy.pay?.required ?? 'Please pay to join.', 402);
  if (u.admit && !['admitted', 'joined'].includes(b.status)) throw new KitError('not_admitted', 'Please wait to be let in.', 409);
  // Demo mode skips the time check so the whole flow can be tried in a minute.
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
    : await mh.scheduleMeeting({ title: s.title, startsAt: new Date(s.startsAt), durationMin: s.durationMin, passcode,
      options: look.settings().meetingOptions, ghostOwner: Boolean(useCase().observer) });
  update((db) => {
    const x = db.sessions.find((y) => y.id === sessionId)!;
    x.meetingId = created.meetingId;
    x.passcode = created.passcode || passcode;
  });
}

interface Who { role: 'host' | 'guest' | 'observer'; name: string; email?: string; userId: string }

/** The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. */
async function meetingJoin(sessionId: string, who: Who) {
  const observer = who.role === 'observer';
  const conf = observer ? { ...look.settings(), toolbar: look.GHOST_TOOLBAR } : look.settings();
  const ui = look.uiConfig(conf);
  const config = look.configFor(conf);
  const conference = look.forJoin(conf);
  if (observer) Object.assign(conference.featureFlags, { 'invite.enabled': false, 'recording.enabled': false, 'live-streaming.enabled': false });
  const base = {
    domain: env.domain, displayName: who.name, role: who.role, scriptUrl: `${env.apiBase}/libs/${env.sdkRelease}/external_api.min.js`, apiBase: env.apiBase,
    conference, ...(observer ? { observerVisible: mode() === 'demo' } : {}),
  };
  if (mode() === 'demo') {
    // The demo token has no ghost mode: the observer joins as a guest, visibly, with the read-only buttons.
    const demoRole = observer ? 'guest' : (who.role as 'host' | 'guest');
    const demoName = observer ? `${who.name} (observer)` : who.name;
    const s = load().sessions.find((x) => x.id === sessionId)!;
    const valid = s.meetingId && s.demoExpiresAt && Date.parse(s.demoExpiresAt) > now() + 30_000;
    const ask = (meetingId?: string) => mh.demoToken({ role: demoRole, name: demoName, meetingId, lobby: false, options: conf.meetingOptions, ui, config: conf.config });
    let t: mh.DemoToken;
    try {
      t = await ask(valid ? s.meetingId : undefined);
    } catch (e) {
      if (e instanceof mh.MeetHourError && e.code === 'unknown_meeting') t = await ask();
      else throw e;
    }
    update((db) => {
      const x = db.sessions.find((y) => y.id === sessionId)!;
      x.meetingId = t.meeting_id;
      x.passcode = t.passcode;
      x.demoExpiresAt = t.expires_at;
    });
    // The demo meeting runs on the conference the demo service issues tokens for (its domain), not MEETHOUR_CONFERENCE_DOMAIN.
    const domain = t.domain || env.domain;
    return { ...base, domain, meetingId: t.meeting_id, jwt: t.jwt, passcode: t.passcode ?? '', apiKey: t.api_key ?? '', demo: true, expiresAt: t.expires_at,
      joinUrl: joinUrl(domain, t.meeting_id, t.passcode ?? '', t.jwt) };
  }
  await ensureMeeting(sessionId);
  const s = load().sessions.find((x) => x.id === sessionId)!;
  // The observer: a moderator token for the account's own e-mail, which Meet Hour hides (meeting scheduled with ghost_owner).
  const host = who.role === 'host' || observer;
  const email = observer ? env.username : who.email;
  const jwt = s.kind === 'webinar'
    ? await mh.webinarToken({ meetingId: s.meetingId!, host, name: who.name, email, userId: who.userId })
    : await mh.joinToken({ meetingId: s.meetingId!, userId: who.userId, name: who.name, email, host, ui, config });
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

/** The host cookie's value: a hash of the host code, never the code. */
export function hostCookieValue(): string {
  return hash(`${env.hostCode}:meethour-kit-host`);
}

/** Signed in with the host code: the X-Host-Code header (mobile) or the kit_host cookie (web). */
export function hostAllowed(code: string | null | undefined, cookie: string | null | undefined): boolean {
  if (!env.hostCode) return false;
  return (code != null && code === env.hostCode) || (cookie != null && cookie === hostCookieValue());
}

export function overview() {
  ensureSeeded();
  const db = load();
  const pairs = db.bookings.filter(active).map((b) => ({ booking: publicBooking(b), session: db.sessions.find((s) => s.id === b.sessionId) }))
    .filter((p): p is { booking: ReturnType<typeof publicBooking>; session: Session } => Boolean(p.session));
  const waiting = pairs.filter((p) => p.booking.status === 'waiting' && endOf(p.session) > now() - 60 * 60_000)
    .map((p) => ({ booking: p.booking, session: publicSession(p.session, db) }));
  const upcoming = db.sessions.filter((s) => endOf(s) > now() && s.status !== 'ended').sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 20)
    .map((s) => ({ session: publicSession(s, db), bookings: db.bookings.filter((b) => b.sessionId === s.id && active(b)).map(publicBooking) }));
  const orders = db.orders.slice(-20).reverse().map(publicOrder);
  return { waiting, upcoming, events: db.events.slice(-20).reverse(), orders, mode: mode() };
}

export async function createSession(input: { title?: unknown; startsAt?: unknown; durationMin?: unknown; capacity?: unknown }) {
  const kind = sessionKind();
  if (kind !== 'group' && kind !== 'webinar') throw new KitError('invalid', 'This kit books sessions from free times instead.', 422);
  const title = String(input.title ?? '').trim().slice(0, 120);
  const startsAt = typeof input.startsAt === 'string' && !Number.isNaN(Date.parse(input.startsAt)) ? iso(Date.parse(input.startsAt)) : '';
  const durationMin = Math.max(5, Math.min(480, Number(input.durationMin) || useCase().session.durationMin));
  const capacity = Math.max(1, Math.min(10000, Number(input.capacity) || useCase().session.capacity));
  if (!title || !startsAt || Date.parse(startsAt) < now() - 60_000) throw new KitError('invalid', 'Enter a title and a start time in the future.', 422);
  const session = update((db) => {
    const s: Session = { id: newId('s'), title, kind, startsAt, durationMin, capacity, status: 'scheduled', createdAt: iso(now()) };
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

export async function hostJoin(sessionId: string, name?: unknown) {
  const s = load().sessions.find((x) => x.id === sessionId);
  if (!s) throw new KitError('not_found', 'This session was not found.', 404);
  const join = await meetingJoin(s.id, { role: 'host', name: String(name || useCase().hostLabel).slice(0, 60), userId: 'host' });
  update((db) => { db.sessions.find((y) => y.id === s.id)!.status = 'live'; });
  return { join };
}

/** Silent observer (quality review): watches the session without being shown (contract "Silent observer"). */
export async function observe(sessionId: string, name?: unknown) {
  if (!useCase().observer) throw new KitError('not_found', 'This kit has no silent observer.', 404);
  const s = load().sessions.find((x) => x.id === sessionId);
  if (!s) throw new KitError('not_found', 'This session was not found.', 404);
  return { join: await meetingJoin(s.id, { role: 'observer', name: String(name || 'Quality reviewer').slice(0, 60), userId: 'observer' }) };
}

export async function hostContacts() {
  if (mode() === 'demo') return { contacts: SAMPLE_NAMES.map((n, i) => ({ id: `demo-${i + 1}`, name: n, email: `${n.split(' ')[0].toLowerCase()}@example.com` })) };
  return { contacts: await mh.contacts() };
}

export async function hostRecordings() {
  if (mode() === 'demo') return { recordings: [] };
  return { recordings: await mh.recordings() };
}

// ---- Webhooks ------------------------------------------------------------------------------------------------------

/** Record a webhook from Meet Hour after checking its signature (X-Signature). */
export function receiveWebhook(raw: string, signature: string | null) {
  if (!mh.verifySignature(raw, signature, env.webhookSecret)) throw new KitError('bad_signature', 'The webhook signature does not match.', 401);
  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new KitError('invalid', 'The webhook body is not JSON.', 422);
  }
  const meetingId = String(body?.data?.meeting_id ?? body?.data?.room ?? '');
  const event: WebhookEvent = { id: String(body?.event_id ?? newId('e')), type: String(body?.event_type ?? 'unknown'), meetingId, receivedAt: iso(now()), verified: true, data: body?.data ?? null };
  update((db) => {
    db.events.push(event);
    db.events = db.events.slice(-200);
    if (event.type === 'join_meeting' && meetingId) db.sessions.filter((s) => s.meetingId === meetingId).forEach((s) => (s.status = 'live'));
  });
  return { ok: true };
}

/**
 * A signed sample event, posted to this kit's own receiver, so the host sees the webhook path work. When the receiver
 * cannot be reached over HTTP (tests, an unusual network) the same signed body is checked in-process.
 */
export async function webhookTest(receiverUrl: string) {
  const body = JSON.stringify({ event_type: 'test', event_id: newId('e'), timestamp: Math.floor(now() / 1000), data: { meeting_id: 'TEST', message: 'Webhook test from the kit' } });
  const signature = mh.sign(body, env.webhookSecret);
  let res: Response | null = null;
  try {
    res = await http(receiverUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': signature }, body, signal: AbortSignal.timeout(5000) });
  } catch {
    receiveWebhook(body, signature);
  }
  if (res && !res.ok) throw new KitError('webhook_failed', 'The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.', 502);
  return { event: load().events.at(-1) };
}
