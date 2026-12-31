// The theme photo, served by the kit's web app (http://<kit server>/themes/<key>.jpg). On a phone, the simulator or the
// emulator it is fetched with native HTTP (like the API calls) and shown from memory (a blob: URL): the Android web
// view does not load a plain-http image into the app's https://localhost page. In a desktop browser the URL is used as
// it is.
import { CapacitorHttp } from '@capacitor/core';
import { isNative } from './native';

const header = (headers: Record<string, string> | undefined, name: string) =>
  Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];

/** A blob: URL for an image from base64 data (what native HTTP answers for responseType "blob"). */
export function imageUrlFromBase64(data: string, type = 'image/jpeg'): string {
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type }));
}

/** The photo as a URL the web view shows, or null when it cannot be loaded (the hero keeps the theme's gradient). */
export async function loadPhoto(url: string | null): Promise<string | null> {
  if (!url) return null;
  if (!isNative()) return url;
  try {
    const r = await CapacitorHttp.request({ url, method: 'GET', responseType: 'blob', connectTimeout: 10000, readTimeout: 15000 });
    if (r.status < 200 || r.status >= 300 || typeof r.data !== 'string' || !r.data) return null;
    const type = header(r.headers, 'content-type') ?? 'image/jpeg';
    return type.startsWith('image/') ? imageUrlFromBase64(r.data, type) : null;
  } catch {
    return null;
  }
}
