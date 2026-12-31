// The kit API (contract/kit-api.md): one router for /api/kit/*, plus the Meet Hour and Stripe webhook receivers. The
// Vue pages and the mobile apps both call it. Bodies arrive raw (express.raw in server/app.ts): JSON is parsed here,
// and the webhooks check their signatures on the exact bytes received.
import type { Request, Response } from 'express';
import { appName, catalog, env, mode, payments, theme, useCase } from './lib/kit';
import { MeetHourError } from './lib/meethour';
import { StripeError } from './lib/stripe';
import * as kit from './lib/service';
import * as look from './lib/conference';

const HOST_COOKIE = 'kit_host';

const json = (res: Response, data: unknown, status = 200) => res.status(status).set('Cache-Control', 'no-store').json(data);

/** The kit's public address: KIT_PUBLIC_URL, else the address of the request (phones and emulators reach it by their own address). */
function origin(req: Request): string {
  return env.publicUrl || `${req.protocol}://${req.get('host')}`;
}

function body(req: Request): Record<string, any> {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return {};
  try {
    const value = JSON.parse(req.body.toString('utf8'));
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

export function cookie(req: Request, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      const value = part.slice(i + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

const query = (req: Request, name: string): string | null => (typeof req.query[name] === 'string' ? (req.query[name] as string) : null);

function requireHost(req: Request) {
  if (!kit.hostAllowed(req.get('x-host-code'), cookie(req, HOST_COOKIE))) throw new kit.KitError('host_auth', 'Sign in with the host code.', 401);
}

async function handle(req: Request, res: Response): Promise<unknown> {
  const route = `${req.method} ${req.path}`;
  const token = req.get('x-booking-token') ?? query(req, 'token');
  const m = (re: RegExp) => route.match(re);
  let match: RegExpMatchArray | null;

  if (route === 'GET /health') return json(res, { ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version });
  if (route === 'GET /config') {
    const t = theme();
    const photoUrl = /^https?:\/\//.test(t.photo) ? t.photo : `${origin(req)}/${t.photo.replace(/^\//, '')}`;
    return json(res, {
      mode: mode(), appName: appName(), theme: { ...t, photoUrl }, useCase: useCase(),
      brand: t.key === 'my-brand' ? { name: t.name, colors: t.colors, logo: t.logo ?? null } : null,
      conference: { domain: env.domain }, hostCodeHint: mode() === 'demo' ? env.hostCode : null, timezone: env.timezone, payments: payments(),
    });
  }
  if (route === 'GET /slots') return json(res, kit.slots(query(req, 'date') ?? ''));
  if (route === 'GET /sessions') return json(res, kit.sessions());
  if (route === 'POST /bookings') return json(res, await kit.createBooking(body(req)), 201);
  if ((match = m(/^GET \/bookings\/([\w-]+)$/))) return json(res, await kit.getBooking(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/checkin$/))) return json(res, kit.checkin(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/join$/))) return json(res, await kit.join(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/pay$/))) return json(res, await kit.pay(match[1], token, body(req), origin(req)));
  if (route === 'GET /products') return json(res, kit.products());
  if (route === 'POST /orders') return json(res, await kit.createOrder(body(req), origin(req)), 201);
  if ((match = m(/^GET \/orders\/([\w-]+)$/))) return json(res, await kit.getOrder(match[1], req.get('x-order-token') ?? query(req, 'order_token')));

  if (route === 'POST /host/login') {
    const { code } = body(req);
    if (!kit.hostAllowed(String(code ?? ''), null)) throw new kit.KitError('host_auth', 'That host code is not right.', 401);
    res.cookie(HOST_COOKIE, kit.hostCookieValue(), { httpOnly: true, sameSite: 'lax', path: '/', secure: req.secure, maxAge: 12 * 60 * 60 * 1000 });
    return json(res, { ok: true });
  }
  if (route === 'POST /host/logout') {
    res.clearCookie(HOST_COOKIE, { path: '/' });
    return json(res, { ok: true });
  }
  if (req.path.startsWith('/host/')) {
    requireHost(req);
    if (route === 'GET /host/overview') return json(res, kit.overview());
    if (route === 'POST /host/sessions') return json(res, await kit.createSession(body(req)), 201);
    if ((match = m(/^POST \/host\/bookings\/([\w-]+)\/admit$/))) return json(res, kit.admit(match[1]));
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/join$/))) return json(res, await kit.hostJoin(match[1], body(req).name));
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/observe$/))) return json(res, await kit.observe(match[1], body(req).name));
    if (route === 'GET /host/contacts') return json(res, await kit.hostContacts());
    if (route === 'GET /host/recordings') return json(res, await kit.hostRecordings());
    // The kit's own receiver at the address this server listens on, not the Host header (user input, and a Docker
    // port mapping would point it elsewhere).
    if (route === 'POST /host/webhook-test') return json(res, await kit.webhookTest(`http://127.0.0.1:${req.socket.localPort}/api/webhooks/meethour`));
    if (route === 'GET /host/conference') return json(res, { settings: look.settings(), ...catalog().conference, mode: mode() });
    if (route === 'POST /host/conference') return json(res, { settings: look.saveHostChoice(body(req)) });
    if (route === 'POST /host/conference/reset') return json(res, { settings: look.resetHostChoice() });
  }
  return json(res, { error: 'not_found', message: 'No such kit API route.' }, 404);
}

/** Express handler for /api/kit/*: kit errors as { error, message }, Meet Hour errors as demo_unavailable / meethour. */
export async function kitApi(req: Request, res: Response): Promise<void> {
  try {
    await handle(req, res);
  } catch (e) {
    if (e instanceof kit.KitError) {
      json(res, { error: e.code, message: e.message, ...e.extra }, e.status);
    } else if (e instanceof MeetHourError && e.planMissing && mode() === 'live') {
      // The Meet Hour plan lacks a feature this use case needs (webinars, ghost mode ...).
      const plan = useCase().plan;
      json(res, { error: 'plan_required', plan, message: `This needs the Meet Hour ${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan.` }, 402);
    } else if (e instanceof StripeError) {
      json(res, { error: 'payment_provider', message: e.message }, 502);
    } else if (e instanceof MeetHourError) {
      const demo = mode() === 'demo';
      json(res, { error: demo ? 'demo_unavailable' : 'meethour', message: e.message, code: e.code ?? null }, demo ? 503 : 502);
    } else {
      console.error(e);
      json(res, { error: 'server', message: 'Something went wrong. Please try again.' }, 500);
    }
  }
}

const rawBody = (req: Request): Buffer => (Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));

/**
 * Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
 * (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored.
 */
export function meetHourWebhook(req: Request, res: Response): void {
  try {
    res.json(kit.receiveWebhook(rawBody(req), req.get('x-signature')));
  } catch (e) {
    if (!(e instanceof kit.KitError)) throw e;
    res.status(e.status).json({ error: e.code, message: e.message });
  }
}

/** Stripe webhooks: checkout.session.completed marks the booking or order paid (Stripe-Signature checked first). */
export function stripeWebhook(req: Request, res: Response): void {
  try {
    res.json(kit.receiveStripeWebhook(rawBody(req), req.get('stripe-signature')));
  } catch (e) {
    if (!(e instanceof kit.KitError)) throw e;
    res.status(e.status).json({ error: e.code, message: e.message });
  }
}
