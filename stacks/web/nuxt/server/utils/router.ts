// The kit API (contract/kit-api.md 1.1): one router for /api/kit/*, used by server/api/kit/[...path].ts. Web pages and
// the mobile app both call it. It knows nothing about Nitro or h3 (a request in, an answer out), so the tests call it
// directly.
import { appName, catalog, env, mode, payments, theme, useCase } from './kit';
import { MeetHourError } from './meethour';
import * as kit from './service';
import * as look from './conference';
import { StripeError } from './stripe';
import type { ConfigAnswer } from '../../shared/types/kit';

export interface KitRequest {
  method: string;
  /** The path after /api/kit, e.g. "/bookings/b_1/join". */
  path: string;
  query: URLSearchParams;
  /** Lower-case header names. */
  headers: Record<string, string | undefined>;
  cookies: Record<string, string | undefined>;
  body: Record<string, any>;
  /** The kit's address for links (KIT_PUBLIC_URL, else the request's own origin). */
  origin: string;
  /** This server at its own listening port (the test webhook posts there). */
  selfUrl: string;
  secure: boolean;
}

export interface CookieChange { name: string; value: string; maxAge: number; httpOnly: true; sameSite: 'lax'; path: '/'; secure: boolean }

export interface KitAnswer { status: number; body: unknown; cookies?: CookieChange[] }

export const HOST_COOKIE = 'kit_host';

/** GET /api/kit/config: theme (with photoUrl), use case, payments ... what the pages and the mobile apps start from. */
export function configAnswer(origin: string): ConfigAnswer {
  const t = theme();
  return {
    mode: mode(), appName: appName(), theme: { ...t, photoUrl: `${origin}/${t.photo}` }, useCase: useCase(),
    // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
    brand: t.key === 'my-brand' ? { name: t.name, logo: t.logo ?? null, colors: t.colors } : null,
    conference: { domain: env.domain }, hostCodeHint: mode() === 'demo' ? env.hostCode : null, timezone: env.timezone,
    payments: payments(),
  };
}

function hostCookie(req: KitRequest, value: string, maxAge: number): CookieChange {
  return { name: HOST_COOKIE, value, maxAge, httpOnly: true, sameSite: 'lax', path: '/', secure: req.secure };
}

function requireHost(req: KitRequest) {
  if (!kit.hostAllowed(req.headers['x-host-code'], req.cookies[HOST_COOKIE])) {
    throw new kit.KitError('host_auth', 'Sign in with the host code.', 401);
  }
}

async function route(req: KitRequest): Promise<KitAnswer> {
  const path = req.path.replace(/\/+$/, '') || '/';
  const r = `${req.method.toUpperCase()} ${path}`;
  const token = req.headers['x-booking-token'] ?? req.query.get('token');
  const ok = (body: unknown, status = 200): KitAnswer => ({ status, body });
  const m = (re: RegExp) => r.match(re);
  let match: RegExpMatchArray | null;

  if (r === 'GET /health') return ok({ ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version });
  if (r === 'GET /config') return ok(configAnswer(req.origin));
  if (r === 'GET /slots') return ok(kit.slots(req.query.get('date') ?? ''));
  if (r === 'GET /sessions') return ok(kit.sessions());
  if (r === 'POST /bookings') return ok(await kit.createBooking(req.body), 201);
  if ((match = m(/^GET \/bookings\/([\w-]+)$/))) return ok(await kit.getBooking(match[1]!, token ?? null));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/pay$/))) return ok(await kit.pay(match[1]!, token ?? null, req.body, req.origin));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/checkin$/))) return ok(kit.checkin(match[1]!, token ?? null));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/join$/))) return ok(await kit.join(match[1]!, token ?? null));
  if (r === 'GET /products') return ok(kit.products());
  if (r === 'POST /orders') return ok(await kit.createOrder(req.body, req.origin), 201);
  if ((match = m(/^GET \/orders\/([\w-]+)$/))) return ok(await kit.getOrder(match[1]!, req.headers['x-order-token'] ?? req.query.get('order_token')));

  if (r === 'POST /host/login') {
    if (!kit.hostAllowed(String(req.body.code ?? ''), null)) throw new kit.KitError('host_auth', 'That host code is not right.', 401);
    return { status: 200, body: { ok: true }, cookies: [hostCookie(req, kit.hostCookieValue(), 60 * 60 * 12)] };
  }
  if (r === 'POST /host/logout') return { status: 200, body: { ok: true }, cookies: [hostCookie(req, '', 0)] };
  if (path.startsWith('/host/')) {
    requireHost(req);
    if (r === 'GET /host/overview') return ok(kit.overview());
    if (r === 'POST /host/sessions') return ok(await kit.createSession(req.body), 201);
    if ((match = m(/^POST \/host\/bookings\/([\w-]+)\/admit$/))) return ok(kit.admit(match[1]!));
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/join$/))) return ok(await kit.hostJoin(match[1]!, req.body.name));
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/observe$/))) return ok(await kit.observe(match[1]!, req.body.name));
    if (r === 'GET /host/contacts') return ok(await kit.hostContacts());
    if (r === 'GET /host/recordings') return ok(await kit.hostRecordings());
    if (r === 'POST /host/webhook-test') return ok(await kit.webhookTest(req.selfUrl));
    if (r === 'GET /host/conference') return ok({ settings: look.settings(), ...catalog().conference, mode: mode() });
    if (r === 'POST /host/conference') return ok({ settings: look.saveHostChoice(req.body) });
    if (r === 'POST /host/conference/reset') return ok({ settings: look.resetHostChoice() });
  }
  return ok({ error: 'not_found', message: 'No such kit API route.' }, 404);
}

/** Answer a kit API request: the route's JSON, or the contract's { error, message } with its HTTP status. */
export async function handleKit(req: KitRequest): Promise<KitAnswer> {
  try {
    return await route(req);
  } catch (e) {
    if (e instanceof kit.KitError) return { status: e.status, body: { error: e.code, message: e.message, ...e.extra } };
    if (e instanceof MeetHourError && e.planMissing && mode() === 'live') {
      const plan = useCase().plan;
      return { status: 402, body: { error: 'plan_required', plan, message: `This needs the Meet Hour ${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan.` } };
    }
    if (e instanceof StripeError) return { status: 502, body: { error: 'payment_provider', message: e.message } };
    if (e instanceof MeetHourError) {
      const demo = mode() === 'demo';
      return { status: demo ? 503 : 502, body: { error: demo ? 'demo_unavailable' : 'meethour', message: e.message, code: e.code ?? null } };
    }
    console.error(e);
    return { status: 500, body: { error: 'server', message: 'Something went wrong. Please try again.' } };
  }
}
