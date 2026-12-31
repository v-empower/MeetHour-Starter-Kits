// Use case features of kit API 1.1 (contract/kit-api.md "Use case features"): paid bookings, the shop (products and
// orders), the silent observer, white-label and plans. Pure functions, so the screens' decisions are unit-tested.
// Texts come from the catalog (copy.pay, copy.shop, copy.observer, copy.plan); the defaults below only fill gaps when
// the kit server or the bundled catalog is older than 1.1.
import type { Booking, Order, Payments } from './api';
import type { UseCase } from './kit';

export const DEFAULT_COPY = {
  pay: {
    title: 'Payment',
    button: 'Pay {amount}',
    test: 'Test payment: no money is taken.',
    paid: 'Paid',
    unpaid: 'Not paid yet',
    required: 'Please pay to join.',
    redirect: 'Opening the secure payment page…',
    back: 'Back from payment? Refresh to see it.',
  },
  shop: {
    title: 'Shop',
    buy: 'Buy',
    quantity: 'Quantity',
    ordered: 'Thank you! Your order is paid.',
    orders: 'Orders',
    empty: 'No orders yet.',
  },
  observer: {
    button: 'Observe silently',
    title: 'Observing',
    hint: 'You watch without being shown.',
    visible: 'Demo: the observer is visible to others.',
  },
  plan: {
    webinar: 'Needs the Meet Hour Webinar plan in live mode',
    developer: 'Needs the Meet Hour Developer plan in live mode',
  },
  demo: {
    booked: 'Demo mode: no Meet Hour account is connected, so nothing is scheduled ahead. The video room is created when the first person joins, and lasts 10 minutes. With your Meet Hour account, booking schedules the meeting on Meet Hour right away.',
    scheduled: 'Scheduled on Meet Hour',
  },
};

export type PayCopy = typeof DEFAULT_COPY.pay;
export type ShopCopy = typeof DEFAULT_COPY.shop;
export type ObserverCopy = typeof DEFAULT_COPY.observer;
export type PlanCopy = typeof DEFAULT_COPY.plan & Record<string, string>;
export type DemoCopy = typeof DEFAULT_COPY.demo;

/** The defaults with every non-empty text of the use case's own copy on top. */
function withDefaults<T extends Record<string, string>>(defaults: T, own: unknown): T {
  const out: Record<string, string> = { ...defaults };
  if (own && typeof own === 'object') {
    for (const [k, v] of Object.entries(own as Record<string, unknown>)) if (typeof v === 'string' && v.trim()) out[k] = v;
  }
  return out as T;
}

export const payCopy = (u: Pick<UseCase, 'copy'>): PayCopy => withDefaults(DEFAULT_COPY.pay, u.copy?.pay);
export const shopCopy = (u: Pick<UseCase, 'copy'>): ShopCopy => withDefaults(DEFAULT_COPY.shop, u.copy?.shop);
export const observerCopy = (u: Pick<UseCase, 'copy'>): ObserverCopy => withDefaults(DEFAULT_COPY.observer, u.copy?.observer);
export const planCopy = (u: Pick<UseCase, 'copy'>): PlanCopy => withDefaults(DEFAULT_COPY.plan, u.copy?.plan) as PlanCopy;
export const demoCopy = (u: Pick<UseCase, 'copy'>): DemoCopy => withDefaults(DEFAULT_COPY.demo, u.copy?.demo);

/** Demo mode has no Meet Hour account: nothing is scheduled ahead, the room is made at the first join (copy.demo.booked). */
export const demoBookedNote = (u: Pick<UseCase, 'copy'>, mode: string | null | undefined): string | null =>
  mode === 'demo' ? demoCopy(u).booked : null;

/** Live mode: a session whose Meet Hour meeting is scheduled says so on the host dashboard (copy.demo.scheduled). */
export const scheduledLabel = (u: Pick<UseCase, 'copy'>, mode: string | null | undefined, session: { hasMeeting?: boolean }): string | null =>
  mode === 'live' && session.hasMeeting ? demoCopy(u).scheduled : null;

// ---- What the use case does -------------------------------------------------------------------------------------

/**
 * How this kit takes payments: the kit server's answer (GET /api/kit/config › payments; null = no payments). Before it
 * answers, or from a 1.0 server without the field, worked out from the use case with the provider unknown (null).
 */
export type KitPayments = Omit<Payments, 'provider'> & { provider: Payments['provider'] | null };

export function resolvePayments(u: Pick<UseCase, 'payment'>, fromServer: Payments | null | undefined): KitPayments | null {
  if (fromServer !== undefined) return fromServer && (fromServer.mode === 'booking' || fromServer.mode === 'products') ? fromServer : null;
  const p = u.payment;
  if (!p || (p.mode !== 'booking' && p.mode !== 'products')) return null;
  return { provider: null, mode: p.mode, price: p.price ?? null, currency: p.currency ?? null, label: p.label ?? null };
}

/** Live shopping, fundraising: a shop on the home and visit screens, orders on the host dashboard. */
export const sellsProducts = (p: KitPayments | null | undefined): boolean => p?.mode === 'products';
/** Paid sessions, marketplace: a booking is paid before joining. */
export const sellsBookings = (p: KitPayments | null | undefined): boolean => p?.mode === 'booking';
/** Test payments: nothing is charged, and every screen that takes a payment says so. */
export const isTestPayments = (p: KitPayments | null | undefined): boolean => p?.provider === 'test';
/** Quality review: "Observe silently" on the host's sessions. */
export const hasObserver = (u: Pick<UseCase, 'observer'>): boolean => u.observer === true;
/** White-label: no Meet Hour credit line in the app. */
export const isWhiteLabel = (u: Pick<UseCase, 'whiteLabel'>): boolean => u.whiteLabel === true;

/** The host dashboard's plan badge: only the Webinar plan is worth pointing out (live mode needs it). */
export function planBadge(u: Pick<UseCase, 'plan' | 'copy'>): string | null {
  return u.plan === 'webinar' ? planCopy(u).webinar : null;
}

// ---- Money --------------------------------------------------------------------------------------------------------

// Currencies without minor units, or with three (Stripe's lists): amounts arrive in the smallest unit.
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE_DECIMAL = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND']);

export function minorDigits(currency: string): number {
  const c = (currency || '').toUpperCase();
  return ZERO_DECIMAL.has(c) ? 0 : THREE_DECIMAL.has(c) ? 3 : 2;
}

/** 2500, "usd" → "$25.00" (the device's locale decides the symbol and separators). */
export function formatMoney(amount: number, currency: string | null | undefined, locale?: string): string {
  const code = (currency || 'USD').toUpperCase();
  const digits = minorDigits(code);
  const value = (Number(amount) || 0) / 10 ** digits;
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch {
    return `${value.toFixed(digits)} ${code}`;
  }
}

// ---- Paid bookings ----------------------------------------------------------------------------------------------

export const needsPayment = (b: Pick<Booking, 'paymentStatus'> | null | undefined): boolean => b?.paymentStatus === 'unpaid';
export const isPaid = (b: Pick<Booking, 'paymentStatus'> | null | undefined): boolean => b?.paymentStatus === 'paid';

/** What the booking costs: its own amount, else the use case price from the kit server. */
export function bookingPrice(b: Pick<Booking, 'amount' | 'currency'>, p: KitPayments | null | undefined): { amount: number; currency: string } | null {
  if (typeof b.amount === 'number' && b.amount > 0) return { amount: b.amount, currency: b.currency || p?.currency || 'USD' };
  if (p?.price && p.price > 0) return { amount: p.price, currency: p.currency || 'USD' };
  return null;
}

/** "Pay $25.00" from copy.pay.button ("Pay {amount}"). */
export function payLabel(copy: PayCopy, price: { amount: number; currency: string } | null, locale?: string): string {
  const amount = price ? formatMoney(price.amount, price.currency, locale) : '';
  return copy.button.replace(/\{amount\}/g, amount).replace(/\s+$/, '');
}

export type Outcome<T> =
  | { kind: 'paid'; value: T }
  | { kind: 'checkout'; url: string; value: T }
  | { kind: 'pending'; value: T };

const httpUrl = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u);

/** POST /bookings/{id}/pay → paid at once (test payments, or already paid), Stripe Checkout to open, or still unpaid. */
export function payOutcome(r: { booking: Booking; checkoutUrl?: string | null }): Outcome<Booking> {
  if (r.booking.paymentStatus === 'paid' || r.booking.paymentStatus === 'none') return { kind: 'paid', value: r.booking };
  if (httpUrl(r.checkoutUrl)) return { kind: 'checkout', url: r.checkoutUrl, value: r.booking };
  return { kind: 'pending', value: r.booking };
}

// ---- Shop ---------------------------------------------------------------------------------------------------------

export const MAX_QUANTITY = 10;
export const clampQuantity = (n: number): number => Math.max(1, Math.min(MAX_QUANTITY, Math.floor(Number(n) || 1)));
export const orderTotal = (price: number, quantity: number): number => Math.round(price) * clampQuantity(quantity);

/** POST /orders → paid at once (test payments), Stripe Checkout to open, or unpaid. */
export function orderOutcome(r: { order: Order; checkoutUrl?: string | null }): Outcome<Order> {
  if (r.order.status === 'paid') return { kind: 'paid', value: r.order };
  if (httpUrl(r.checkoutUrl)) return { kind: 'checkout', url: r.checkoutUrl, value: r.order };
  return { kind: 'pending', value: r.order };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** An e-mail address the kit API accepts. */
export const isEmail = (value: string): boolean => EMAIL.test(value.trim());

/** The buyer's details as the kit API checks them: '' when fine, else what to fix. */
export function buyerProblem(buyer: { name: string; email: string }): string {
  if (!buyer.name.trim()) return 'Please enter your name.';
  if (buyer.name.trim().length > 60) return 'Please use a shorter name (60 characters at most).';
  if (!EMAIL.test(buyer.email.trim())) return 'Please enter a valid e-mail address.';
  return '';
}

/** Name and e-mail to start the order form with: the booking's, when there is one. */
export function buyerPrefill(from: { name?: string | null; email?: string | null } | null | undefined): { name: string; email: string } {
  return { name: (from?.name ?? '').trim(), email: (from?.email ?? '').trim() };
}

/** The saved orders that may still change (unpaid), the ones to ask the kit server about again. */
export const ordersToRefresh = <T extends { status: string }>(orders: T[]): T[] => orders.filter((o) => o.status !== 'paid');
