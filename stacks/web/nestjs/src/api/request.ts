// Small helpers for reading a request: the kit's own address, cookies, the booking token, the JSON body.
import type { Request } from 'express';

/** KIT_PUBLIC_URL, else the address the request came in on (phones and emulators reach the kit by their own address). */
export function origin(req: Request, publicUrl: string): string {
  return publicUrl || `${req.protocol}://${req.get('host') ?? 'localhost'}`;
}

/** One cookie of the request (no cookie-parser needed for the one cookie the kit uses). */
export function cookie(req: Request, name: string): string | null {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) {
      try { return decodeURIComponent(v.join('=')); } catch { return v.join('='); }
    }
  }
  return null;
}

/** The guest's booking token: X-Booking-Token, or ?token= for links. */
export function bookingToken(req: Request): string | null {
  const t = req.get('x-booking-token') ?? (typeof req.query.token === 'string' ? req.query.token : '');
  return t ? t : null;
}

/** The JSON body as an object; anything that is not a JSON object counts as {}. */
export function body(req: Request): Record<string, unknown> {
  const b = req.body;
  return b && typeof b === 'object' && !Array.isArray(b) && !Buffer.isBuffer(b) ? (b as Record<string, unknown>) : {};
}
