// Browser helpers for the kit API (the pages call the same /api/kit routes as the mobile app).
export type ApiError = Error & { code?: string; status?: number; body?: Record<string, unknown> };

/** Call the kit API; a failed answer throws an Error with code (the API's "error"), status and body. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(init.headers ?? {}) },
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.message || `Request failed (${res.status})`), { code: json.error, status: res.status, body: json }) as ApiError;
  return json as T;
}

export function rememberBooking(id: string, token: string) {
  try { localStorage.setItem(`kit-booking-${id}`, token); } catch { /* private mode */ }
}

/** The guest's private booking token: from the link (?t=), else the one this device kept. */
export function bookingToken(id: string, fromUrl: string | null): string {
  if (fromUrl) { rememberBooking(id, fromUrl); return fromUrl; }
  try { return localStorage.getItem(`kit-booking-${id}`) ?? ''; } catch { return ''; }
}

export function param(name: string): string | null {
  return typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name);
}
