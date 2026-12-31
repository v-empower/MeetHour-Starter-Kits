// The kit API's logic (contract/kit-api.md 1.1): slots, sessions, bookings, waiting room, joining, payments and orders,
// the host dashboard, the silent observer and webhooks. The kit API (src/routes/api.js) and the pages and their htmx
// fragments (src/routes/pages.js) call these functions; nothing here knows about HTTP.
import { createHash, randomBytes } from 'node:crypto';
import { env, kitConfig, mode, theme, useCase } from './kit.js';
import * as mh from './meethour.js';
import * as stripe from './stripe.js';
import * as look from './conference.js';
import { id, load, update } from './store.js';

/** @typedef {import('./store').Session} Session */
/** @typedef {import('./store').Booking} Booking */
/** @typedef {import('./store').Order} Order */
/** @typedef {import('./store').Db} Db */
/** @typedef {import('./store').SessionKind} SessionKind */

class KitError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [status]
   * @param {Record<string, unknown>} [extra]
   */
  constructor(code, message, status = 400, extra = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.extra = extra;
  }
}

const now = () => Date.now();
const iso = (/** @type {number} */ t) => new Date(t).toISOString();
const hash = (/** @type {string} */ s) => createHash('sha256').update(s).digest('hex');
const endOf = (/** @type {Session} */ s) => Date.parse(s.startsAt) + s.durationMin * 60_000;
const active = (/** @type {Booking} */ b) => b.status !== 'cancelled';
const cut = (/** @type {unknown} */ s, /** @type {number} */ n) => [...String(s ?? '').trim()].slice(0, n).join('');
const SAMPLE_NAMES = ['Jordan Reyes', 'Priya Nair', 'Sam Okafor', 'Lena Fischer', 'Mateo García', 'Aiko Tanaka'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The read-only buttons a silent observer gets (also sent as ui_config.TOOLBAR_BUTTONS). */
const GHOST_TOOLBAR = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];

/** @returns {SessionKind} */
function sessionKind() {
  return /** @type {const} */ ({ one_to_one: 'slot', queue: 'queue', group: 'group', webinar: 'webinar' })[useCase().flow];
}

/** @param {Session} s @param {Db} db */
function publicSession(s, db) {
  const taken = db.bookings.filter((b) => b.sessionId === s.id && active(b)).length;
  const status = s.status === 'scheduled' && endOf(s) < now() ? 'ended' : s.status;
  return { id: s.id, title: s.title, kind: s.kind, startsAt: s.startsAt, durationMin: s.durationMin, capacity: s.capacity,
    seatsLeft: Math.max(0, s.capacity - taken), status, hasMeeting: Boolean(s.meetingId) };
}

/** A booking as clients see it (no token hash, no Checkout Session id). */
function publicBooking(/** @type {Booking} */ b) {
  const { tokenHash: _hidden, checkoutId: _checkout, ...rest } = b;
  return { ...rest, paymentStatus: b.paymentStatus ?? 'none' };
}

function publicOrder(/** @type {Order} */ o) {
  const { tokenHash: _hidden, checkoutId: _checkout, ...rest } = o;
  return rest;
}

// ---- Payments -------------------------------------------------------------------------------------------------------

/**
 * What this use case takes payments for, and how (GET /config → payments): Stripe Checkout when STRIPE_SECRET_KEY is
 * set, otherwise test payments (marked paid at once, nothing charged). null when the use case takes no payments.
 * KIT_PRICE (minor units) and KIT_CURRENCY override the booking price.
 */
function payments() {
  const p = useCase().payment;
  if (!p || (p.mode !== 'booking' && p.mode !== 'products')) return null;
  const provider = env.stripeSecretKey ? 'stripe' : 'test';
  if (p.mode === 'products') return { provider, mode: 'products', price: null, currency: productList()[0]?.currency ?? null, label: null };
  const price = /^\d+$/.test(env.price) && Number(env.price) > 0 ? Number(env.price) : Math.max(0, Math.round(Number(p.price) || 0));
  const currency = /^[a-z]{3}$/i.test(env.currency) ? env.currency.toUpperCase() : String(p.currency || 'USD').toUpperCase();
  return { provider, mode: 'booking', price, currency, label: p.label ?? 'Booking' };
}

/** Does a booking cost something (payment.mode "booking" with a price)? */
function paidBookings() {
  const p = payments();
  return p?.mode === 'booking' && Number(p.price) > 0;
}

/** Payment fields of a new booking: unpaid with the price when the use case sells bookings. */
function bookingPayment() {
  const p = payments();
  return p && paidBookings()
    ? { paymentStatus: /** @type {const} */ ('unpaid'), amount: Number(p.price), currency: String(p.currency) }
    : { paymentStatus: /** @type {const} */ ('none') };
}

/**
 * The products of a use case that sells (kit.config.json "products" replaces the catalog's list), else none. Each one
 * as the API answers it: { id, name, description, price, currency, imageUrl } (imageUrl https:// or a path on the kit).
 * @returns {{ id: string, name: string, description: string, price: number, currency: string, imageUrl: string }[]}
 */
function productList() {
  const u = useCase();
  if (u.payment?.mode !== 'products') return [];
  const own = kitConfig().products;
  const list = Array.isArray(own) && own.length ? own : u.products ?? [];
  return list.filter((p) => p && typeof p === 'object' && String(p.id ?? '').trim() && Math.round(Number(p.price)) > 0).map((p) => {
    const currency = String(p.currency ?? '').toUpperCase();
    const image = String(p.imageUrl ?? p.image ?? '');
    return {
      id: cut(p.id, 64), name: cut(p.name || p.id, 120), description: cut(p.description, 300), price: Math.round(Number(p.price)),
      currency: /^[A-Z]{3}$/.test(currency) ? currency : 'USD', imageUrl: /^(https:\/\/|\/)/.test(image) ? image : '',
    };
  });
}

/** GET /api/kit/products: images kept on the kit (a path) are answered with the kit's address, for the mobile apps. */
function products(/** @type {string} */ origin = '') {
  const base = env.publicUrl || origin;
  return { products: productList().map((p) => ({ ...p, imageUrl: p.imageUrl.startsWith('/') && base ? `${base}${p.imageUrl}` : p.imageUrl })) };
}

/** returnUrl when it points back at this kit (KIT_PUBLIC_URL, else this request's address), else the kit's own page. */
function backTo(/** @type {unknown} */ returnUrl, /** @type {string} */ origin, /** @type {string} */ fallback) {
  const base = env.publicUrl || origin;
  const url = typeof returnUrl === 'string' ? returnUrl.trim() : '';
  return url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}?`) ? url : `${base}${fallback}`;
}

/** Stripe without webhooks (local development): ask Stripe whether an open Checkout Session was paid. */
async function checkoutPaid(/** @type {string | undefined} */ checkoutId) {
  if (!checkoutId || !env.stripeSecretKey) return false;
  try {
    return (await stripe.getCheckout(checkoutId)).payment_status === 'paid';
  } catch {
    return false; // Stripe unreachable: the webhook or the next look marks it paid.
  }
}

function markBookingPaid(/** @type {string} */ bookingId) {
  return update((db) => {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (b && b.paymentStatus === 'unpaid') Object.assign(b, { paymentStatus: 'paid', paidAt: iso(now()), updatedAt: iso(now()) });
    return b;
  });
}

function markOrderPaid(/** @type {string} */ orderId) {
  return update((db) => {
    const o = db.orders.find((x) => x.id === orderId);
    if (o && o.status !== 'paid') {
      o.status = 'paid';
      o.paidAt = iso(now());
    }
    return o;
  });
}

/**
 * Pay for a booking: Stripe Checkout (answers checkoutUrl) or a test payment (paid at once). Already paid: no checkout.
 * @param {string} bookingId
 * @param {string | null} token
 * @param {{ returnUrl?: unknown }} input
 * @param {string} origin
 */
async function pay(bookingId, token, input, origin) {
  let b = guestBooking(load(), bookingId, token);
  const p = payments();
  if (p?.mode !== 'booking' || !b.paymentStatus || b.paymentStatus === 'none') throw new KitError('no_payment', 'This booking has nothing to pay.', 409);
  // A checkout paid already (back from Stripe without a webhook) needs no new one.
  if (b.paymentStatus === 'unpaid' && await checkoutPaid(b.checkoutId)) b = markBookingPaid(b.id) ?? b;
  if (b.paymentStatus === 'paid') return { booking: publicBooking(b) };
  if (p.provider === 'test') return { booking: publicBooking(markBookingPaid(b.id) ?? b) };
  const session = load().sessions.find((x) => x.id === b.sessionId);
  const page = `/visit/${b.id}/waiting?t=${encodeURIComponent(token ?? '')}`;
  const checkout = await stripe.createCheckout({
    name: `${p.label ?? useCase().shortName}: ${session?.title ?? ''}`.slice(0, 120), amount: b.amount ?? p.price ?? 0, currency: b.currency ?? p.currency,
    email: b.email || undefined, reference: b.id, metadata: { booking_id: b.id },
    successUrl: backTo(input.returnUrl, origin, `${page}&paid=1`), cancelUrl: backTo(input.returnUrl, origin, page),
  });
  const saved = update((db) => {
    const x = /** @type {Booking} */ (db.bookings.find((y) => y.id === b.id));
    x.checkoutId = checkout.id;
    x.updatedAt = iso(now());
    return x;
  });
  return { booking: publicBooking(saved), checkoutUrl: checkout.url };
}

/**
 * A product order (live shopping, fundraising): Stripe Checkout or a test payment (paid at once). Orders never gate
 * joining.
 * @param {Record<string, any>} input
 * @param {string} origin
 */
async function createOrder(input, origin) {
  const p = payments();
  const product = productList().find((x) => x.id === String(input.productId ?? ''));
  if (p?.mode !== 'products' || !product) throw new KitError('not_found', 'This product is not available.', 404);
  const quantity = Math.max(1, Math.min(10, Math.floor(Number(input.quantity) || 1)));
  const name = cut(input.name, 60);
  const email = String(input.email ?? '').trim().toLowerCase();
  if (!name) throw new KitError('invalid', 'Please enter your name.', 422);
  if (!EMAIL.test(email)) throw new KitError('invalid', 'Please enter a valid e-mail address.', 422);
  const orderToken = randomBytes(32).toString('base64url');
  const test = p.provider === 'test';
  const order = update((db) => {
    /** @type {Order} */
    const o = {
      id: id('o'), productId: product.id, productName: product.name, quantity, amount: product.price * quantity,
      currency: product.currency, buyerName: name, buyerEmail: email, status: test ? 'paid' : 'unpaid',
      createdAt: iso(now()), paidAt: test ? iso(now()) : null, tokenHash: hash(orderToken),
    };
    db.orders.push(o);
    db.orders = db.orders.slice(-500);
    return o;
  });
  if (test) return { order: publicOrder(order), orderToken };
  const checkout = await stripe.createCheckout({
    name: order.productName, amount: order.amount, currency: order.currency, quantity, email, reference: order.id, metadata: { order_id: order.id },
    successUrl: backTo(input.returnUrl, origin, `/?order=${order.id}&paid=1`), cancelUrl: backTo(input.returnUrl, origin, '/'),
  });
  const saved = update((db) => {
    const x = /** @type {Order} */ (db.orders.find((y) => y.id === order.id));
    x.checkoutId = checkout.id;
    return x;
  });
  return { order: publicOrder(saved), orderToken, checkoutUrl: checkout.url };
}

async function getOrder(/** @type {string} */ orderId, /** @type {string | null} */ token) {
  let o = load().orders.find((x) => x.id === orderId);
  if (!o || !token || o.tokenHash !== hash(token)) throw new KitError('not_found', 'This order was not found.', 404);
  if (o.status === 'unpaid' && await checkoutPaid(o.checkoutId)) o = markOrderPaid(o.id) ?? o;
  return { order: publicOrder(o) };
}

/** Stripe webhooks: checkout.session.completed with payment_status paid marks the booking or order paid. */
function receiveStripeWebhook(/** @type {string} */ raw, /** @type {string | null} */ signature) {
  if (!stripe.verifySignature(raw, signature, env.stripeWebhookSecret)) throw new KitError('bad_signature', 'The Stripe signature does not match.', 400);
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    throw new KitError('invalid', 'The webhook body is not JSON.', 400);
  }
  const session = event?.data?.object;
  if (event?.type === 'checkout.session.completed' && session?.payment_status === 'paid') {
    if (session.metadata?.booking_id) markBookingPaid(String(session.metadata.booking_id));
    if (session.metadata?.order_id) markOrderPaid(String(session.metadata.order_id));
  }
  return { received: true };
}

// ---- Sessions and bookings ------------------------------------------------------------------------------------------

/** Sample data for demo mode (and the first run of group / webinar kits), relative to now. */
function ensureSeeded() {
  const db = load();
  if (db.seeded) return;
  update((d) => {
    if (d.seeded) return;
    const u = useCase();
    const t = theme();
    const kind = sessionKind();
    const start = (/** @type {number} */ minutes) => iso(Math.ceil((now() + minutes * 60_000) / 300_000) * 300_000);
    const mk = (/** @type {string} */ title, /** @type {number} */ minutes) => /** @type {Session} */ ({
      id: id('s'), title, kind, startsAt: start(minutes), durationMin: u.session.durationMin, capacity: u.session.capacity,
      status: 'scheduled', createdAt: iso(now()),
    });
    // Sample guests of paid use cases have paid already.
    const pay = bookingPayment();
    const payment = pay.paymentStatus === 'unpaid' ? { ...pay, paymentStatus: /** @type {const} */ ('paid'), paidAt: iso(now()) } : pay;
    const book = (/** @type {Session} */ s, /** @type {string} */ name, /** @type {Booking['status']} */ status) => /** @type {Booking} */ ({
      id: id('b'), sessionId: s.id, name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, notes: '',
      status, ...payment, createdAt: iso(now()), updatedAt: iso(now()), tokenHash: hash(randomBytes(24).toString('base64url')),
    });
    if (mode() === 'demo') {
      if (kind === 'group' || kind === 'webinar') {
        const title = t.texts.title || u.shortName;
        const sessions = [mk(title, 5), mk(title, 24 * 60), mk(title, 3 * 24 * 60)];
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
function zoned(/** @type {string} */ date, /** @type {number} */ hour, /** @type {number} */ minute, /** @type {string} */ timeZone) {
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

/** A real calendar date written as YYYY-MM-DD (2026-02-31 is not one). */
function validDate(/** @type {string} */ date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === date;
}

function slots(/** @type {string} */ date) {
  if (!validDate(date)) throw new KitError('invalid_date', 'Use a date like 2026-12-30.', 422);
  ensureSeeded();
  const db = load();
  const u = useCase();
  const tz = env.timezone;
  const weekday = new Date(zoned(date, 12, 0, tz)).toLocaleDateString('en-US', { timeZone: tz, weekday: 'short' });
  const taken = new Set(db.sessions.filter((s) => s.kind === 'slot' && db.bookings.some((b) => b.sessionId === s.id && active(b))).map((s) => s.startsAt));
  /** @type {{ startsAt: string, available: boolean }[]} */
  const out = [];
  if (!['Sat', 'Sun'].includes(weekday)) {
    for (let minutes = 9 * 60; minutes + u.session.durationMin <= 17 * 60; minutes += u.session.durationMin) {
      const t = zoned(date, Math.floor(minutes / 60), minutes % 60, tz);
      if (t > now()) out.push({ startsAt: iso(t), available: !taken.has(iso(t)) });
    }
  }
  return { date, timezone: tz, slots: out };
}

function sessions() {
  ensureSeeded();
  const db = load();
  return { sessions: db.sessions.filter((s) => (s.kind === 'group' || s.kind === 'webinar') && endOf(s) > now() && s.status !== 'ended')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((s) => publicSession(s, db)) };
}

/** @param {{ name?: unknown, email?: unknown, notes?: unknown, startsAt?: unknown, sessionId?: unknown }} input */
async function createBooking(input) {
  ensureSeeded();
  const u = useCase();
  const kind = sessionKind();
  const name = cut(input.name, 60);
  const email = String(input.email ?? '').trim().toLowerCase();
  if (!name) throw new KitError('invalid', 'Please enter your name.', 422);
  if ((kind !== 'queue' || email) && !EMAIL.test(email)) throw new KitError('invalid', 'Please enter a valid e-mail address.', 422);
  const guestToken = randomBytes(32).toString('base64url');
  const payment = bookingPayment();

  const { booking, session } = update((db) => {
    /** @type {Session | undefined} */
    let session;
    if (kind === 'slot') {
      const at = typeof input.startsAt === 'string' ? Date.parse(input.startsAt) : NaN;
      const startsAt = Number.isNaN(at) ? '' : iso(at);
      if (!startsAt || Date.parse(startsAt) < now() || !slotOffered(startsAt)) throw new KitError('invalid_slot', 'Please pick one of the free times.', 422);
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
      const sid = session.id;
      const taken = db.bookings.filter((b) => b.sessionId === sid && active(b)).length;
      if (taken >= session.capacity) throw new KitError('full', u.copy.book.full ?? 'This session is full.', 409);
    }
    /** @type {Booking} */
    const booking = {
      id: id('b'), sessionId: session.id, name, email, notes: cut(input.notes, 500),
      status: kind === 'queue' ? 'waiting' : 'booked', ...payment, createdAt: iso(now()), updatedAt: iso(now()), tokenHash: hash(guestToken),
    };
    db.bookings.push(booking);
    return { booking, session };
  });

  if (mode() === 'live') {
    if (kind === 'webinar') {
      await ensureMeeting(session.id);
      const s = /** @type {Session} */ (load().sessions.find((x) => x.id === session.id));
      if (s.meetingId && email) await mh.addRegistrant({ meetingId: s.meetingId, name, email }).catch(() => undefined);
    } else if (kind === 'slot' || kind === 'queue') {
      await ensureMeeting(session.id);
    }
  }
  const db = load();
  return { booking: publicBooking(booking), session: publicSession(/** @type {Session} */ (db.sessions.find((s) => s.id === session.id)), db), guestToken };
}

function slotOffered(/** @type {string} */ startsAt) {
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: env.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(startsAt));
  return slots(local).slots.some((s) => s.startsAt === startsAt);
}

/** The guest's booking, only with its private token (only the token's hash is stored). */
function guestBooking(/** @type {Db} */ db, /** @type {string} */ bookingId, /** @type {string | null} */ token) {
  const b = db.bookings.find((x) => x.id === bookingId);
  if (!b || !token || b.tokenHash !== hash(token)) throw new KitError('not_found', 'This booking was not found.', 404);
  return b;
}

async function getBooking(/** @type {string} */ bookingId, /** @type {string | null} */ token) {
  let b = guestBooking(load(), bookingId, token);
  if (b.paymentStatus === 'unpaid' && await checkoutPaid(b.checkoutId)) b = markBookingPaid(b.id) ?? b;
  const db = load();
  return { booking: publicBooking(b), session: publicSession(/** @type {Session} */ (db.sessions.find((s) => s.id === b.sessionId)), db) };
}

function checkin(/** @type {string} */ bookingId, /** @type {string | null} */ token) {
  return update((db) => {
    const b = guestBooking(db, bookingId, token);
    if (b.status === 'booked') {
      b.status = 'waiting';
      b.updatedAt = iso(now());
    }
    return { booking: publicBooking(b) };
  });
}

/** The guest's join: the person and the role come from the booking, never from the request. */
async function join(/** @type {string} */ bookingId, /** @type {string | null} */ token) {
  const db = load();
  const b = guestBooking(db, bookingId, token);
  const s = /** @type {Session} */ (db.sessions.find((x) => x.id === b.sessionId));
  const u = useCase();
  if (b.status === 'cancelled') throw new KitError('cancelled', 'This booking was cancelled.', 409);
  if (b.paymentStatus === 'unpaid') throw new KitError('payment_required', u.copy.pay?.required ?? 'Please pay to join.', 402);
  if (u.admit && !['admitted', 'joined'].includes(b.status)) throw new KitError('not_admitted', 'Please wait to be let in.', 409);
  if (!u.admit && mode() === 'live') {
    if (now() < Date.parse(s.startsAt) - env.joinEarlyMinutes * 60_000) throw new KitError('too_early', 'It is too early to join.', 409, { startsAt: s.startsAt });
    if (now() > endOf(s)) throw new KitError('ended', 'This session has ended.', 409);
  }
  const joinInfo = await meetingJoin(s.id, { role: 'guest', name: b.name, email: b.email, userId: `guest-${b.id}` });
  update((d) => {
    const x = /** @type {Booking} */ (d.bookings.find((y) => y.id === b.id));
    x.status = 'joined';
    x.updatedAt = iso(now());
  });
  return { join: joinInfo };
}

/** Create the Meet Hour meeting for a session when it has none yet (live mode). */
async function ensureMeeting(/** @type {string} */ sessionId) {
  const s = /** @type {Session} */ (load().sessions.find((x) => x.id === sessionId));
  if (s.meetingId) return;
  const passcode = randomBytes(6).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x').slice(0, 8);
  const created = s.kind === 'webinar'
    ? await mh.scheduleWebinar({ title: s.title, startsAt: new Date(s.startsAt), durationMin: s.durationMin })
    : await mh.scheduleMeeting({ title: s.title, startsAt: new Date(s.startsAt), durationMin: s.durationMin, passcode,
      options: look.settings().meetingOptions, ghostOwner: Boolean(useCase().observer) });
  update((db) => {
    const x = /** @type {Session} */ (db.sessions.find((y) => y.id === sessionId));
    x.meetingId = created.meetingId;
    x.passcode = created.passcode || passcode;
  });
}

/** @typedef {{ role: 'host' | 'guest' | 'observer', name: string, email?: string, userId: string }} Who */

/** The SDK join payload for a session: demo token in demo mode, the account's own meeting in live mode. */
async function meetingJoin(/** @type {string} */ sessionId, /** @type {Who} */ who) {
  const conf = look.settings();
  const observer = who.role === 'observer';
  const toolbar = observer ? GHOST_TOOLBAR : conf.toolbar;
  const ui = look.uiConfig({ ...conf, toolbar });
  const config = look.configFor(conf);
  const conference = look.forJoin({ ...conf, toolbar });
  if (observer) Object.assign(conference.featureFlags, { 'invite.enabled': false, 'recording.enabled': false, 'live-streaming.enabled': false });
  const base = { domain: env.domain, displayName: who.name, role: who.role, scriptUrl: `${env.apiBase}/libs/${env.sdkRelease}/external_api.min.js`, apiBase: env.apiBase, conference };
  if (mode() === 'demo') {
    // The demo token has no ghost mode: the observer joins as a guest everyone can see, named "<name> (observer)".
    const name = observer ? `${who.name} (observer)` : who.name;
    const role = who.role === 'host' ? 'host' : 'guest';
    const s = /** @type {Session} */ (load().sessions.find((x) => x.id === sessionId));
    const valid = s.meetingId && s.demoExpiresAt && Date.parse(s.demoExpiresAt) > now() + 30_000;
    const ask = (/** @type {string | undefined} */ meetingId) => mh.demoToken({ role, name, meetingId, lobby: false, options: conf.meetingOptions, ui, config: conf.config });
    /** @type {mh.DemoToken} */
    let t;
    try {
      t = await ask(valid ? s.meetingId : undefined);
    } catch (e) {
      if (e instanceof mh.MeetHourError && e.code === 'unknown_meeting') t = await ask(undefined);
      else throw e;
    }
    update((db) => {
      const x = /** @type {Session} */ (db.sessions.find((y) => y.id === sessionId));
      x.meetingId = t.meeting_id;
      x.passcode = t.passcode;
      x.demoExpiresAt = t.expires_at;
    });
    const domain = t.domain || env.domain;
    return { ...base, domain, displayName: name, meetingId: t.meeting_id, jwt: t.jwt, passcode: t.passcode, apiKey: t.api_key ?? '', demo: true, expiresAt: t.expires_at,
      joinUrl: joinUrl(domain, t.meeting_id, t.passcode, t.jwt), ...(observer ? { observerVisible: true } : {}) };
  }
  await ensureMeeting(sessionId);
  const s = /** @type {Session} */ (load().sessions.find((x) => x.id === sessionId));
  const meetingId = /** @type {string} */ (s.meetingId);
  // The observer: a moderator token for the account's own e-mail, which Meet Hour hides (meeting scheduled with ghost_owner).
  const host = who.role === 'host' || observer;
  const email = observer ? env.username : who.email;
  const jwt = s.kind === 'webinar'
    ? await mh.webinarToken({ meetingId, host, name: who.name, email, userId: who.userId })
    : await mh.joinToken({ meetingId, userId: who.userId, name: who.name, email, host, ui, config });
  return { ...base, meetingId, jwt, passcode: s.passcode ?? '', apiKey: env.apiKey, demo: false, expiresAt: iso(endOf(s)),
    joinUrl: joinUrl(env.domain, meetingId, s.passcode ?? '', jwt), ...(observer ? { observerVisible: false } : {}) };
}

/** This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token. */
function joinUrl(/** @type {string} */ domain, /** @type {string} */ meetingId, /** @type {string} */ passcode, /** @type {string} */ jwt) {
  const q = new URLSearchParams();
  if (passcode) q.set('pcode', passcode);
  q.set('mt', jwt);
  return `https://${domain}/${encodeURIComponent(meetingId)}?${q.toString()}`;
}

// ---- Host -----------------------------------------------------------------------------------------------------------

function hostCookieValue() {
  return hash(`${env.hostCode}:meethour-kit-host`);
}

/** The host code (X-Host-Code, mobile) or the kit_host cookie (web); no host code set never signs anyone in. */
function hostAllowed(/** @type {string | null | undefined} */ code, /** @type {string | null | undefined} */ cookie) {
  if (!env.hostCode) return false;
  return (code != null && code === env.hostCode) || (cookie != null && cookie === hostCookieValue());
}

function overview() {
  ensureSeeded();
  const db = load();
  const pairs = db.bookings.filter(active).map((b) => ({ booking: publicBooking(b), session: db.sessions.find((s) => s.id === b.sessionId) }))
    .filter((p) => p.session);
  const waiting = pairs.filter((p) => p.booking.status === 'waiting' && endOf(/** @type {Session} */ (p.session)) > now() - 60 * 60_000)
    .map((p) => ({ booking: p.booking, session: publicSession(/** @type {Session} */ (p.session), db) }));
  const upcoming = db.sessions.filter((s) => endOf(s) > now() && s.status !== 'ended').sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 20)
    .map((s) => ({ session: publicSession(s, db), bookings: db.bookings.filter((b) => b.sessionId === s.id && active(b)).map(publicBooking) }));
  return { waiting, upcoming, events: db.events.slice(-20).reverse(), orders: db.orders.slice(-20).reverse().map(publicOrder), mode: mode() };
}

/** @param {{ title?: unknown, startsAt?: unknown, durationMin?: unknown, capacity?: unknown }} input */
async function createSession(input) {
  const kind = sessionKind();
  if (kind !== 'group' && kind !== 'webinar') throw new KitError('invalid', 'This kit books sessions from free times instead.', 422);
  const title = cut(input.title, 120);
  const at = typeof input.startsAt === 'string' ? Date.parse(input.startsAt) : NaN;
  const startsAt = Number.isNaN(at) ? '' : iso(at);
  const durationMin = Math.max(5, Math.min(480, Number(input.durationMin) || useCase().session.durationMin));
  const capacity = Math.max(1, Math.min(10000, Number(input.capacity) || useCase().session.capacity));
  if (!title || !startsAt || Date.parse(startsAt) < now() - 60_000) throw new KitError('invalid', 'Enter a title and a start time in the future.', 422);
  const session = update((db) => {
    /** @type {Session} */
    const s = { id: id('s'), title, kind, startsAt, durationMin, capacity, status: 'scheduled', createdAt: iso(now()) };
    db.sessions.push(s);
    return s;
  });
  if (mode() === 'live') await ensureMeeting(session.id);
  const db = load();
  return { session: publicSession(/** @type {Session} */ (db.sessions.find((s) => s.id === session.id)), db) };
}

function admit(/** @type {string} */ bookingId) {
  return update((db) => {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b) throw new KitError('not_found', 'This booking was not found.', 404);
    b.status = 'admitted';
    b.updatedAt = iso(now());
    return { booking: publicBooking(b) };
  });
}

async function hostJoin(/** @type {string} */ sessionId, /** @type {unknown} */ name) {
  const s = load().sessions.find((x) => x.id === sessionId);
  if (!s) throw new KitError('not_found', 'This session was not found.', 404);
  const join = await meetingJoin(s.id, { role: 'host', name: cut(name || useCase().hostLabel, 60), userId: 'host' });
  update((db) => {
    const x = /** @type {Session} */ (db.sessions.find((y) => y.id === s.id));
    x.status = 'live';
  });
  return { join };
}

/** Silent observer (use cases with observer: true): watch a session without being shown, with the ghost toolbar. */
async function hostObserve(/** @type {string} */ sessionId, /** @type {unknown} */ name) {
  if (!useCase().observer) throw new KitError('not_found', 'This kit has no silent observer.', 404);
  const s = load().sessions.find((x) => x.id === sessionId);
  if (!s) throw new KitError('not_found', 'This session was not found.', 404);
  return { join: await meetingJoin(s.id, { role: 'observer', name: cut(name || 'Quality reviewer', 60), userId: 'observer' }) };
}

async function hostContacts() {
  if (mode() === 'demo') return { contacts: SAMPLE_NAMES.map((n, i) => ({ id: `demo-${i + 1}`, name: n, email: `${n.split(' ')[0].toLowerCase()}@example.com` })) };
  return { contacts: await mh.contacts() };
}

async function hostRecordings() {
  if (mode() === 'demo') return { recordings: [] };
  return { recordings: await mh.recordings() };
}

// ---- Meet Hour webhooks ---------------------------------------------------------------------------------------------

/** Record a webhook from Meet Hour after checking its signature. */
function receiveWebhook(/** @type {string} */ raw, /** @type {string | null} */ signature) {
  if (!mh.verifySignature(raw, signature, env.webhookSecret)) throw new KitError('bad_signature', 'The webhook signature does not match.', 401);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new KitError('invalid', 'The webhook body is not JSON.', 422);
  }
  const meetingId = String(body?.data?.meeting_id ?? body?.data?.room ?? '');
  /** @type {import('./store').WebhookEvent} */
  const event = { id: String(body?.event_id ?? id('e')), type: String(body?.event_type ?? 'unknown'), meetingId, receivedAt: iso(now()), verified: true, data: body?.data ?? null };
  update((db) => {
    db.events.push(event);
    db.events = db.events.slice(-200);
    if (event.type === 'join_meeting' && meetingId) db.sessions.filter((s) => s.meetingId === meetingId).forEach((s) => (s.status = 'live'));
  });
  return { ok: true };
}

/**
 * A signed sample event, sent to this server's own receiver at its own listening port (not the request's Host: a
 * Docker port mapping would break that, and it is user input), so the host sees the webhook path work.
 */
async function webhookTest(/** @type {number} */ port) {
  const body = JSON.stringify({ event_type: 'test', event_id: id('e'), timestamp: Math.floor(now() / 1000), data: { meeting_id: 'TEST', message: 'Webhook test from the kit' } });
  const signature = mh.sign(body, env.webhookSecret);
  const refused = () => new KitError('webhook_failed', 'The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.', 502);
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${port}/api/webhooks/meethour`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': signature }, body, signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // The server cannot reach itself (it listens on another address): check the same signed body here.
    try {
      receiveWebhook(body, signature);
    } catch {
      throw refused();
    }
  }
  if (res && !res.ok) throw refused();
  return { event: load().events.at(-1) };
}

export {
  KitError, GHOST_TOOLBAR, sessionKind, publicSession, publicBooking, publicOrder, payments, paidBookings, products, pay, createOrder, getOrder,
  receiveStripeWebhook, ensureSeeded, zoned, slots, sessions, createBooking, getBooking, checkin, join, joinUrl, hostCookieValue, hostAllowed,
  overview, createSession, admit, hostJoin, hostObserve, hostContacts, hostRecordings, receiveWebhook, webhookTest,
};
