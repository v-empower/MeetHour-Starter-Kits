// What the app keeps on the device, in the system keychain / keystore (react-native-keychain):
//  - the host code, after a successful sign-in;
//  - each booking's private guest token (the only key to that booking), and a short list of recent bookings so the
//    home screen can offer "Your bookings" again (with the name and e-mail, to fill in the shop's order form);
//  - each order's private token (the only key to GET /orders/{id}) and a short list of recent orders with their status.
import * as Keychain from 'react-native-keychain';

const HOST_CODE = 'kit.hostCode';
const BOOKINGS = 'kit.bookings';
const ORDERS = 'kit.orders';
const tokenKey = (bookingId: string) => `kit.booking.${bookingId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
const orderKey = (orderId: string) => `kit.order.${orderId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
const MAX_SAVED = 5;
const MAX_ORDERS = 10;

export interface SavedBooking { id: string; title: string; startsAt: string; durationMin: number; name?: string; email?: string }
export interface SavedOrder {
  id: string; productName: string; quantity: number; amount: number; currency: string; status: 'unpaid' | 'paid';
  createdAt: string; buyerName?: string; buyerEmail?: string;
}

// One keychain entry per key: the key is the entry's service, the value its password.
const service = (key: string) => `io.meethour.starterkit.${key}`;

async function get(key: string): Promise<string | null> {
  try {
    const entry = await Keychain.getGenericPassword({ service: service(key) });
    return entry ? entry.password : null;
  } catch {
    return null;
  }
}

async function set(key: string, value: string): Promise<void> {
  try {
    await Keychain.setGenericPassword(key, value, { service: service(key), accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  } catch {
    // The keychain can refuse writes (locked device, simulator quirks); the app keeps working for this run.
  }
}

async function remove(key: string): Promise<void> {
  try {
    await Keychain.resetGenericPassword({ service: service(key) });
  } catch {
    /* nothing to remove */
  }
}

export const getHostCode = () => get(HOST_CODE);
export const setHostCode = (code: string) => set(HOST_CODE, code);
export const clearHostCode = () => remove(HOST_CODE);

export const getBookingToken = (bookingId: string) => get(tokenKey(bookingId));

export async function listBookings(): Promise<SavedBooking[]> {
  const raw = await get(BOOKINGS);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((b) => b && typeof b.id === 'string') : [];
  } catch {
    return [];
  }
}

/** Remember a booking and its guest token (newest first, the last few only). */
export async function saveBooking(booking: SavedBooking, token: string): Promise<void> {
  await set(tokenKey(booking.id), token);
  const list = (await listBookings()).filter((b) => b.id !== booking.id);
  const keep = [booking, ...list].slice(0, MAX_SAVED);
  for (const dropped of list.slice(MAX_SAVED - 1)) await remove(tokenKey(dropped.id));
  await set(BOOKINGS, JSON.stringify(keep));
}

export async function forgetBooking(bookingId: string): Promise<void> {
  await remove(tokenKey(bookingId));
  await set(BOOKINGS, JSON.stringify((await listBookings()).filter((b) => b.id !== bookingId)));
}

async function readList<T extends { id: string }>(key: string): Promise<T[]> {
  const raw = await get(key);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((x) => x && typeof x.id === 'string') : [];
  } catch {
    return [];
  }
}

export const listOrders = () => readList<SavedOrder>(ORDERS);
export const getOrderToken = (orderId: string) => get(orderKey(orderId));

/** Remember an order and its token (newest first, the last few only). */
export async function saveOrder(order: SavedOrder, token: string): Promise<void> {
  await set(orderKey(order.id), token);
  const list = (await listOrders()).filter((o) => o.id !== order.id);
  for (const dropped of list.slice(MAX_ORDERS - 1)) await remove(orderKey(dropped.id));
  await set(ORDERS, JSON.stringify([order, ...list].slice(0, MAX_ORDERS)));
}

/** A fresh status from GET /orders/{id}. */
export async function updateOrder(order: Pick<SavedOrder, 'id'> & Partial<SavedOrder>): Promise<SavedOrder[]> {
  const list = (await listOrders()).map((o) => (o.id === order.id ? { ...o, ...order } : o));
  await set(ORDERS, JSON.stringify(list));
  return list;
}

export async function forgetOrder(orderId: string): Promise<void> {
  await remove(orderKey(orderId));
  await set(ORDERS, JSON.stringify((await listOrders()).filter((o) => o.id !== orderId)));
}
