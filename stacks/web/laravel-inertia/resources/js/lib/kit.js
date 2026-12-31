// Browser helpers the pages share: kit API calls, texts, times and amounts, and what this device keeps (the guest's
// booking token, the buyer's orders).

/** Call the kit API; a failed answer throws an Error with code (the API's "error"), status and body. */
export async function api(path, init = {}) {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(init.headers || {}) },
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.message || `Request failed (${res.status})`), { code: json.error, status: res.status, body: json });
  return json;
}

/** Fill {noun}, {host}, {time} ... in a kit text and start it with a capital letter. */
export function fill(text, vars = {}) {
  const out = String(text == null ? '' : text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function formatTime(isoTime, timeZone, locale = 'en-GB') {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(isoTime));
}

/** An amount in minor units (cents) as the browser writes money: 2500 USD → "$25.00", 500 JPY → "¥500". */
export function money(amount, currency) {
  try {
    const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    return format.format(Number(amount) / 10 ** format.resolvedOptions().maximumFractionDigits);
  } catch (e) {
    return `${(Number(amount) / 100).toFixed(2)} ${currency || ''}`.trim();
  }
}

/** A query parameter of the page's address (?t=, ?checkout=). */
export function param(name) {
  return new URLSearchParams(window.location.search).get(name);
}

/** The next `count` weekdays from `from` (bookable days: Monday to Friday). */
export function nextWeekdays(count, from = new Date()) {
  const out = [];
  const d = new Date(from);
  while (out.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/** A date as YYYY-MM-DD (in the browser's own time zone, like the day buttons). */
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---- What this device keeps ---------------------------------------------------------------------------------------

export function rememberBooking(id, token) {
  try { localStorage.setItem(`kit-booking-${id}`, token); } catch (e) { /* private mode */ }
}

/** The guest's private booking token: from the link (?t=), else the one this device kept. */
export function bookingToken(id, fromUrl) {
  if (fromUrl) { rememberBooking(id, fromUrl); return fromUrl; }
  try { return localStorage.getItem(`kit-booking-${id}`) || ''; } catch (e) { return ''; }
}

const ORDERS = 'kit-orders';

/** This device's latest orders: [{ id, token }] (the private order token reads the order back). */
export function keptOrders() {
  try { return JSON.parse(localStorage.getItem(ORDERS) || '[]').filter((o) => o && o.id && o.token); } catch (e) { return []; }
}

export function keepOrder(id, token) {
  const list = [{ id, token }, ...keptOrders().filter((o) => o.id !== id)].slice(0, 5);
  try { localStorage.setItem(ORDERS, JSON.stringify(list)); } catch (e) { /* private mode */ }
}

// ---- Joining --------------------------------------------------------------------------------------------------------

/** The heading for a join that did not work (the API's error code). */
export function joinProblemTitle(code) {
  if (code === 'demo_unavailable') return 'Demo meetings are not available right now';
  if (code === 'too_early') return 'It is a little early';
  if (code === 'plan_required') return 'A Meet Hour plan is needed';
  return 'The meeting could not open';
}
