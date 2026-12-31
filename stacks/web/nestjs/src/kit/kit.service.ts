// The kit API's logic (contract/kit-api.md 1.1): slots, sessions, bookings, waiting room, joining (tokens by role),
// payments and orders, the silent observer, the host dashboard and the webhook receivers. The controllers in src/api
// call these methods; nothing here knows about HTTP.
import { Injectable } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ConferenceService } from './conference.service';
import { KitError } from './errors';
import { KitConfigService } from './kit-config.service';
import { type DemoToken, MeetHourError, MeetHourService, sign, verifySignature } from './meethour.service';
import { newId, StoreService } from './store.service';
import { StripeService, verifyStripeSignature } from './stripe.service';
import type { Booking, Db, Order, Session, WebhookEvent } from './types';

const now = () => Date.now();
const iso = (t: number) => new Date(t).toISOString();
export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const endOf = (s: Session) => Date.parse(s.startsAt) + s.durationMin * 60_000;
const active = (b: Booking) => b.status !== 'cancelled';
const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAMPLE_NAMES = ['Jordan Reyes', 'Priya Nair', 'Sam Okafor', 'Lena Fischer', 'Mateo García', 'Aiko Tanaka'];

type Body = Record<string, unknown>;
interface Who { role: 'host' | 'guest' | 'observer'; name: string; email?: string; userId: string }

@Injectable()
export class KitService {
  constructor(
    private readonly kit: KitConfigService,
    private readonly store: StoreService,
    private readonly look: ConferenceService,
    private readonly meethour: MeetHourService,
    private readonly stripe: StripeService,
  ) {}

  // ---- What clients see -------------------------------------------------------------------------------------------

  publicSession(s: Session, db: Db) {
    const taken = db.bookings.filter((b) => b.sessionId === s.id && active(b)).length;
    const status = s.status === 'scheduled' && endOf(s) < now() ? 'ended' : s.status;
    return { id: s.id, title: s.title, kind: s.kind, startsAt: s.startsAt, durationMin: s.durationMin, capacity: s.capacity,
      seatsLeft: Math.max(0, s.capacity - taken), status, hasMeeting: Boolean(s.meetingId) };
  }

  publicBooking(b: Booking) {
    const { tokenHash: _token, checkoutId: _checkout, ...rest } = b;
    return { ...rest, paymentStatus: b.paymentStatus ?? 'none' };
  }

  publicOrder(o: Order) {
    const { tokenHash: _token, checkoutId: _checkout, ...rest } = o;
    return rest;
  }

  /** Payment fields of a new booking: unpaid with the price when the use case sells bookings. */
  private bookingPayment(): Pick<Booking, 'paymentStatus' | 'amount' | 'currency'> {
    const p = this.kit.payments();
    return this.kit.paidBookings() && p ? { paymentStatus: 'unpaid', amount: p.price ?? 0, currency: p.currency ?? 'USD' } : { paymentStatus: 'none' };
  }

  /** Sample data for demo mode, relative to now (once per store). */
  ensureSeeded(): void {
    if (this.store.load().seeded) return;
    this.store.update((d) => {
      if (d.seeded) return;
      const u = this.kit.useCase();
      const t = this.kit.theme();
      const kind = this.kit.sessionKind();
      const start = (minutes: number) => iso(Math.ceil((now() + minutes * 60_000) / 300_000) * 300_000);
      const mk = (title: string, minutes: number): Session => ({
        id: newId('s'), title, kind, startsAt: start(minutes), durationMin: u.session.durationMin, capacity: u.session.capacity, status: 'scheduled', createdAt: iso(now()),
      });
      const pay = this.bookingPayment();
      const book = (s: Session, name: string, status: Booking['status']): Booking => ({
        id: newId('b'), sessionId: s.id, name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, notes: '', status,
        ...pay, ...(pay.paymentStatus === 'unpaid' ? { paymentStatus: 'paid' as const, paidAt: iso(now()) } : {}),
        createdAt: iso(now()), updatedAt: iso(now()), tokenHash: hash(randomBytes(24).toString('base64url')),
      });
      if (this.kit.mode() === 'demo') {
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

  // ---- Booking -------------------------------------------------------------------------------------------------------

  /** Every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays, future only; taken slots available:false. */
  slots(date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new KitError('invalid_date', 'Use a date like 2026-12-30.', 422);
    this.ensureSeeded();
    const db = this.store.load();
    const u = this.kit.useCase();
    const tz = this.kit.env.timezone;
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

  /** Upcoming and live classes / webinars, soonest first. */
  sessions() {
    this.ensureSeeded();
    const db = this.store.load();
    return { sessions: db.sessions.filter((s) => (s.kind === 'group' || s.kind === 'webinar') && endOf(s) > now() && s.status !== 'ended')
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((s) => this.publicSession(s, db)) };
  }

  async createBooking(input: Body) {
    this.ensureSeeded();
    const u = this.kit.useCase();
    const kind = this.kit.sessionKind();
    const name = str(input.name).trim().slice(0, 60);
    const email = str(input.email).trim().toLowerCase();
    if (!name) throw new KitError('invalid', 'Please enter your name.', 422);
    if ((kind !== 'queue' || email) && !EMAIL.test(email)) throw new KitError('invalid', 'Please enter a valid e-mail address.', 422);
    const guestToken = randomBytes(32).toString('base64url');
    const startsAtInput = str(input.startsAt);
    const offered = kind === 'slot' && startsAtInput && !Number.isNaN(Date.parse(startsAtInput)) ? this.slotOffered(iso(Date.parse(startsAtInput))) : false;

    const { booking, session } = this.store.update((db) => {
      let session: Session | undefined;
      if (kind === 'slot') {
        const startsAt = offered ? iso(Date.parse(startsAtInput)) : '';
        if (!startsAt || Date.parse(startsAt) < now()) throw new KitError('invalid_slot', 'Please pick one of the free times.', 422);
        const clash = db.sessions.find((s) => s.kind === 'slot' && s.startsAt === startsAt && db.bookings.some((b) => b.sessionId === s.id && active(b)));
        if (clash) throw new KitError('taken', 'Someone just booked this time. Please pick another.', 409);
        session = { id: newId('s'), title: u.shortName, kind, startsAt, durationMin: u.session.durationMin, capacity: 1, status: 'scheduled', createdAt: iso(now()) };
        db.sessions.push(session);
      } else if (kind === 'queue') {
        session = { id: newId('s'), title: u.shortName, kind, startsAt: iso(now()), durationMin: u.session.durationMin, capacity: 1, status: 'scheduled', createdAt: iso(now()) };
        db.sessions.push(session);
      } else {
        session = db.sessions.find((s) => s.id === str(input.sessionId) && s.kind === kind);
        if (!session || endOf(session) < now()) throw new KitError('not_found', 'This session is not available any more.', 404);
        const taken = db.bookings.filter((b) => b.sessionId === session!.id && active(b)).length;
        if (taken >= session.capacity) throw new KitError('full', u.copy.book.full ?? 'This session is full.', 409);
      }
      const booking: Booking = {
        id: newId('b'), sessionId: session.id, name, email, notes: str(input.notes).trim().slice(0, 500),
        status: kind === 'queue' ? 'waiting' : 'booked', ...this.bookingPayment(), createdAt: iso(now()), updatedAt: iso(now()), tokenHash: hash(guestToken),
      };
      db.bookings.push(booking);
      return { booking, session };
    });

    // Live mode: booking a slot, joining the queue and registering for a webinar schedule the Meet Hour meeting at once.
    if (this.kit.mode() === 'live') {
      await this.ensureMeeting(session.id);
      const s = this.findSession(session.id);
      if (kind === 'webinar' && s?.meetingId && email) await this.meethour.addRegistrant({ meetingId: s.meetingId, name, email }).catch(() => undefined);
    }
    const db = this.store.load();
    return { booking: this.publicBooking(booking), session: this.publicSession(db.sessions.find((s) => s.id === session.id)!, db), guestToken };
  }

  private slotOffered(startsAt: string): boolean {
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: this.kit.env.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(startsAt));
    return this.slots(local).slots.some((s) => s.startsAt === startsAt);
  }

  private findSession(id: string): Session | undefined {
    return this.store.load().sessions.find((s) => s.id === id);
  }

  private guestBooking(db: Db, bookingId: string, token: string | null): Booking {
    const b = db.bookings.find((x) => x.id === bookingId);
    if (!b || !token || b.tokenHash !== hash(token)) throw new KitError('not_found', 'This booking was not found.', 404);
    return b;
  }

  async getBooking(bookingId: string, token: string | null) {
    let db = this.store.load();
    let b = this.guestBooking(db, bookingId, token);
    // Back from Stripe without a webhook (local development): ask Stripe whether the checkout was paid.
    if (b.paymentStatus === 'unpaid' && b.checkoutId && this.kit.env.stripeSecretKey && await this.stripe.checkoutPaid(b.checkoutId).catch(() => false)) {
      this.markPaid({ bookingId: b.id });
      db = this.store.load();
      b = this.guestBooking(db, bookingId, token);
    }
    return { booking: this.publicBooking(b), session: this.publicSession(db.sessions.find((s) => s.id === b.sessionId)!, db) };
  }

  checkin(bookingId: string, token: string | null) {
    return this.store.update((db) => {
      const b = this.guestBooking(db, bookingId, token);
      if (b.status === 'booked') {
        b.status = 'waiting';
        b.updatedAt = iso(now());
      }
      return { booking: this.publicBooking(b) };
    });
  }

  async join(bookingId: string, token: string | null) {
    const db = this.store.load();
    const b = this.guestBooking(db, bookingId, token);
    const s = db.sessions.find((x) => x.id === b.sessionId)!;
    const u = this.kit.useCase();
    if (b.status === 'cancelled') throw new KitError('cancelled', 'This booking was cancelled.', 409);
    if (b.paymentStatus === 'unpaid') throw new KitError('payment_required', u.copy.pay?.required ?? 'Please pay to join.', 402);
    if (u.admit && !['admitted', 'joined'].includes(b.status)) throw new KitError('not_admitted', 'Please wait to be let in.', 409);
    // Demo mode skips the time check, so the whole flow can be tried in a minute.
    if (!u.admit && this.kit.mode() === 'live') {
      if (now() < Date.parse(s.startsAt) - this.kit.env.joinEarlyMinutes * 60_000) throw new KitError('too_early', 'It is too early to join.', 409, { startsAt: s.startsAt });
      if (now() > endOf(s)) throw new KitError('ended', 'This session has ended.', 409);
    }
    const join = await this.meetingJoin(s.id, { role: 'guest', name: b.name, email: b.email, userId: `guest-${b.id}` });
    this.store.update((d) => {
      const x = d.bookings.find((y) => y.id === b.id)!;
      x.status = 'joined';
      x.updatedAt = iso(now());
    });
    return { join };
  }

  // ---- Payments (contract "Payments") ---------------------------------------------------------------------------------

  /** returnUrl when it points back at this kit (KIT_PUBLIC_URL, else the request's address), else the kit's own page. */
  private backTo(returnUrl: unknown, origin: string, fallback: string): string {
    const base = this.kit.env.publicUrl || origin;
    return typeof returnUrl === 'string' && returnUrl.startsWith(base) ? returnUrl : `${base}${fallback}`;
  }

  private markPaid(ref: { bookingId?: string; orderId?: string }): void {
    this.store.update((db) => {
      const b = ref.bookingId ? db.bookings.find((x) => x.id === ref.bookingId) : undefined;
      if (b && b.paymentStatus !== 'paid') Object.assign(b, { paymentStatus: 'paid', paidAt: iso(now()), updatedAt: iso(now()) });
      const o = ref.orderId ? db.orders.find((x) => x.id === ref.orderId) : undefined;
      if (o && o.status !== 'paid') Object.assign(o, { status: 'paid', paidAt: iso(now()) });
    });
  }

  /** Pay a booking: test payments mark it paid at once; with Stripe, a Checkout Session the guest is sent to. */
  async pay(bookingId: string, token: string | null, input: Body, origin: string) {
    const db = this.store.load();
    const b = this.guestBooking(db, bookingId, token);
    const p = this.kit.payments();
    if (p?.mode !== 'booking' || b.paymentStatus === 'none' || !b.paymentStatus) throw new KitError('no_payment', 'This booking has nothing to pay.', 409);
    if (b.paymentStatus === 'paid') return { booking: this.publicBooking(b) };
    if (p.provider === 'test') {
      this.markPaid({ bookingId: b.id });
      return { booking: this.publicBooking(this.store.load().bookings.find((x) => x.id === b.id)!) };
    }
    const session = db.sessions.find((s) => s.id === b.sessionId)!;
    const page = `/visit/${b.id}/waiting?t=${encodeURIComponent(token ?? '')}`;
    const checkout = await this.stripe.createCheckout({
      name: `${p.label ?? this.kit.useCase().shortName}: ${session.title}`.slice(0, 120),
      amount: b.amount ?? p.price ?? 0, currency: b.currency ?? p.currency ?? 'USD', email: b.email || undefined,
      reference: b.id, metadata: { booking_id: b.id },
      successUrl: this.backTo(input.returnUrl, origin, `${page}&paid=1`), cancelUrl: this.backTo(input.returnUrl, origin, page),
    });
    const booking = this.store.update((d) => {
      const x = d.bookings.find((y) => y.id === b.id)!;
      x.checkoutId = checkout.id;
      return x;
    });
    return { booking: this.publicBooking(booking), checkoutUrl: checkout.url };
  }

  products() {
    return { products: this.kit.products() };
  }

  async createOrder(input: Body, origin: string) {
    const p = this.kit.payments();
    const product = this.kit.products().find((x) => x.id === str(input.productId));
    if (p?.mode !== 'products' || !product) throw new KitError('not_found', 'This product is not available.', 404);
    const quantity = Math.max(1, Math.min(10, Math.floor(Number(input.quantity) || 1)));
    const name = str(input.name).trim().slice(0, 60);
    const email = str(input.email).trim().toLowerCase();
    if (!name) throw new KitError('invalid', 'Please enter your name.', 422);
    if (!EMAIL.test(email)) throw new KitError('invalid', 'Please enter a valid e-mail address.', 422);
    const orderToken = randomBytes(32).toString('base64url');
    const order: Order = {
      id: newId('o'), productId: product.id, productName: product.name, quantity, amount: product.price * quantity, currency: product.currency,
      buyerName: name, buyerEmail: email, status: 'unpaid', createdAt: iso(now()), paidAt: null, tokenHash: hash(orderToken),
    };
    this.store.update((db) => { db.orders = [...db.orders, order].slice(-500); });
    if (p.provider === 'test') {
      this.markPaid({ orderId: order.id });
      return { order: this.publicOrder(this.findOrder(order.id)!), orderToken };
    }
    const checkout = await this.stripe.createCheckout({
      name: product.name, amount: order.amount, currency: order.currency, quantity, email, reference: order.id, metadata: { order_id: order.id },
      successUrl: this.backTo(input.returnUrl, origin, `/?order=${order.id}&paid=1`), cancelUrl: this.backTo(input.returnUrl, origin, '/'),
    });
    this.store.update((db) => { db.orders.find((x) => x.id === order.id)!.checkoutId = checkout.id; });
    return { order: this.publicOrder(this.findOrder(order.id)!), orderToken, checkoutUrl: checkout.url };
  }

  private findOrder(orderId: string): Order | undefined {
    return this.store.load().orders.find((o) => o.id === orderId);
  }

  async getOrder(orderId: string, token: string | null) {
    let o = this.findOrder(orderId);
    if (!o || !token || o.tokenHash !== hash(token)) throw new KitError('not_found', 'This order was not found.', 404);
    if (o.status === 'unpaid' && o.checkoutId && this.kit.env.stripeSecretKey && await this.stripe.checkoutPaid(o.checkoutId).catch(() => false)) {
      this.markPaid({ orderId: o.id });
      o = this.findOrder(orderId)!;
    }
    return { order: this.publicOrder(o) };
  }

  /** Stripe webhook: checkout.session.completed and paid marks the booking or order paid. */
  receiveStripeWebhook(raw: string, signature: string | null) {
    if (!verifyStripeSignature(raw, signature, this.kit.env.stripeWebhookSecret)) throw new KitError('bad_signature', 'The Stripe signature does not match.', 400);
    let event: any;
    try {
      event = JSON.parse(raw);
    } catch {
      throw new KitError('invalid', 'The webhook body is not JSON.', 400);
    }
    const s = event?.data?.object ?? {};
    if (event?.type === 'checkout.session.completed' && s.payment_status === 'paid') {
      this.markPaid({ bookingId: str(s.metadata?.booking_id) || undefined, orderId: str(s.metadata?.order_id) || undefined });
    }
    return { received: true };
  }

  // ---- Joining: tokens by role ----------------------------------------------------------------------------------------

  /** Create the Meet Hour meeting for a session when it has none yet (live mode). */
  private async ensureMeeting(sessionId: string): Promise<void> {
    const s = this.findSession(sessionId);
    if (!s || s.meetingId) return;
    const passcode = randomBytes(6).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x').slice(0, 8);
    const created = s.kind === 'webinar'
      ? await this.meethour.scheduleWebinar({ title: s.title, startsAt: new Date(s.startsAt), durationMin: s.durationMin })
      : await this.meethour.scheduleMeeting({ title: s.title, startsAt: new Date(s.startsAt), durationMin: s.durationMin, passcode,
        options: this.look.settings().meetingOptions, ghostOwner: Boolean(this.kit.useCase().observer) });
    this.store.update((db) => {
      const x = db.sessions.find((y) => y.id === sessionId)!;
      x.meetingId = created.meetingId;
      x.passcode = created.passcode || passcode;
    });
  }

  /**
   * The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. Roles:
   * host (moderator), guest (participant) and observer (the ghost toolbar; live: the owner's own e-mail on a ghost_owner
   * meeting, so Meet Hour hides them; demo: a visible guest named "<name> (observer)").
   */
  private async meetingJoin(sessionId: string, who: Who) {
    const observer = who.role === 'observer';
    const demo = this.kit.mode() === 'demo';
    const conf = observer ? this.look.forObserver() : this.look.settings();
    const ui = this.look.uiConfig(conf);
    const config = this.look.configFor(conf);
    const conference = this.look.forJoin(conf);
    const name = observer && demo ? `${who.name} (observer)` : who.name;
    if (observer) {
      // Microphone and camera off from the start (the ghost toolbar has no buttons for them), and in the mobile apps no
      // invite, recording or live streaming.
      conference.config = { ...conf.config, startWithAudioMuted: true, startWithVideoMuted: true };
      Object.assign(conference.featureFlags, { 'invite.enabled': false, 'recording.enabled': false, 'live-streaming.enabled': false });
    }
    const e = this.kit.env;
    const base = { domain: e.domain, displayName: name, role: who.role, scriptUrl: `${e.apiBase}/libs/${e.sdkRelease}/external_api.min.js`, apiBase: e.apiBase, conference };

    if (demo) {
      // The demo token knows host and guest only (no ghost mode): the observer joins as a guest and is visible.
      const demoRole = who.role === 'host' ? 'host' : 'guest';
      const s = this.findSession(sessionId)!;
      const valid = s.meetingId && s.demoExpiresAt && Date.parse(s.demoExpiresAt) > now() + 30_000;
      const ask = (meetingId?: string) => this.meethour.demoToken({ role: demoRole, name, meetingId, lobby: false, options: conf.meetingOptions, ui, config: conf.config });
      let t: DemoToken;
      try {
        t = await ask(valid ? s.meetingId : undefined);
      } catch (err) {
        if (err instanceof MeetHourError && err.code === 'unknown_meeting') t = await ask();
        else throw err;
      }
      this.store.update((db) => {
        const x = db.sessions.find((y) => y.id === sessionId)!;
        x.meetingId = t.meeting_id;
        x.passcode = t.passcode;
        x.demoExpiresAt = t.expires_at;
      });
      // The demo meeting runs on the conference the service issues tokens for.
      const domain = t.domain || e.domain;
      return { ...base, domain, meetingId: t.meeting_id, jwt: t.jwt, passcode: t.passcode ?? '', apiKey: t.api_key ?? '', demo: true, expiresAt: t.expires_at,
        joinUrl: joinUrl(domain, t.meeting_id, t.passcode ?? '', t.jwt), ...(observer ? { observerVisible: true } : {}) };
    }

    await this.ensureMeeting(sessionId);
    const s = this.findSession(sessionId)!;
    const meetingId = s.meetingId!;
    const jwt = observer
      ? await this.meethour.observerToken({ meetingId, name, ui, config })
      : s.kind === 'webinar'
        ? await this.meethour.webinarToken({ meetingId, host: who.role === 'host', name, email: who.email, userId: who.userId })
        : await this.meethour.joinToken({ meetingId, userId: who.userId, name, email: who.email, host: who.role === 'host', ui, config });
    return { ...base, meetingId, jwt, passcode: s.passcode ?? '', apiKey: e.apiKey, demo: false, expiresAt: iso(endOf(s)),
      joinUrl: joinUrl(e.domain, meetingId, s.passcode ?? '', jwt), ...(observer ? { observerVisible: false } : {}) };
  }

  // ---- Host -------------------------------------------------------------------------------------------------------------

  /** The host cookie's value: a hash of the host code, never the code itself. */
  hostCookieValue(): string {
    return hash(`${this.kit.hostCode()}:meethour-kit-host`);
  }

  hostAllowed(code: string | null | undefined, cookie: string | null | undefined): boolean {
    const hostCode = this.kit.hostCode();
    if (!hostCode) return false;
    return (code != null && code !== '' && safeEqual(code, hostCode)) || (cookie != null && cookie !== '' && safeEqual(cookie, this.hostCookieValue()));
  }

  overview() {
    this.ensureSeeded();
    const db = this.store.load();
    const pairs = db.bookings.filter(active).map((b) => ({ booking: this.publicBooking(b), session: db.sessions.find((s) => s.id === b.sessionId) }))
      .filter((p): p is { booking: ReturnType<KitService['publicBooking']>; session: Session } => Boolean(p.session));
    const waiting = pairs.filter((p) => p.booking.status === 'waiting' && endOf(p.session) > now() - 60 * 60_000)
      .map((p) => ({ booking: p.booking, session: this.publicSession(p.session, db) }));
    const upcoming = db.sessions.filter((s) => endOf(s) > now() && s.status !== 'ended').sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 20)
      .map((s) => ({ session: this.publicSession(s, db), bookings: db.bookings.filter((b) => b.sessionId === s.id && active(b)).map((b) => this.publicBooking(b)) }));
    const orders = db.orders.slice(-20).reverse().map((o) => this.publicOrder(o));
    return { waiting, upcoming, events: db.events.slice(-20).reverse(), orders, mode: this.kit.mode() };
  }

  async createSession(input: Body) {
    const kind = this.kit.sessionKind();
    const u = this.kit.useCase();
    if (kind !== 'group' && kind !== 'webinar') throw new KitError('invalid', 'This kit books sessions from free times instead.', 422);
    const title = str(input.title).trim().slice(0, 120);
    const startsAt = str(input.startsAt) && !Number.isNaN(Date.parse(str(input.startsAt))) ? iso(Date.parse(str(input.startsAt))) : '';
    const durationMin = Math.max(5, Math.min(480, Math.round(Number(input.durationMin)) || u.session.durationMin));
    const capacity = Math.max(1, Math.min(10000, Math.round(Number(input.capacity)) || u.session.capacity));
    if (!title || !startsAt || Date.parse(startsAt) < now() - 60_000) throw new KitError('invalid', 'Enter a title and a start time in the future.', 422);
    const session = this.store.update((db) => {
      const s: Session = { id: newId('s'), title, kind, startsAt, durationMin, capacity, status: 'scheduled', createdAt: iso(now()) };
      db.sessions.push(s);
      return s;
    });
    // Live mode: creating a class or webinar schedules the Meet Hour meeting at once.
    if (this.kit.mode() === 'live') await this.ensureMeeting(session.id);
    const db = this.store.load();
    return { session: this.publicSession(db.sessions.find((s) => s.id === session.id)!, db) };
  }

  admit(bookingId: string) {
    return this.store.update((db) => {
      const b = db.bookings.find((x) => x.id === bookingId);
      if (!b) throw new KitError('not_found', 'This booking was not found.', 404);
      b.status = 'admitted';
      b.updatedAt = iso(now());
      return { booking: this.publicBooking(b) };
    });
  }

  /** The host joins as moderator (app user "host"). */
  async hostJoin(sessionId: string, name?: unknown) {
    if (!this.findSession(sessionId)) throw new KitError('not_found', 'This session was not found.', 404);
    const join = await this.meetingJoin(sessionId, { role: 'host', name: (str(name).trim() || this.kit.useCase().hostLabel).slice(0, 60), userId: 'host' });
    this.store.update((db) => { db.sessions.find((y) => y.id === sessionId)!.status = 'live'; });
    return { join };
  }

  /** Silent observer (quality review): watches the session without being shown (contract "Silent observer"). */
  async observe(sessionId: string, name?: unknown) {
    if (!this.kit.useCase().observer) throw new KitError('not_found', 'This kit has no silent observer.', 404);
    if (!this.findSession(sessionId)) throw new KitError('not_found', 'This session was not found.', 404);
    return { join: await this.meetingJoin(sessionId, { role: 'observer', name: (str(name).trim() || 'Quality reviewer').slice(0, 60), userId: 'observer' }) };
  }

  async hostContacts() {
    if (this.kit.mode() === 'demo') return { contacts: SAMPLE_NAMES.map((n, i) => ({ id: `demo-${i + 1}`, name: n, email: `${n.split(' ')[0].toLowerCase()}@example.com` })) };
    return { contacts: await this.meethour.contacts() };
  }

  async hostRecordings() {
    if (this.kit.mode() === 'demo') return { recordings: [] };
    return { recordings: await this.meethour.recordings() };
  }

  // ---- Meet Hour webhooks -----------------------------------------------------------------------------------------------

  /** Record a webhook from Meet Hour after checking its signature; join_meeting marks the session live. */
  receiveWebhook(raw: string, signature: string | null) {
    if (!verifySignature(raw, signature, this.kit.webhookSecret())) throw new KitError('bad_signature', 'The webhook signature does not match.', 401);
    let body: any;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new KitError('invalid', 'The webhook body is not JSON.', 422);
    }
    const meetingId = str(body?.data?.meeting_id ?? body?.data?.room);
    const event: WebhookEvent = { id: str(body?.event_id) || newId('e'), type: str(body?.event_type) || 'unknown', meetingId, receivedAt: iso(now()), verified: true, data: body?.data ?? null };
    this.store.update((db) => {
      db.events = [...db.events, event].slice(-200);
      if (event.type === 'join_meeting' && meetingId) db.sessions.filter((s) => s.meetingId === meetingId).forEach((s) => (s.status = 'live'));
    });
    return { ok: true };
  }

  /**
   * A signed sample "test" event posted to this kit's own receiver (receiverUrl: the address the server listens on), so
   * the host sees the webhook path work. When that address cannot be reached the same signed body is checked in-process.
   */
  async webhookTest(receiverUrl: string) {
    const body = JSON.stringify({ event_type: 'test', event_id: newId('e'), timestamp: Math.floor(now() / 1000), data: { meeting_id: 'TEST', message: 'Webhook test from the kit' } });
    const signature = sign(body, this.kit.webhookSecret());
    let res: Response | null = null;
    try {
      res = await fetch(receiverUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Signature': signature }, body });
    } catch {
      this.receiveWebhook(body, signature);
    }
    if (res && !res.ok) throw new KitError('webhook_failed', 'The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.', 502);
    return { event: this.store.load().events.at(-1) };
  }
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

/** This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token. */
export function joinUrl(domain: string, meetingId: string, passcode: string, jwt: string): string {
  const q = new URLSearchParams();
  if (passcode) q.set('pcode', passcode);
  q.set('mt', jwt);
  return `https://${domain}/${encodeURIComponent(meetingId)}?${q.toString()}`;
}

/** Compare secrets in constant time (their hashes have the same length). */
function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
}
