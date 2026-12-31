// Host sign-in: the host code (HOST_ACCESS_CODE; "demo" in demo mode) in an httpOnly, SameSite=Lax cookie for the web
// pages, or the X-Host-Code header for the mobile app. The cookie holds a hash of the code, never the code.
import { env } from './kit';
import { hostAllowed, hostCookieValue } from './service';

export const HOST_COOKIE = 'kit_host';

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

/** Signed in: the host code header (mobile) or the host cookie (web). */
export function isHost(request: Request): boolean {
  return hostAllowed(request.headers.get('x-host-code'), readCookie(request, HOST_COOKIE));
}

function secure(request: Request): boolean {
  return new URL(request.url).protocol === 'https:' || env.publicUrl.startsWith('https://');
}

export function signInCookie(request: Request): string {
  return `${HOST_COOKIE}=${hostCookieValue()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 12}${secure(request) ? '; Secure' : ''}`;
}

export function signOutCookie(request: Request): string {
  return `${HOST_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure(request) ? '; Secure' : ''}`;
}
