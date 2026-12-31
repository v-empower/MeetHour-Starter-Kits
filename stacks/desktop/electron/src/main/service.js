// The kit API as the window sees it (one IPC call, "kit:call", with a method name from the list below). It runs in the
// main process with the kit API client (src/shared/api.js) and keeps the secrets here, never in the page:
//  - a new booking's guest token and a new order's token are stored (src/main/store.js) and added to later calls for
//    that booking or order (X-Booking-Token, X-Order-Token); the window only ever names the booking or order id;
//  - the host code is stored after a successful sign-in and added to every host call (X-Host-Code); a 401 forgets it;
//  - every join answer (guest, host, observer) tells the main process which origin the meeting runs on, the only one
//    that gets the camera and microphone (onJoin).
import { KitApiError, cleanServerAddress, isHostAuth } from '../shared/api.js';
import { ordersToRefresh } from '../shared/features.js';

const str = (v, max = 200) => String(v ?? '').slice(0, max);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/**
 * @param {{ store: ReturnType<typeof import('./store.js').createStore>, makeClient: (baseUrl: string) => ReturnType<typeof import('../shared/api.js').createClient>,
 *   defaultApiBase: string, onJoin?: (join: import('../shared/api.js').Join) => void }} options
 */
export function createService({ store, makeClient, defaultApiBase, onJoin = () => {} }) {
  const apiBase = () => store.serverAddress() || defaultApiBase;
  let client = makeClient(apiBase());

  const notHere = () => new KitApiError('This booking is not saved on this computer.', 'not_on_device', 0, '');
  const tokenFor = (id) => {
    const token = store.bookingToken(str(id));
    if (!token) throw notHere();
    return token;
  };
  const joined = (r) => {
    if (r?.join) onJoin(r.join);
    return r;
  };
  // A booking the kit server no longer has (a fresh store): forget it here too.
  const guest = async (id, fn) => {
    try {
      return await fn(str(id), tokenFor(id));
    } catch (e) {
      if (e instanceof KitApiError && e.status === 404 && e.code !== 'not_on_device') store.forgetBooking(str(id));
      throw e;
    }
  };
  const host = async (fn) => {
    const code = store.hostCode();
    if (!code) throw new KitApiError('Please sign in with the host code.', 'host_auth', 401, '');
    try {
      return await fn(code);
    } catch (e) {
      if (isHostAuth(e)) store.clearHostCode();
      throw e;
    }
  };

  /** The device's orders, the unpaid ones asked again (GET /orders/{id} with each order's token). */
  async function refreshOrders() {
    let list = store.orders();
    for (const o of ordersToRefresh(list)) {
      const token = store.orderToken(o.id);
      if (!token) continue;
      try {
        const r = await client.getOrder(o.id, token);
        list = store.updateOrder({ id: o.id, status: r.order.status, paidAt: r.order.paidAt ?? null });
      } catch (e) {
        if (e instanceof KitApiError && e.status === 404) {
          store.forgetOrder(o.id);
          list = store.orders();
        }
      }
    }
    return list;
  }

  const settings = () => ({ serverAddress: store.serverAddress(), apiBase: apiBase(), defaultApiBase });

  /** @type {Record<string, (...args: any[]) => Promise<unknown> | unknown>} */
  const methods = {
    health: () => client.health(),
    config: () => client.config(),
    slots: (date) => client.slots(str(date, 10)),
    sessions: () => client.sessions(),
    products: () => client.products(),

    async book(body) {
      const b = obj(body);
      const r = await client.book({
        name: str(b.name, 60), email: str(b.email), notes: str(b.notes, 500),
        ...(b.startsAt ? { startsAt: str(b.startsAt, 40) } : {}),
        ...(b.sessionId ? { sessionId: str(b.sessionId, 80) } : {}),
      });
      store.saveBooking({
        id: r.booking.id, title: r.session.title, startsAt: r.session.startsAt, durationMin: r.session.durationMin,
        name: r.booking.name, email: r.booking.email,
      }, r.guestToken);
      return { booking: r.booking, session: r.session };
    },
    booking: (id) => guest(id, (i, t) => client.booking(i, t)),
    checkin: (id) => guest(id, (i, t) => client.checkin(i, t)),
    join: (id) => guest(id, async (i, t) => joined(await client.join(i, t))),
    pay: (id) => guest(id, (i, t) => client.pay(i, t)),
    savedBookings: () => store.bookings(),
    forgetBooking: (id) => {
      store.forgetBooking(str(id));
      return store.bookings();
    },

    async order(body) {
      const b = obj(body);
      const r = await client.order({ productId: str(b.productId, 80), quantity: Number(b.quantity) || 1, name: str(b.name, 60), email: str(b.email) });
      const o = r.order;
      store.saveOrder({
        id: o.id, productName: o.productName, quantity: o.quantity, amount: o.amount, currency: o.currency, status: o.status,
        createdAt: o.createdAt, buyerName: o.buyerName, buyerEmail: o.buyerEmail,
      }, r.orderToken);
      return { order: o, checkoutUrl: r.checkoutUrl ?? null };
    },
    async getOrder(id) {
      const token = store.orderToken(str(id));
      if (!token) throw new KitApiError('This order is not saved on this computer.', 'not_on_device', 0, '');
      const r = await client.getOrder(str(id), token);
      store.updateOrder({ id: r.order.id, status: r.order.status, paidAt: r.order.paidAt ?? null });
      return r;
    },
    orders: () => refreshOrders(),
    savedOrders: () => store.orders(),

    'host.status': () => ({ signedIn: Boolean(store.hostCode()) }),
    async 'host.login'(code) {
      const clean = str(code, 200).trim();
      if (!clean) throw new KitApiError('Enter the host code.', 'host_auth', 401, '');
      await client.host.login(clean); // 401 host_auth when wrong
      store.setHostCode(clean);
      return { ok: true };
    },
    'host.logout': () => {
      store.clearHostCode();
      return { ok: true };
    },
    'host.overview': () => host((c) => client.host.overview(c)),
    'host.admit': (bookingId) => host((c) => client.host.admit(c, str(bookingId, 80))),
    'host.join': (sessionId, name) => host(async (c) => joined(await client.host.join(c, str(sessionId, 80), name ? str(name, 60) : undefined))),
    'host.observe': (sessionId) => host(async (c) => joined(await client.host.observe(c, str(sessionId, 80)))),
    'host.createSession': (body) => host((c) => {
      const b = obj(body);
      return client.host.createSession(c, {
        title: str(b.title, 120), startsAt: str(b.startsAt, 40), durationMin: Number(b.durationMin) || 30, capacity: Math.max(1, Number(b.capacity) || 1),
      });
    }),
    'host.contacts': () => host((c) => client.host.contacts(c)),
    'host.recordings': () => host((c) => client.host.recordings(c)),
    'host.webhookTest': () => host((c) => client.host.webhookTest(c)),

    'settings.get': () => settings(),
    'settings.setServer': (address) => {
      const clean = cleanServerAddress(str(address, 300));
      if (clean === null) throw new KitApiError('Enter the kit server address as http://<computer>:<port> (or https://).', 'bad_address', 0, '');
      store.setServerAddress(clean);
      client = makeClient(apiBase());
      return settings();
    },
  };

  return {
    methods: Object.keys(methods),
    apiBase,
    /** Run one call from the window. Unknown methods are refused. */
    async call(method, args = []) {
      const fn = Object.hasOwn(methods, method) ? methods[method] : null;
      if (!fn) throw new KitApiError(`Unknown call: ${str(method, 60)}`, 'bad_call', 0, '');
      return fn(...(Array.isArray(args) ? args : []));
    },
  };
}

/** A thrown value as a plain object for the window (KitApiError keeps its code, status and body). */
export function errorForWindow(e) {
  if (e instanceof KitApiError) return e.toJSON();
  return { name: 'Error', message: e instanceof Error ? e.message : String(e), code: 'unknown', status: 0, url: '', body: {} };
}
