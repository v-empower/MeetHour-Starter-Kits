// Use case features of kit API 1.1 (contract/kit-api.md "Use case features"): paid bookings, the shop (products and
// orders), the silent observer, white-label and plans. Pure functions, so the screens' decisions are unit-tested.
// Texts come from the catalog (copy.pay, copy.shop, copy.observer, copy.plan, copy.demo); the defaults below only fill
// gaps when the kit server or the bundled catalog is older than 1.1.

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

/** The defaults with every non-empty text of the use case's own copy on top. */
function withDefaults(defaults, own) {
  const out = { ...defaults };
  if (own && typeof own === 'object') {
    for (const [k, v] of Object.entries(own)) if (typeof v === 'string' && v.trim()) out[k] = v;
  }
  return out;
}

export const payCopy = (u) => withDefaults(DEFAULT_COPY.pay, u.copy?.pay);
export const shopCopy = (u) => withDefaults(DEFAULT_COPY.shop, u.copy?.shop);
export const observerCopy = (u) => withDefaults(DEFAULT_COPY.observer, u.copy?.observer);
export const planCopy = (u) => withDefaults(DEFAULT_COPY.plan, u.copy?.plan);
export const demoCopy = (u) => withDefaults(DEFAULT_COPY.demo, u.copy?.demo);

/** Demo mode has no Meet Hour account: nothing is scheduled ahead, the room is made at the first join (copy.demo.booked). */
export const demoBookedNote = (u, mode) => (mode === 'demo' ? demoCopy(u).booked : null);

/** Live mode: a session whose Meet Hour meeting is scheduled says so on the host dashboard (copy.demo.scheduled). */
export const scheduledLabel = (u, mode, session) => (mode === 'live' && session?.hasMeeting ? demoCopy(u).scheduled : null);

// ---- What the use case does -------------------------------------------------------------------------------------

/**
 * How this kit takes payments: the kit server's answer (GET /api/kit/config › payments; null = no payments). Before it
 * answers, or from a 1.0 server without the field, worked out from the use case with the provider unknown (null).
 * @returns {{ provider: 'stripe'|'test'|null, mode: 'booking'|'products', price?: number|null, currency?: string|null, label?: string|null } | null}
 */
export function resolvePayments(u, fromServer) {
  if (fromServer !== undefined) return fromServer && (fromServer.mode === 'booking' || fromServer.mode === 'products') ? fromServer : null;
  const p = u.payment;
  if (!p || (p.mode !== 'booking' && p.mode !== 'products')) return null;
  return { provider: null, mode: p.mode, price: p.price ?? null, currency: p.currency ?? null, label: p.label ?? null };
}

/** Live shopping, fundraising: a shop on the home and meeting screens, orders on the host dashboard. */
export const sellsProducts = (p) => p?.mode === 'products';
/** Paid sessions, marketplace: a booking is paid before joining. */
export const sellsBookings = (p) => p?.mode === 'booking';
/** Test payments: nothing is charged, and every screen that takes a payment says so. */
export const isTestPayments = (p) => p?.provider === 'test';
/** Quality review: "Observe silently" on the host's sessions. */
export const hasObserver = (u) => u.observer === true;
/** White-label: no Meet Hour credit line in the app. */
export const isWhiteLabel = (u) => u.whiteLabel === true;

/** The host dashboard's plan badge: only the Webinar plan is worth pointing out (live mode needs it). */
export function planBadge(u) {
  return u.plan === 'webinar' ? planCopy(u).webinar : null;
}

// ---- Money --------------------------------------------------------------------------------------------------------

// Currencies without minor units, or with three (Stripe's lists): amounts arrive in the smallest unit.
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE_DECIMAL = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND']);

export function minorDigits(currency) {
  const c = String(currency || '').toUpperCase();
  return ZERO_DECIMAL.has(c) ? 0 : THREE_DECIMAL.has(c) ? 3 : 2;
}

/** 2500, "usd" → "$25.00" (the computer's locale decides the symbol and separators). */
export function formatMoney(amount, currency, locale) {
  const code = String(currency || 'USD').toUpperCase();
  const digits = minorDigits(code);
  const value = (Number(amount) || 0) / 10 ** digits;
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch {
    return `${value.toFixed(digits)} ${code}`;
  }
}

// ---- Paid bookings ----------------------------------------------------------------------------------------------

export const needsPayment = (b) => b?.paymentStatus === 'unpaid';
export const isPaid = (b) => b?.paymentStatus === 'paid';

/** What the booking costs: its own amount, else the use case price from the kit server. */
export function bookingPrice(b, p) {
  if (typeof b?.amount === 'number' && b.amount > 0) return { amount: b.amount, currency: b.currency || p?.currency || 'USD' };
  if (p?.price && p.price > 0) return { amount: p.price, currency: p.currency || 'USD' };
  return null;
}

/** "Pay $25.00" from copy.pay.button ("Pay {amount}"). */
export function payLabel(copy, price, locale) {
  const amount = price ? formatMoney(price.amount, price.currency, locale) : '';
  return copy.button.replace(/\{amount\}/g, amount).replace(/\s+$/, '');
}

const httpUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);

/** POST /bookings/{id}/pay → paid at once (test payments, or already paid), Stripe Checkout to open, or still unpaid. */
export function payOutcome(r) {
  if (r.booking.paymentStatus === 'paid' || r.booking.paymentStatus === 'none') return { kind: 'paid', value: r.booking };
  if (httpUrl(r.checkoutUrl)) return { kind: 'checkout', url: r.checkoutUrl, value: r.booking };
  return { kind: 'pending', value: r.booking };
}

// ---- Shop ---------------------------------------------------------------------------------------------------------

export const MAX_QUANTITY = 10;
export const clampQuantity = (n) => Math.max(1, Math.min(MAX_QUANTITY, Math.floor(Number(n) || 1)));
export const orderTotal = (price, quantity) => Math.round(price) * clampQuantity(quantity);

/** POST /orders → paid at once (test payments), Stripe Checkout to open, or unpaid. */
export function orderOutcome(r) {
  if (r.order.status === 'paid') return { kind: 'paid', value: r.order };
  if (httpUrl(r.checkoutUrl)) return { kind: 'checkout', url: r.checkoutUrl, value: r.order };
  return { kind: 'pending', value: r.order };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (s) => EMAIL.test(String(s ?? '').trim());

/** The buyer's details as the kit API checks them: '' when fine, else what to fix. */
export function buyerProblem(buyer) {
  if (!buyer.name.trim()) return 'Please enter your name.';
  if (buyer.name.trim().length > 60) return 'Please use a shorter name (60 characters at most).';
  if (!isEmail(buyer.email)) return 'Please enter a valid e-mail address.';
  return '';
}

/** Name and e-mail to start the order form with: the booking's, when there is one. */
export function buyerPrefill(from) {
  return { name: String(from?.name ?? '').trim(), email: String(from?.email ?? '').trim() };
}

/** The saved orders that may still change (unpaid), the ones to ask the kit server about again. */
export const ordersToRefresh = (orders) => orders.filter((o) => o.status !== 'paid');
