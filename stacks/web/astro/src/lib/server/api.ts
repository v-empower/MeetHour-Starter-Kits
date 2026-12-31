// The kit API (contract/kit-api.md 1.1) over HTTP: one router for /api/kit/*, plus the two webhook receivers. Plain Web
// Request in, Response out, so the Astro endpoints in src/pages/api/ stay one line each and tests call these directly.
import * as look from './conference';
import { appName, catalog, env, mode, payments, theme, useCase } from './kit';
import { MeetHourError } from './meethour';
import * as kit from './service';
import { StripeError } from './stripe';

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

/** The kit's public address (KIT_PUBLIC_URL), else the request's own. */
function origin(url: URL): string {
  return env.publicUrl || url.origin;
}

async function body(req: Request): Promise<Record<string, any>> {
  const text = await req.text();
  if (!text.trim()) return {};
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    throw new kit.KitError('invalid', 'The request body is not valid JSON.', 422);
  }
}

function cookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

/** The host cookie: httpOnly, SameSite=Lax, Secure on HTTPS (or with an https:// KIT_PUBLIC_URL), 12 hours. */
function hostCookie(url: URL, value: string, maxAge: number): string {
  const secure = url.protocol === 'https:' || env.publicUrl.startsWith('https://');
  return `kit_host=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

// Host sign-in: 30 tries a minute per address.
const tries = new Map<string, { count: number; until: number }>();
function throttle(address: string) {
  const t = Date.now();
  const entry = tries.get(address);
  if (!entry || entry.until < t) tries.set(address, { count: 1, until: t + 60_000 });
  else if (++entry.count > 30) throw new kit.KitError('too_many', 'Too many tries. Wait a minute and try again.', 429);
  if (tries.size > 10_000) tries.clear();
}

/** The receiver the host's webhook test posts to: this server's own port (Docker maps another one outside). */
function ownReceiver(url: URL): string {
  const port = process.env.PORT;
  return port ? `http://127.0.0.1:${port}/api/webhooks/meethour` : `${url.origin}/api/webhooks/meethour`;
}

async function route(req: Request, path: string, clientAddress: () => string): Promise<Response> {
  const url = new URL(req.url);
  const parts = path.split('/').filter(Boolean);
  const r = `${req.method} /${parts.join('/')}`;
  const token = req.headers.get('x-booking-token') ?? url.searchParams.get('token');
  let m: RegExpMatchArray | null;
  const match = (re: RegExp) => (m = r.match(re));

  if (r === 'GET /health') return json({ ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version });
  if (r === 'GET /config') {
    const t = theme();
    return json({
      mode: mode(), appName: appName(), theme: { ...t, photoUrl: /^https?:\/\//.test(t.photo) ? t.photo : `${origin(url)}/${t.photo.replace(/^\/+/, '')}` },
      useCase: useCase(), brand: t.key === 'my-brand' ? { name: t.name, colors: t.colors, logo: t.logo ?? null } : null,
      conference: { domain: env.domain }, hostCodeHint: mode() === 'demo' ? env.hostCode : null, timezone: env.timezone, payments: payments(),
    });
  }
  if (r === 'GET /slots') return json(kit.slots(url.searchParams.get('date') ?? ''));
  if (r === 'GET /sessions') return json(kit.sessions());
  if (r === 'POST /bookings') return json(await kit.createBooking(await body(req)), 201);
  if (match(/^GET \/bookings\/([\w-]+)$/)) return json(await kit.getBooking(m![1], token));
  if (match(/^POST \/bookings\/([\w-]+)\/checkin$/)) return json(kit.checkin(m![1], token));
  if (match(/^POST \/bookings\/([\w-]+)\/join$/)) return json(await kit.join(m![1], token));
  if (match(/^POST \/bookings\/([\w-]+)\/pay$/)) return json(await kit.pay(m![1], token, await body(req), origin(url)));
  if (r === 'GET /products') return json(kit.products());
  if (r === 'POST /orders') return json(await kit.createOrder(await body(req), origin(url)), 201);
  if (match(/^GET \/orders\/([\w-]+)$/)) return json(await kit.getOrder(m![1], req.headers.get('x-order-token') ?? url.searchParams.get('order_token')));

  if (r === 'POST /host/login') {
    throttle(clientAddress());
    const { code } = await body(req);
    if (!kit.hostAllowed(String(code ?? ''), null)) throw new kit.KitError('host_auth', 'That host code is not right.', 401);
    return json({ ok: true }, 200, { 'Set-Cookie': hostCookie(url, kit.hostCookieValue(), 60 * 60 * 12) });
  }
  if (r === 'POST /host/logout') return json({ ok: true }, 200, { 'Set-Cookie': hostCookie(url, '', 0) });
  if (parts[0] === 'host') {
    if (!kit.hostAllowed(req.headers.get('x-host-code'), cookie(req, 'kit_host'))) throw new kit.KitError('host_auth', 'Sign in with the host code.', 401);
    if (r === 'GET /host/overview') return json(kit.overview());
    if (r === 'POST /host/sessions') return json(await kit.createSession(await body(req)), 201);
    if (match(/^POST \/host\/bookings\/([\w-]+)\/admit$/)) return json(kit.admit(m![1]));
    if (match(/^POST \/host\/sessions\/([\w-]+)\/join$/)) return json(await kit.hostJoin(m![1], (await body(req)).name));
    if (match(/^POST \/host\/sessions\/([\w-]+)\/observe$/)) return json(await kit.observe(m![1], (await body(req)).name));
    if (r === 'GET /host/contacts') return json(await kit.hostContacts());
    if (r === 'GET /host/recordings') return json(await kit.hostRecordings());
    if (r === 'POST /host/webhook-test') return json(await kit.webhookTest(ownReceiver(url)));
    if (r === 'GET /host/conference') return json({ settings: look.settings(), ...catalog().conference, mode: mode() });
    if (r === 'POST /host/conference') return json({ settings: look.saveHostChoice(await body(req)) });
    if (r === 'POST /host/conference/reset') return json({ settings: look.resetHostChoice() });
  }
  return json({ error: 'not_found', message: 'No such kit API route.' }, 404);
}

/** Every error as the contract's { error, message }. */
function failure(e: unknown): Response {
  if (e instanceof kit.KitError) return json({ error: e.code, message: e.message, ...e.extra }, e.status);
  if (e instanceof MeetHourError) {
    const live = mode() === 'live';
    if (live && e.planMissing) {
      const plan = String(useCase().plan || 'developer');
      return json({ error: 'plan_required', plan, message: `This needs the Meet Hour ${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan.` }, 402);
    }
    return live ? json({ error: 'meethour', message: e.message, code: e.code ?? null }, 502) : json({ error: 'demo_unavailable', message: e.message, code: e.code ?? null }, 503);
  }
  if (e instanceof StripeError) return json({ error: 'payment_provider', message: e.message }, 502);
  console.error(e);
  return json({ error: 'server', message: 'Something went wrong. Please try again.' }, 500);
}

/** /api/kit/<path>: the public and host endpoints. clientAddress: the caller's address (host sign-in tries are counted per address). */
export async function handleKitApi(req: Request, path: string, clientAddress: () => string = () => 'local'): Promise<Response> {
  try {
    return await route(req, path, clientAddress);
  } catch (e) {
    return failure(e);
  }
}

/** POST /api/webhooks/meethour: X-Signature checked on the raw body before anything is stored. */
export async function handleMeetHourWebhook(req: Request): Promise<Response> {
  try {
    return json(kit.receiveWebhook(await req.text(), req.headers.get('x-signature')));
  } catch (e) {
    return failure(e);
  }
}

/** POST /api/webhooks/stripe: Stripe-Signature checked on the raw body before anything changes. */
export async function handleStripeWebhook(req: Request): Promise<Response> {
  try {
    return json(kit.receiveStripeWebhook(await req.text(), req.headers.get('stripe-signature')));
  } catch (e) {
    return failure(e);
  }
}

/** Anything else under /api: JSON, not the 404 page. */
export function apiNotFound(): Response {
  return json({ error: 'not_found', message: 'No such kit API route.' }, 404);
}
