// HTTP for the kit API client. On a phone, the simulator or the emulator the calls go through Capacitor's native HTTP
// (CapacitorHttp: URLSession / HttpURLConnection), not the web view's fetch: the kit's web app sends no CORS headers,
// and the app's own page (capacitor://localhost, https://localhost) may not call a plain-http address from the web view.
// In a desktop browser (npm run dev) it is the browser's fetch, through the Vite dev server's proxy.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { FetchLike } from './api';

/** A native answer's body as text: CapacitorHttp hands JSON over already parsed. */
export function bodyText(data: unknown): string {
  if (data === undefined || data === null) return '';
  return typeof data === 'string' ? data : JSON.stringify(data);
}

export const nativeFetch: FetchLike = async (url, init) => {
  const r = await CapacitorHttp.request({
    url,
    method: init.method,
    headers: init.headers,
    data: init.body !== undefined ? JSON.parse(init.body) : undefined,
    responseType: 'text',
    connectTimeout: init.timeoutMs,
    readTimeout: init.timeoutMs,
  });
  const text = bodyText(r.data);
  return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => text };
};

const browserFetch: FetchLike = (url, init) => globalThis.fetch(url, init);

/** The fetch the kit API client uses on this platform. */
export const platformFetch: FetchLike = (url, init) => (Capacitor.isNativePlatform() ? nativeFetch(url, init) : browserFetch(url, init));
