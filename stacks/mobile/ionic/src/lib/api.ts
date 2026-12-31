// Kit API client (contract/kit-api.md, 1.1). The app talks to the kit's web backend only: guest calls carry the
// booking's private token (X-Booking-Token), order look-ups the order's token (X-Order-Token), host calls the host code
// (X-Host-Code). Every failure becomes a KitApiError with a code the screens can act on: the API's own `error`
// ("not_admitted", "payment_required", "plan_required", "demo_unavailable", "host_auth" ...), or "network" when the
// server could not be reached at all (with the URL that was tried).
import type { Catalog, ConfigOption, Theme, UseCase } from './kit';

export type Mode = 'demo' | 'live';

export interface Session {
  id: string; title: string; kind: 'slot' | 'group' | 'webinar' | 'queue'; startsAt: string; durationMin: number;
  capacity: number; seatsLeft: number; status: 'scheduled' | 'live' | 'ended'; hasMeeting: boolean;
}
export type PaymentStatus = 'none' | 'unpaid' | 'paid';
export interface Booking {
  id: string; sessionId: string; name: string; email: string; notes: string;
  status: 'booked' | 'waiting' | 'admitted' | 'joined' | 'left' | 'cancelled';
  /** Paid bookings (use cases with payment.mode "booking"): "unpaid" until paid; "none" for use cases without payments. */
  paymentStatus?: PaymentStatus; amount?: number; currency?: string;
  createdAt: string; updatedAt: string;
}
/** A product a use case sells (live shopping) or a gift (fundraising). Amounts in minor units (cents). */
export interface Product { id: string; name: string; description?: string; price: number; currency: string; imageUrl?: string }
/** One purchase of a product. */
export interface Order {
  id: string; productId: string; productName: string; quantity: number; amount: number; currency: string;
  buyerName: string; buyerEmail: string; status: 'unpaid' | 'paid'; createdAt: string; paidAt: string | null;
}
/** GET /api/kit/config › payments: how this use case takes payments, null when it takes none. */
export interface Payments {
  provider: 'stripe' | 'test'; mode: 'booking' | 'products' | null; price?: number | null; currency?: string | null; label?: string | null;
}
export interface Join {
  domain: string; meetingId: string; jwt: string; passcode: string; apiKey?: string; displayName: string;
  role: 'host' | 'guest' | 'observer'; demo: boolean; expiresAt?: string; scriptUrl?: string; apiBase?: string;
  conference?: { toolbar?: string[]; config?: Record<string, unknown>; featureFlags?: Record<string, unknown> };
  joinUrl?: string;
  /** Observer joins in demo mode: the demo token has no ghost mode, so the observer is visible to the others. */
  observerVisible?: boolean;
}
export interface WebhookEvent { id: string; type: string; meetingId: string; receivedAt: string; verified?: boolean; data?: unknown }
export interface ServerConfig {
  mode: Mode; appName?: string; theme: Theme; useCase: UseCase; conference: { domain: string }; hostCodeHint: string | null;
  /** 1.1: absent on 1.0 servers, null when the use case takes no payments. */
  payments?: Payments | null;
}
export interface Slot { startsAt: string; available: boolean }
export interface Overview {
  waiting: { booking: Booking; session: Session }[];
  upcoming: { session: Session; bookings: Booking[] }[];
  events: WebhookEvent[];
  /** 1.1: the latest orders (use cases that sell); absent on 1.0 servers. */
  orders?: Order[];
  mode: Mode;
}
export interface ConferenceSettings {
  toolbar: string[]; ui: Record<string, unknown>; config: Record<string, string | number | boolean>;
  meetingOptions: string[]; themeColors: boolean; configSource: 'kit' | 'account';
}
export interface ConferenceAnswer {
  settings: ConferenceSettings; toolbar: Catalog['conference']['toolbar']; configOptions: ConfigOption[]; mode: Mode;
}
export interface Contact { id: string; name: string; email: string }
export interface Recording { name: string; date: string; duration: string; meetingId: string }

export class KitApiError extends Error {
  constructor(
    message: string,
    /** The API's error code, "network" (no answer), "timeout", "bad_response" (not JSON) or "http_<status>". */
    public code: string,
    /** HTTP status; 0 when the server was not reached. */
    public status: number,
    /** The full URL that was requested. */
    public url: string,
    /** The parsed error body (extra fields such as startsAt for "too_early"). */
    public body: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'KitApiError';
  }
}

export const isUnreachable = (e: unknown): e is KitApiError => e instanceof KitApiError && (e.code === 'network' || e.code === 'timeout');
export const isDemoUnavailable = (e: unknown): e is KitApiError => e instanceof KitApiError && e.code === 'demo_unavailable';
export const isHostAuth = (e: unknown): e is KitApiError => e instanceof KitApiError && (e.code === 'host_auth' || e.status === 401);
/** 402 payment_required: the booking must be paid before joining. */
export const isPaymentRequired = (e: unknown): e is KitApiError =>
  e instanceof KitApiError && (e.code === 'payment_required' || (e.status === 402 && e.code !== 'plan_required'));
/** 402 plan_required (live mode): the Meet Hour account lacks the plan this use case needs (body.plan). */
export const isPlanRequired = (e: unknown): e is KitApiError => e instanceof KitApiError && e.code === 'plan_required';

/** "Webinar" from "webinar": the plan's name as Meet Hour writes it. */
export const planName = (plan: unknown): string =>
  typeof plan === 'string' && plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : '';

/** A clear sentence for plan_required, whatever the server put in message. */
export function planRequiredMessage(e: KitApiError): string {
  const name = planName(e.body.plan);
  const fromServer = e.message && !/^The kit server answered/.test(e.message) ? e.message : '';
  return fromServer || (name ? `This needs the Meet Hour ${name} plan.` : 'This needs a Meet Hour plan with this feature.');
}

/** The text to show for a failed call: plan_required and payment_required get clear sentences. */
export function errorMessage(e: unknown): string {
  if (isPlanRequired(e)) return planRequiredMessage(e);
  if (isPaymentRequired(e)) return e.message && !/^The kit server answered/.test(e.message) ? e.message : 'Please pay to join.';
  return e instanceof Error ? e.message : String(e);
}

export interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  bookingToken?: string | null;
  orderToken?: string | null;
  hostCode?: string | null;
  timeoutMs?: number;
}

/** The part of fetch() the client uses. In the app it is src/lib/http.ts (native HTTP, so the kit server needs no CORS). */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal | null; timeoutMs?: number },
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

export interface ClientOptions {
  baseUrl: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

/** Normalise a base URL: no trailing slash, http:// added when no scheme is given. */
export function normaliseBase(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!trimmed) return trimmed;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

/**
 * The kit API base URL: explicit setting, else the computer running the simulator / emulator on the web stack's port
 * (kit.config.json "apiPort", written by the kit generator: Next.js 3000, Laravel 8000, Angular 4200 ...).
 */
export function resolveApiBase(explicit: string | null | undefined, os: string, port?: number | null): string {
  // In a desktop browser (npm run dev) the Vite dev server forwards /api to the kit server: same origin.
  if (os === 'web' && !(explicit && explicit.trim())) return typeof window !== 'undefined' ? window.location.origin : '';
  if (explicit && explicit.trim()) return normaliseBase(explicit);
  const p = Number.isInteger(port) && (port as number) > 0 ? port : 3000;
  return os === 'android' ? `http://10.0.2.2:${p}` : `http://localhost:${p}`;
}

const globalFetch: FetchLike = (url, init) => globalThis.fetch(url, init);

export function createClient({ baseUrl, fetch: fetchImpl = globalFetch, timeoutMs = 15000 }: ClientOptions) {
  const base = normaliseBase(baseUrl);

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const url = `${base}${path}`;
    const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET');
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined || method === 'POST') headers['Content-Type'] = 'application/json';
    if (opts.bookingToken) headers['X-Booking-Token'] = opts.bookingToken;
    if (opts.orderToken) headers['X-Order-Token'] = opts.orderToken;
    if (opts.hostCode) headers['X-Host-Code'] = opts.hostCode;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const limit = opts.timeoutMs ?? timeoutMs;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Native HTTP does not always honour an abort signal, so the timeout also wins the race on its own.
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller?.abort();
        reject(new Error('timeout'));
      }, limit);
    });

    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await Promise.race([
        fetchImpl(url, {
          method,
          headers,
          body: opts.body !== undefined ? JSON.stringify(opts.body) : method === 'POST' ? '{}' : undefined,
          signal: controller?.signal ?? null,
          timeoutMs: limit,
        }),
        timeout,
      ]);
    } catch {
      throw timedOut
        ? new KitApiError(`The kit server at ${base} did not answer in time.`, 'timeout', 0, url)
        : new KitApiError(`Can't reach the kit server at ${base}.`, 'network', 0, url);
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text().catch(() => '');
    let json: Record<string, unknown> | null = null;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      json = null;
    }
    if (!res.ok) {
      const code = json && typeof json.error === 'string' ? json.error : `http_${res.status}`;
      const message = json && typeof json.message === 'string' && json.message ? json.message : `The kit server answered ${res.status}.`;
      throw new KitApiError(message, code, res.status, url, json ?? {});
    }
    if (json === null) {
      throw new KitApiError(`The kit server at ${base} did not answer with JSON. Is apiUrl pointing at the kit's web app?`, 'bad_response', res.status, url);
    }
    return json as T;
  }

  const post = <T>(path: string, body: unknown = {}, opts: RequestOptions = {}) => request<T>(path, { ...opts, method: 'POST', body });
  const guest = (token: string | null | undefined) => ({ bookingToken: token ?? '' });
  const host = (code: string | null | undefined) => ({ hostCode: code ?? '' });
  const id = encodeURIComponent;

  return {
    baseUrl: base,
    request,
    health: () => request<{ ok: boolean; mode: Mode; theme: string; useCase: string; version: string }>('/api/kit/health'),
    config: () => request<ServerConfig>('/api/kit/config'),
    slots: (date: string) => request<{ date: string; timezone: string; slots: Slot[] }>(`/api/kit/slots?date=${id(date)}`),
    sessions: () => request<{ sessions: Session[] }>('/api/kit/sessions'),
    book: (body: { name: string; email: string; notes?: string; startsAt?: string; sessionId?: string }) =>
      post<{ booking: Booking; session: Session; guestToken: string }>('/api/kit/bookings', body),
    booking: (bookingId: string, token: string | null | undefined) =>
      request<{ booking: Booking; session: Session }>(`/api/kit/bookings/${id(bookingId)}`, guest(token)),
    checkin: (bookingId: string, token: string | null | undefined) =>
      post<{ booking: Booking }>(`/api/kit/bookings/${id(bookingId)}/checkin`, {}, guest(token)),
    join: (bookingId: string, token: string | null | undefined) =>
      post<{ join: Join }>(`/api/kit/bookings/${id(bookingId)}/join`, {}, guest(token)),
    /** Stripe: { booking, checkoutUrl } (open it in the browser); test payments: { booking } paid at once. */
    pay: (bookingId: string, token: string | null | undefined, returnUrl?: string) =>
      post<{ booking: Booking; checkoutUrl?: string | null }>(`/api/kit/bookings/${id(bookingId)}/pay`, returnUrl ? { returnUrl } : {}, guest(token)),
    products: () => request<{ products: Product[] }>('/api/kit/products'),
    /** 201 { order, orderToken, checkoutUrl? }: keep orderToken, it is the only key to the order. */
    order: (body: { productId: string; quantity?: number; name: string; email: string; returnUrl?: string }) =>
      post<{ order: Order; orderToken: string; checkoutUrl?: string | null }>('/api/kit/orders', body),
    getOrder: (orderId: string, orderToken: string | null | undefined) =>
      request<{ order: Order }>(`/api/kit/orders/${id(orderId)}`, { orderToken: orderToken ?? '' }),
    host: {
      login: (code: string) => post<{ ok: true }>('/api/kit/host/login', { code }),
      overview: (code: string) => request<Overview>('/api/kit/host/overview', host(code)),
      admit: (code: string, bookingId: string) => post<{ booking: Booking }>(`/api/kit/host/bookings/${id(bookingId)}/admit`, {}, host(code)),
      join: (code: string, sessionId: string, name?: string) =>
        post<{ join: Join }>(`/api/kit/host/sessions/${id(sessionId)}/join`, name ? { name } : {}, host(code)),
      /** Silent observer (use cases with observer: true, else 404): a join with role "observer". */
      observe: (code: string, sessionId: string, name?: string) =>
        post<{ join: Join }>(`/api/kit/host/sessions/${id(sessionId)}/observe`, name ? { name } : {}, host(code)),
      createSession: (code: string, body: { title: string; startsAt: string; durationMin: number; capacity: number }) =>
        post<{ session: Session }>('/api/kit/host/sessions', body, host(code)),
      conference: (code: string) => request<ConferenceAnswer>('/api/kit/host/conference', host(code)),
      saveConference: (code: string, body: Partial<Pick<ConferenceSettings, 'toolbar' | 'config' | 'themeColors' | 'configSource'>>) =>
        post<{ settings: ConferenceSettings }>('/api/kit/host/conference', body, host(code)),
      resetConference: (code: string) => post<{ settings: ConferenceSettings }>('/api/kit/host/conference/reset', {}, host(code)),
      webhookTest: (code: string) => post<{ event: WebhookEvent }>('/api/kit/host/webhook-test', {}, host(code)),
      contacts: (code: string) => request<{ contacts: Contact[] }>('/api/kit/host/contacts', host(code)),
      recordings: (code: string) => request<{ recordings: Recording[] }>('/api/kit/host/recordings', host(code)),
    },
  };
}

export type KitClient = ReturnType<typeof createClient>;
