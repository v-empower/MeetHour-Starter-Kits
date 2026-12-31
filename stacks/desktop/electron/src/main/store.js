// What the app keeps on this computer, in one JSON file in the app's user data folder (kit-store.json):
//  - the host code, after a successful sign-in;
//  - each booking's private guest token (the only key to that booking), and a short list of recent bookings so the
//    home screen can offer "Your bookings" again (with the name and e-mail, to fill in the shop's order form);
//  - each order's private token (the only key to GET /orders/{id}) and a short list of recent orders with their status;
//  - the kit server address set in Settings, and the light / dark choice.
// Secrets (host code, tokens) are encrypted with the system keychain (Electron safeStorage) when it is available.
import * as nodeFs from 'node:fs';
import { dirname } from 'node:path';

export const MAX_SAVED = 5;
export const MAX_ORDERS = 10;

/** Plain-text secrets (tests, or a system without a keychain): marked so they can be told apart. */
export const plainCodec = {
  encrypt: (s) => `plain:${s}`,
  decrypt: (v) => (typeof v === 'string' && v.startsWith('plain:') ? v.slice(6) : null),
};

/**
 * @param {{ file: string, codec?: { encrypt: (s: string) => string, decrypt: (v: string) => string | null }, fs?: typeof nodeFs }} options
 */
export function createStore({ file, codec = plainCodec, fs = nodeFs }) {
  let data = read();

  function read() {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function save() {
    try {
      fs.mkdirSync(dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch {
      // A read-only disk: the app keeps working for this run.
    }
  }

  const secrets = () => (data.secrets && typeof data.secrets === 'object' ? data.secrets : (data.secrets = {}));
  const getSecret = (key) => {
    const v = secrets()[key];
    if (typeof v !== 'string') return null;
    try {
      return codec.decrypt(v);
    } catch {
      return null;
    }
  };
  const setSecret = (key, value) => {
    secrets()[key] = codec.encrypt(String(value));
  };
  const removeSecret = (key) => {
    delete secrets()[key];
  };
  const list = (key) => (Array.isArray(data[key]) ? data[key].filter((x) => x && typeof x.id === 'string') : []);
  const bookingKey = (id) => `booking:${id}`;
  const orderKey = (id) => `order:${id}`;

  return {
    file,
    /** The kit server address from Settings ('' = kit.config.json). */
    serverAddress: () => (typeof data.serverAddress === 'string' ? data.serverAddress : ''),
    setServerAddress(address) {
      data.serverAddress = String(address ?? '');
      save();
    },
    /** 'system' (follow macOS), 'light' or 'dark'. */
    scheme: () => (data.scheme === 'light' || data.scheme === 'dark' ? data.scheme : 'system'),
    setScheme(scheme) {
      data.scheme = scheme === 'light' || scheme === 'dark' ? scheme : 'system';
      save();
    },

    hostCode: () => getSecret('hostCode'),
    setHostCode(code) {
      setSecret('hostCode', code);
      save();
    },
    clearHostCode() {
      removeSecret('hostCode');
      save();
    },

    bookings: () => list('bookings'),
    bookingToken: (id) => getSecret(bookingKey(id)),
    /** Remember a booking and its guest token (newest first, the last few only). */
    saveBooking(booking, token) {
      setSecret(bookingKey(booking.id), token);
      const rest = list('bookings').filter((b) => b.id !== booking.id);
      for (const dropped of rest.slice(MAX_SAVED - 1)) removeSecret(bookingKey(dropped.id));
      data.bookings = [booking, ...rest].slice(0, MAX_SAVED);
      save();
    },
    forgetBooking(id) {
      removeSecret(bookingKey(id));
      data.bookings = list('bookings').filter((b) => b.id !== id);
      save();
    },

    orders: () => list('orders'),
    orderToken: (id) => getSecret(orderKey(id)),
    /** Remember an order and its token (newest first, the last few only). */
    saveOrder(order, token) {
      setSecret(orderKey(order.id), token);
      const rest = list('orders').filter((o) => o.id !== order.id);
      for (const dropped of rest.slice(MAX_ORDERS - 1)) removeSecret(orderKey(dropped.id));
      data.orders = [order, ...rest].slice(0, MAX_ORDERS);
      save();
    },
    /** A fresh status from GET /orders/{id}. */
    updateOrder(patch) {
      data.orders = list('orders').map((o) => (o.id === patch.id ? { ...o, ...patch } : o));
      save();
      return list('orders');
    },
    forgetOrder(id) {
      removeSecret(orderKey(id));
      data.orders = list('orders').filter((o) => o.id !== id);
      save();
    },
    /** Read the file again (another window or a test changed it). */
    reload() {
      data = read();
    },
  };
}
