// What the app keeps on the device, in the system keychain / keystore (react-native-keychain):
//  - the host code, after a successful sign-in;
//  - each booking's private guest token (the only key to that booking), and a short list of recent bookings so the
//    home screen can offer "Your bookings" again.
import * as Keychain from 'react-native-keychain';

const HOST_CODE = 'kit.hostCode';
const BOOKINGS = 'kit.bookings';
const tokenKey = (bookingId: string) => `kit.booking.${bookingId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
const MAX_SAVED = 5;

export interface SavedBooking { id: string; title: string; startsAt: string; durationMin: number }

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
