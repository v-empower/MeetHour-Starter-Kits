// Kit API client (contract/kit-api.md, 1.1). The app talks to the kit's web backend only: guest calls carry the
// booking's private token (X-Booking-Token), order look-ups the order's token (X-Order-Token), host calls the host code
// (X-Host-Code). Every failure becomes a KitApiError with a code the screens can act on: the API's own `error`
// ("not_admitted", "payment_required", "plan_required", "demo_unavailable", "host_auth" ...), or "network" when the
// server could not be reached at all (with the URL that was tried).
//
// In the desktop app this client runs in the main process (src/main/service.js): the window has no network access to
// the kit server of its own (the kit server sends no CORS headers, and the tokens stay out of the page).

/**
 * @typedef {'demo' | 'live'} Mode
 * @typedef {{ id: string, title: string, kind: 'slot'|'group'|'webinar'|'queue', startsAt: string, durationMin: number,
 *   capacity: number, seatsLeft: number, status: 'scheduled'|'live'|'ended', hasMeeting: boolean }} Session
 * @typedef {{ id: string, sessionId: string, name: string, email: string, notes: string,
 *   status: 'booked'|'waiting'|'admitted'|'joined'|'left'|'cancelled', paymentStatus?: 'none'|'unpaid'|'paid',
 *   amount?: number, currency?: string, createdAt: string, updatedAt: string }} Booking
 * @typedef {{ id: string, name: string, description?: string, price: number, currency: string, imageUrl?: string }} Product
 * @typedef {{ id: string, productId: string, productName: string, quantity: number, amount: number, currency: string,
 *   buyerName: string, buyerEmail: string, status: 'unpaid'|'paid', createdAt: string, paidAt: string|null }} Order
 * @typedef {{ provider: 'stripe'|'test', mode: 'booking'|'products'|null, price?: number|null, currency?: string|null, label?: string|null }} Payments
 * @typedef {{ domain: string, meetingId: string, jwt: string, passcode: string, apiKey?: string|null, displayName: string,
 *   role: 'host'|'guest'|'observer', demo: boolean, expiresAt?: string, scriptUrl?: string, apiBase?: string,
 *   conference?: { toolbar?: string[], config?: Record<string, unknown>, featureFlags?: Record<string, unknown> },
 *   joinUrl?: string, observerVisible?: boolean }} Join
 */

export class KitApiError extends Error {
  /**
   * @param {string} message
   * @param {string} code The API's error code, "network" (no answer), "timeout", "bad_response" (not JSON) or "http_<status>".
   * @param {number} status HTTP status; 0 when the server was not reached.
   * @param {string} url The full URL that was requested.
   * @param {Record<string, unknown>} [body] The parsed error body (extra fields such as startsAt for "too_early").
   */
  constructor(message, code, status, url, body = {}) {
    super(message);
    this.name = 'KitApiError';
    this.code = code;
    this.status = status;
    this.url = url;
    this.body = body;
  }

  /** A plain object that survives Electron's IPC (an Error loses its fields on the way). */
  toJSON() {
    return { name: this.name, message: this.message, code: this.code, status: this.status, url: this.url, body: this.body };
  }

  static from(plain) {
    const p = plain && typeof plain === 'object' ? plain : {};
    return new KitApiError(String(p.message ?? 'Something went wrong.'), String(p.code ?? 'unknown'), Number(p.status) || 0, String(p.url ?? ''),
      p.body && typeof p.body === 'object' ? p.body : {});
  }
}

export const isUnreachable = (e) => e instanceof KitApiError && (e.code === 'network' || e.code === 'timeout');
export const isDemoUnavailable = (e) => e instanceof KitApiError && e.code === 'demo_unavailable';
export const isHostAuth = (e) => e instanceof KitApiError && (e.code === 'host_auth' || e.status === 401);
/** 402 payment_required: the booking must be paid before joining. */
export const isPaymentRequired = (e) => e instanceof KitApiError && (e.code === 'payment_required' || (e.status === 402 && e.code !== 'plan_required'));
/** 402 plan_required (live mode): the Meet Hour account lacks the plan this use case needs (body.plan). */
export const isPlanRequired = (e) => e instanceof KitApiError && e.code === 'plan_required';

/** "Webinar" from "webinar": the plan's name as Meet Hour writes it. */
export const planName = (plan) => (typeof plan === 'string' && plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : '');

/** A clear sentence for plan_required, whatever the server put in message. */
export function planRequiredMessage(e) {
  const name = planName(e.body.plan);
  const fromServer = e.message && !/^The kit server answered/.test(e.message) ? e.message : '';
  return fromServer || (name ? `This needs the Meet Hour ${name} plan.` : 'This needs a Meet Hour plan with this feature.');
}

/** The text to show for a failed call: plan_required and payment_required get clear sentences. */
export function errorMessage(e) {
  if (isPlanRequired(e)) return planRequiredMessage(e);
  if (isPaymentRequired(e)) return e.message && !/^The kit server answered/.test(e.message) ? e.message : 'Please pay to join.';
  return e instanceof Error ? e.message : String(e);
}

/** Normalise a base URL: no trailing slash, http:// added when no scheme is given. */
export function normaliseBase(url) {
  const trimmed = String(url ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return trimmed;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

/** A server address the person typed in Settings: '' (use kit.config.json), or a usable http(s) URL, else null. */
export function cleanServerAddress(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return '';
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  if (hasScheme && !/^https?:\/\//i.test(raw)) return null;
  try {
    const u = new URL(hasScheme ? raw : `http://${raw}`);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname || u.username || u.password) return null;
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

/**
 * The kit API base URL: explicit setting, else the computer itself on the web stack's port (kit.config.json "apiPort",
 * written by the kit generator: Next.js 3000, Laravel 8000 ...). The desktop app runs on the same computer as the kit's
 * web app, like the iOS Simulator; the Android emulator reaches the computer at 10.0.2.2 (kept for parity with the
 * mobile kits).
 */
export function resolveApiBase(explicit, os, port) {
  if (explicit && String(explicit).trim()) return normaliseBase(explicit);
  const p = Number.isInteger(port) && port > 0 ? port : 3000;
  return os === 'android' ? `http://10.0.2.2:${p}` : `http://localhost:${p}`;
}

/**
 * @param {{ baseUrl: string, fetch?: typeof fetch, timeoutMs?: number }} options
 */
export function createClient({ baseUrl, fetch: fetchImpl = globalThis.fetch, timeoutMs = 15000 }) {
  const base = normaliseBase(baseUrl);

  /**
   * @template T
   * @param {string} path
   * @param {{ method?: 'GET'|'POST', body?: unknown, bookingToken?: string|null, orderToken?: string|null, hostCode?: string|null, timeoutMs?: number }} [opts]
   * @returns {Promise<T>}
   */
  async function request(path, opts = {}) {
    const url = `${base}${path}`;
    const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET');
    /** @type {Record<string, string>} */
    const headers = { Accept: 'application/json' };
    if (opts.body !== undefined || method === 'POST') headers['Content-Type'] = 'application/json';
    if (opts.bookingToken) headers['X-Booking-Token'] = opts.bookingToken;
    if (opts.orderToken) headers['X-Order-Token'] = opts.orderToken;
    if (opts.hostCode) headers['X-Host-Code'] = opts.hostCode;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller?.abort();
    }, opts.timeoutMs ?? timeoutMs);

    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : method === 'POST' ? '{}' : undefined,
        signal: controller?.signal,
      });
    } catch {
      throw timedOut
        ? new KitApiError(`The kit server at ${base} did not answer in time.`, 'timeout', 0, url)
        : new KitApiError(`Can't reach the kit server at ${base}.`, 'network', 0, url);
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text().catch(() => '');
    let json = null;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = null;
    }
    if (!res.ok) {
      const code = json && typeof json.error === 'string' ? json.error : `http_${res.status}`;
      const message = json && typeof json.message === 'string' && json.message ? json.message : `The kit server answered ${res.status}.`;
      throw new KitApiError(message, code, res.status, url, json ?? {});
    }
    if (json === null || typeof json !== 'object') {
      throw new KitApiError(`The kit server at ${base} did not answer with JSON. Is the server address pointing at the kit's web app?`, 'bad_response', res.status, url);
    }
    return json;
  }

  const post = (path, body = {}, opts = {}) => request(path, { ...opts, method: 'POST', body });
  const guest = (token) => ({ bookingToken: token ?? '' });
  const host = (code) => ({ hostCode: code ?? '' });
  const id = encodeURIComponent;

  return {
    baseUrl: base,
    request,
    health: () => request('/api/kit/health'),
    config: () => request('/api/kit/config'),
    slots: (date) => request(`/api/kit/slots?date=${id(date)}`),
    sessions: () => request('/api/kit/sessions'),
    /** 201 { booking, session, guestToken }: keep guestToken, it is the only key to the booking. */
    book: (body) => post('/api/kit/bookings', body),
    booking: (bookingId, token) => request(`/api/kit/bookings/${id(bookingId)}`, guest(token)),
    checkin: (bookingId, token) => post(`/api/kit/bookings/${id(bookingId)}/checkin`, {}, guest(token)),
    join: (bookingId, token) => post(`/api/kit/bookings/${id(bookingId)}/join`, {}, guest(token)),
    /** Stripe: { booking, checkoutUrl } (open it in the browser); test payments: { booking } paid at once. */
    pay: (bookingId, token, returnUrl) => post(`/api/kit/bookings/${id(bookingId)}/pay`, returnUrl ? { returnUrl } : {}, guest(token)),
    products: () => request('/api/kit/products'),
    /** 201 { order, orderToken, checkoutUrl? }: keep orderToken, it is the only key to the order. */
    order: (body) => post('/api/kit/orders', body),
    getOrder: (orderId, orderToken) => request(`/api/kit/orders/${id(orderId)}`, { orderToken: orderToken ?? '' }),
    host: {
      login: (code) => post('/api/kit/host/login', { code }),
      overview: (code) => request('/api/kit/host/overview', host(code)),
      admit: (code, bookingId) => post(`/api/kit/host/bookings/${id(bookingId)}/admit`, {}, host(code)),
      join: (code, sessionId, name) => post(`/api/kit/host/sessions/${id(sessionId)}/join`, name ? { name } : {}, host(code)),
      /** Silent observer (use cases with observer: true, else 404): a join with role "observer". */
      observe: (code, sessionId, name) => post(`/api/kit/host/sessions/${id(sessionId)}/observe`, name ? { name } : {}, host(code)),
      createSession: (code, body) => post('/api/kit/host/sessions', body, host(code)),
      conference: (code) => request('/api/kit/host/conference', host(code)),
      saveConference: (code, body) => post('/api/kit/host/conference', body, host(code)),
      resetConference: (code) => post('/api/kit/host/conference/reset', {}, host(code)),
      webhookTest: (code) => post('/api/kit/host/webhook-test', {}, host(code)),
      contacts: (code) => request('/api/kit/host/contacts', host(code)),
      recordings: (code) => request('/api/kit/host/recordings', host(code)),
    },
  };
}
