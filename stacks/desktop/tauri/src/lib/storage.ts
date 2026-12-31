// What the app keeps on this computer (the window's local storage, in the app's own data folder):
//  - the host code, after a successful sign-in;
//  - each booking's private guest token (the only key to that booking), and a short list of recent bookings so the
//    home screen can offer "Your bookings" again (with the name and e-mail, to fill in the shop's order form);
//  - each order's private token (the only key to GET /orders/{id}) and a short list of recent orders with their status;
//  - the light / dark choice.
// The same names and shapes as the mobile kits' storage (src/storage.ts there, on the system keychain).

const HOST_CODE = 'kit.hostCode';
const BOOKINGS = 'kit.bookings';
const ORDERS = 'kit.orders';
const SCHEME = 'kit-scheme';
const tokenKey = (bookingId: string) => `kit.booking.${bookingId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
const orderKey = (orderId: string) => `kit.order.${orderId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
export const MAX_SAVED = 5;
export const MAX_ORDERS = 10;

export interface SavedBooking { id: string; title: string; startsAt: string; durationMin: number; name?: string; email?: string }
export interface SavedOrder {
  id: string; productName: string; quantity: number; amount: number; currency: string; status: 'unpaid' | 'paid';
  createdAt: string; buyerName?: string; buyerEmail?: string;
}

function get(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function set(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage full or off: the app keeps working for this run */ }
}
function remove(key: string): void {
  try { localStorage.removeItem(key); } catch { /* nothing to remove */ }
}

function readList<T extends { id: string }>(key: string): T[] {
  const raw = get(key);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((x) => x && typeof x.id === 'string') : [];
  } catch {
    return [];
  }
}

export const getHostCode = (): string | null => get(HOST_CODE);
export const setHostCode = (code: string): void => set(HOST_CODE, code);
export const clearHostCode = (): void => remove(HOST_CODE);

export const getBookingToken = (bookingId: string): string | null => get(tokenKey(bookingId));
export const listBookings = (): SavedBooking[] => readList<SavedBooking>(BOOKINGS);

/** Remember a booking and its guest token (newest first, the last few only). */
export function saveBooking(booking: SavedBooking, token: string): void {
  set(tokenKey(booking.id), token);
  const list = listBookings().filter((b) => b.id !== booking.id);
  for (const dropped of list.slice(MAX_SAVED - 1)) remove(tokenKey(dropped.id));
  set(BOOKINGS, JSON.stringify([booking, ...list].slice(0, MAX_SAVED)));
}

export function forgetBooking(bookingId: string): void {
  remove(tokenKey(bookingId));
  set(BOOKINGS, JSON.stringify(listBookings().filter((b) => b.id !== bookingId)));
}

export const listOrders = (): SavedOrder[] => readList<SavedOrder>(ORDERS);
export const getOrderToken = (orderId: string): string | null => get(orderKey(orderId));

/** Remember an order and its token (newest first, the last few only). */
export function saveOrder(order: SavedOrder, token: string): void {
  set(orderKey(order.id), token);
  const list = listOrders().filter((o) => o.id !== order.id);
  for (const dropped of list.slice(MAX_ORDERS - 1)) remove(orderKey(dropped.id));
  set(ORDERS, JSON.stringify([order, ...list].slice(0, MAX_ORDERS)));
}

/** A fresh status from GET /orders/{id}. */
export function updateOrder(order: Pick<SavedOrder, 'id'> & Partial<SavedOrder>): SavedOrder[] {
  const list = listOrders().map((o) => (o.id === order.id ? { ...o, ...order } : o));
  set(ORDERS, JSON.stringify(list));
  return list;
}

export function forgetOrder(orderId: string): void {
  remove(orderKey(orderId));
  set(ORDERS, JSON.stringify(listOrders().filter((o) => o.id !== orderId)));
}

export type SchemeChoice = 'system' | 'light' | 'dark';
export function getScheme(): SchemeChoice {
  const v = get(SCHEME);
  return v === 'light' || v === 'dark' ? v : 'system';
}
export function setScheme(choice: SchemeChoice): void {
  if (choice === 'system') remove(SCHEME);
  else set(SCHEME, choice);
}
