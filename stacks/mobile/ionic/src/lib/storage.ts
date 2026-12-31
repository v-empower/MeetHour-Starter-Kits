// What the app keeps on the device, in Capacitor Preferences (the app's own UserDefaults / SharedPreferences, private
// to the app; localStorage in a desktop browser):
//  - the host code, after a successful sign-in;
//  - each booking's private guest token (the only key to that booking), and a short list of recent bookings so the
//    home screen can offer "Your bookings" again (with the name and e-mail, to fill in the shop's order form);
//  - each order's private token (the only key to GET /orders/{id}) and a short list of recent orders with their status;
//  - the Settings screen's choices: the kit server's address and light / dark.
import { Preferences } from '@capacitor/preferences';

const HOST_CODE = 'kit.hostCode';
const BOOKINGS = 'kit.bookings';
const ORDERS = 'kit.orders';
const API_URL = 'kit.apiUrl';
const SCHEME = 'kit.scheme';
const tokenKey = (bookingId: string) => `kit.booking.${bookingId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
const orderKey = (orderId: string) => `kit.order.${orderId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
const MAX_SAVED = 5;
const MAX_ORDERS = 10;

export interface SavedBooking { id: string; title: string; startsAt: string; durationMin: number; name?: string; email?: string }
export interface SavedOrder {
  id: string; productName: string; quantity: number; amount: number; currency: string; status: 'unpaid' | 'paid';
  createdAt: string; buyerName?: string; buyerEmail?: string;
}
export type SchemeChoice = 'system' | 'light' | 'dark';

async function get(key: string): Promise<string | null> {
  try {
    return (await Preferences.get({ key })).value ?? null;
  } catch {
    return null;
  }
}

async function set(key: string, value: string): Promise<void> {
  try {
    await Preferences.set({ key, value });
  } catch {
    // Storage can refuse writes (a full disk); the app keeps working for this run.
  }
}

async function remove(key: string): Promise<void> {
  try {
    await Preferences.remove({ key });
  } catch {
    /* nothing to remove */
  }
}

export const getHostCode = () => get(HOST_CODE);
export const setHostCode = (code: string) => set(HOST_CODE, code);
export const clearHostCode = () => remove(HOST_CODE);

/** The kit server address chosen in Settings ('' = the one from kit.config.json). */
export const getApiUrl = async () => (await get(API_URL)) ?? '';
export const setApiUrl = (url: string) => (url.trim() ? set(API_URL, url.trim()) : remove(API_URL));

export async function getScheme(): Promise<SchemeChoice> {
  const v = await get(SCHEME);
  return v === 'light' || v === 'dark' ? v : 'system';
}
export const setScheme = (v: SchemeChoice) => (v === 'system' ? remove(SCHEME) : set(SCHEME, v));

export const getBookingToken = (bookingId: string) => get(tokenKey(bookingId));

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

export const listBookings = () => readList<SavedBooking>(BOOKINGS);

/** Remember a booking and its guest token (newest first, the last few only). */
export async function saveBooking(booking: SavedBooking, token: string): Promise<void> {
  await set(tokenKey(booking.id), token);
  const list = (await listBookings()).filter((b) => b.id !== booking.id);
  for (const dropped of list.slice(MAX_SAVED - 1)) await remove(tokenKey(dropped.id));
  await set(BOOKINGS, JSON.stringify([booking, ...list].slice(0, MAX_SAVED)));
}

export async function forgetBooking(bookingId: string): Promise<void> {
  await remove(tokenKey(bookingId));
  await set(BOOKINGS, JSON.stringify((await listBookings()).filter((b) => b.id !== bookingId)));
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
