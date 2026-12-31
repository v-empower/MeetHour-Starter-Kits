// App-wide state: the kit (theme, use case, name), what the kit server said about itself (GET /api/kit/config), the
// server address, the light / dark choice and the kit API as the screens call it. The kit server is the source of truth
// for the theme, the use case and the app name (its .env: KIT_THEME, KIT_USE_CASE, KIT_BRAND_*); the copy built into
// the app (kit.config.json + kit/catalog.json) is only the fallback while the server cannot be reached.
import { createClient, KitApiError, type KitClient, type Mode, type Payments } from './lib/api';
import { bundledKit, kitFromServer, makeFill, type Kit } from './lib/kit';
import { resolvePayments, type KitPayments } from './lib/features';
import { meetingHost } from './lib/join';
import * as storage from './lib/storage';
import { desktop as nativeDesktop, type Desktop, type DesktopSettings } from './native';

export type ServerState = 'loading' | 'ok' | 'unreachable' | 'error';

export interface AppState {
  kit: Kit;
  /** Where the theme and texts come from right now: the kit server, or the copy built into the app. */
  source: 'server' | 'bundled';
  mode: Mode | null;
  hostCodeHint: string | null;
  /** undefined: not said yet (server not reached, or a 1.0 server); null: no payments. */
  serverPayments: Payments | null | undefined;
  payments: KitPayments | null;
  conferenceDomain: string | null;
  server: ServerState;
  serverError: KitApiError | null;
  settings: DesktopSettings;
  scheme: storage.SchemeChoice;
  f: ReturnType<typeof makeFill>;
}

const initialKit = bundledKit();

export const state: AppState = {
  kit: initialKit,
  source: 'bundled',
  mode: null,
  hostCodeHint: null,
  serverPayments: undefined,
  payments: resolvePayments(initialKit.useCase, undefined),
  conferenceDomain: null,
  server: 'loading',
  serverError: null,
  settings: { apiBase: '', serverAddress: '', defaultApiBase: '', conferenceDomains: ['meethour.io'], appName: '' },
  scheme: storage.getScheme(),
  f: makeFill(initialKit.useCase),
};

/** The native side (the Rust core); the tests swap it for a fake. */
export let desktop: Desktop = nativeDesktop;
export function useDesktop(d: Desktop): void {
  desktop = d;
  client = null;
}

let client: KitClient | null = null;
let clientBase = '';
/** The kit API client for the current server address (requests through the Rust core in the app). */
export function kitClient(): KitClient {
  if (!client || clientBase !== state.settings.apiBase) {
    clientBase = state.settings.apiBase;
    client = createClient({ baseUrl: clientBase || 'http://localhost:3000', fetch: (url, init) => desktop.fetch(String(url), init) });
  }
  return client;
}

const listeners = new Set<() => void>();
export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** What the screens depend on (the kit, the mode, whether the server answers): when it changes, the screen is drawn again. */
export const kitKey = (): string => JSON.stringify([
  state.kit.theme.key, state.kit.theme.colors, state.kit.useCase.key, state.kit.appName, state.mode, state.payments, state.source,
  state.server, state.hostCodeHint, state.settings.apiBase,
]);

export function notify(): void {
  state.payments = resolvePayments(state.kit.useCase, state.serverPayments);
  state.f = makeFill(state.kit.useCase);
  for (const fn of listeners) fn();
}

export async function loadSettings(): Promise<void> {
  state.settings = await desktop.settings();
  if (state.settings.appName && state.source === 'bundled') state.kit = { ...state.kit, appName: state.settings.appName };
  notify();
}

let refreshing: Promise<void> | null = null;
/** Ask the kit server for its theme, use case, mode and payments (at start, and each time the window comes back). */
export function refreshServer(): Promise<void> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const config = await kitClient().config();
      const fromServer = kitFromServer(config);
      if (fromServer) {
        state.kit = fromServer;
        state.source = 'server';
      }
      state.mode = config.mode === 'live' ? 'live' : 'demo';
      state.hostCodeHint = config.hostCodeHint ?? null;
      state.serverPayments = config.payments;
      state.conferenceDomain = config.conference?.domain ? meetingHost(config.conference.domain) : null;
      state.server = 'ok';
      state.serverError = null;
    } catch (e) {
      const err = e instanceof KitApiError ? e : new KitApiError(String(e), 'network', 0, `${state.settings.apiBase}/api/kit/config`);
      state.server = err.code === 'network' || err.code === 'timeout' ? 'unreachable' : 'error';
      state.serverError = err;
    } finally {
      refreshing = null;
      notify();
    }
  })();
  return refreshing;
}

export function setSchemeChoice(choice: storage.SchemeChoice): void {
  storage.setScheme(choice);
  state.scheme = choice;
  notify();
}

/** A guest call on a booking this computer does not have the token for. */
const notOnDevice = (id: string) => new KitApiError('This booking is not saved on this computer.', 'not_on_device', 0, `/api/kit/bookings/${id}`);

function bookingToken(id: string): string {
  const token = storage.getBookingToken(id);
  if (!token) throw notOnDevice(id);
  return token;
}

/** The kit API as the screens call it: booking and order tokens and the host code come from this computer's storage. */
export const api = {
  health: () => kitClient().health(),
  slots: (date: string) => kitClient().slots(date),
  sessions: () => kitClient().sessions(),
  products: () => kitClient().products(),
  /** Book, and keep the guest token on this computer. */
  async book(body: Parameters<KitClient['book']>[0]) {
    const r = await kitClient().book(body);
    storage.saveBooking({ id: r.booking.id, title: r.session.title, startsAt: r.session.startsAt, durationMin: r.session.durationMin, name: r.booking.name, email: r.booking.email }, r.guestToken);
    return r;
  },
  async booking(id: string) {
    try {
      return await kitClient().booking(id, bookingToken(id));
    } catch (e) {
      if (e instanceof KitApiError && e.status === 404) storage.forgetBooking(id);
      throw e;
    }
  },
  checkin: async (id: string) => kitClient().checkin(id, bookingToken(id)),
  join: async (id: string) => kitClient().join(id, bookingToken(id)),
  pay: async (id: string, returnUrl?: string) => kitClient().pay(id, bookingToken(id), returnUrl),
  savedBookings: () => storage.listBookings(),
  /** Order, and keep the order token on this computer. */
  async order(body: Parameters<KitClient['order']>[0]) {
    const r = await kitClient().order(body);
    const o = r.order;
    storage.saveOrder({ id: o.id, productName: o.productName, quantity: o.quantity, amount: o.amount, currency: o.currency, status: o.status, createdAt: o.createdAt, buyerName: o.buyerName, buyerEmail: o.buyerEmail }, r.orderToken);
    return r;
  },
  /** This computer's orders, the unpaid ones asked again (Stripe Checkout may have finished in the browser). */
  async orders() {
    let list = storage.listOrders();
    for (const o of list.filter((x) => x.status !== 'paid')) {
      const token = storage.getOrderToken(o.id);
      if (!token) continue;
      try {
        const r = await kitClient().getOrder(o.id, token);
        list = storage.updateOrder({ id: o.id, status: r.order.status });
      } catch (e) {
        if (e instanceof KitApiError && e.status === 404) {
          storage.forgetOrder(o.id);
          list = storage.listOrders();
        }
      }
    }
    return list;
  },
  host: {
    signedIn: () => Boolean(storage.getHostCode()),
    async login(code: string) {
      const clean = code.trim();
      await kitClient().host.login(clean); // 401 host_auth when wrong
      storage.setHostCode(clean);
    },
    logout: () => storage.clearHostCode(),
    overview: () => kitClient().host.overview(storage.getHostCode() ?? ''),
    admit: (bookingId: string) => kitClient().host.admit(storage.getHostCode() ?? '', bookingId),
    join: (sessionId: string, name?: string) => kitClient().host.join(storage.getHostCode() ?? '', sessionId, name),
    observe: (sessionId: string) => kitClient().host.observe(storage.getHostCode() ?? '', sessionId),
    createSession: (body: Parameters<KitClient['host']['createSession']>[1]) => kitClient().host.createSession(storage.getHostCode() ?? '', body),
  },
};
