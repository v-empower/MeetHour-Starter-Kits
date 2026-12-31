// The kit API as the screens call it: the same names as the mobile kits' client (src/shared/api.js), carried to the
// main process by the preload script (window.kit.call). Booking and order tokens and the host code stay in the main
// process: guest calls name the booking id, host calls name nothing (the stored host code goes with them).
import { KitApiError } from '../shared/api.js';

const bridge = /** @type {any} */ (window).kit;

async function call(method, ...args) {
  if (!bridge) throw new KitApiError('The app window started without its preload script.', 'no_bridge', 0, '');
  const r = await bridge.call(method, ...args);
  if (r && r.ok) return r.value;
  throw KitApiError.from(r?.error);
}

export const api = {
  health: () => call('health'),
  config: () => call('config'),
  slots: (date) => call('slots', date),
  sessions: () => call('sessions'),
  products: () => call('products'),
  /** { booking, session }: the guest token is kept by the main process. */
  book: (body) => call('book', body),
  booking: (id) => call('booking', id),
  checkin: (id) => call('checkin', id),
  join: (id) => call('join', id),
  pay: (id) => call('pay', id),
  savedBookings: () => call('savedBookings'),
  forgetBooking: (id) => call('forgetBooking', id),
  /** { order, checkoutUrl }: the order token is kept by the main process. */
  order: (body) => call('order', body),
  getOrder: (id) => call('getOrder', id),
  /** This computer's orders, the unpaid ones asked again. */
  orders: () => call('orders'),
  savedOrders: () => call('savedOrders'),
  host: {
    status: () => call('host.status'),
    login: (code) => call('host.login', code),
    logout: () => call('host.logout'),
    overview: () => call('host.overview'),
    admit: (bookingId) => call('host.admit', bookingId),
    join: (sessionId, name) => call('host.join', sessionId, name),
    observe: (sessionId) => call('host.observe', sessionId),
    createSession: (body) => call('host.createSession', body),
    contacts: () => call('host.contacts'),
    recordings: () => call('host.recordings'),
    webhookTest: () => call('host.webhookTest'),
  },
  settings: {
    get: () => call('settings.get'),
    setServer: (address) => call('settings.setServer', address),
  },
};

export const desktop = {
  boot: () => bridge.boot(),
  openExternal: (url) => bridge.openExternal(url),
  meetingClosed: () => bridge.meetingClosed(),
  setScheme: (scheme) => bridge.setScheme(scheme),
  setTitle: (title) => bridge.setTitle(title),
  onFocus: (cb) => bridge.onFocus(cb),
};
