// The page data the server wrote into index.html (theme, the use case's texts and flow, time zone ...), and the
// browser helpers for the kit API.
import { inject, type InjectionKey } from 'vue';
import type { PageData } from '../shared/page-data';

export type { PageData };

export const KIT: InjectionKey<PageData> = Symbol('kit');

/** The page data (provided once in main.ts). */
export function useKit(): PageData {
  const kit = inject(KIT);
  if (!kit) throw new Error('The kit page data is missing.');
  return kit;
}

/** Reads <script type="application/json" id="kit-data"> (server/pages.ts). */
export function readPageData(doc: Document = document): PageData {
  return JSON.parse(doc.getElementById('kit-data')?.textContent || '{}') as PageData;
}

/** What the Meet Hour embed needs (the kit API's join answer). */
export interface Join {
  domain: string; meetingId: string; jwt: string; passcode: string; apiKey: string; displayName: string;
  role: 'host' | 'guest' | 'observer'; demo: boolean; expiresAt?: string; apiBase: string; scriptUrl: string;
  conference?: { toolbar: string[]; config: Record<string, unknown>; featureFlags: Record<string, boolean> };
  observerVisible?: boolean;
}

export interface ApiError extends Error { code?: string; status?: number; body?: Record<string, unknown> }

/** Call the kit API; a failed answer throws an Error with code (the API's "error"), status and body. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) }, credentials: 'same-origin', cache: 'no-store' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.message || `Request failed (${res.status})`), { code: json.error, status: res.status, body: json }) as ApiError;
  return json as T;
}

export function rememberBooking(id: string, token: string) {
  try { localStorage.setItem(`kit-booking-${id}`, token); } catch { /* private mode */ }
}

/** The guest's private booking token: from the link (?t=), else the one this device kept. */
export function bookingToken(id: string, fromUrl: unknown): string {
  if (typeof fromUrl === 'string' && fromUrl) { rememberBooking(id, fromUrl); return fromUrl; }
  try { return localStorage.getItem(`kit-booking-${id}`) ?? ''; } catch { return ''; }
}
