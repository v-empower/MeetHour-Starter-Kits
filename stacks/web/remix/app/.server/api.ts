// The kit API (contract/kit-api.md 1.1): one handler for /api/kit/* (the resource route app/routes/api.kit.ts) and the
// two webhook receivers. The web pages and the mobile app both call it. JSON in and out; errors are { error, message }.
import { appName, catalog, env, mode, payments, theme, useCase } from './kit';
import { MeetHourError } from './meethour';
import * as kit from './service';
import * as look from './conference';
import { StripeError } from './stripe';
import { isHost, signInCookie, signOutCookie } from './host';

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

/** The kit's address for links that leave it (Stripe return pages, the theme photo): KIT_PUBLIC_URL, else the request's. */
export function origin(request: Request): string {
  return env.publicUrl || new URL(request.url).origin;
}

async function body(request: Request): Promise<Record<string, any>> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function requireHost(request: Request) {
  if (!isHost(request)) throw new kit.KitError('host_auth', 'Sign in with the host code.', 401);
}

/** GET /api/kit/config: what the mobile apps (and anyone else) need to look like this kit. */
export function config(request: Request) {
  const t = theme();
  return {
    mode: mode(), appName: appName(), theme: { ...t, photoUrl: /^https?:\/\//.test(t.photo) ? t.photo : `${origin(request)}/${t.photo.replace(/^\//, '')}` }, useCase: useCase(),
    brand: t.key === 'my-brand' ? { name: t.name, colors: t.colors, logo: t.logo ?? null } : null,
    conference: { domain: env.domain }, hostCodeHint: mode() === 'demo' ? env.hostCode : null, timezone: env.timezone,
    payments: payments(),
  };
}

async function route(request: Request, path: string): Promise<Response> {
  const url = new URL(request.url);
  const r = `${request.method} /${path.replace(/^\/+|\/+$/g, '')}`;
  const token = request.headers.get('x-booking-token') ?? url.searchParams.get('token');
  let m: RegExpMatchArray | null;

  if (r === 'GET /health') return json({ ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version });
  if (r === 'GET /config') return json(config(request));
  if (r === 'GET /slots') return json(kit.slots(url.searchParams.get('date') ?? ''));
  if (r === 'GET /sessions') return json(kit.sessions());
  if (r === 'POST /bookings') return json(await kit.createBooking(await body(request)), 201);
  if ((m = r.match(/^GET \/bookings\/([\w-]+)$/))) return json(await kit.getBooking(m[1], token));
  if ((m = r.match(/^POST \/bookings\/([\w-]+)\/checkin$/))) return json(kit.checkin(m[1], token));
  if ((m = r.match(/^POST \/bookings\/([\w-]+)\/join$/))) return json(await kit.join(m[1], token));
  if ((m = r.match(/^POST \/bookings\/([\w-]+)\/pay$/))) return json(await kit.pay(m[1], token, await body(request), origin(request)));
  if (r === 'GET /products') return json(kit.products());
  if (r === 'POST /orders') return json(await kit.createOrder(await body(request), origin(request)), 201);
  if ((m = r.match(/^GET \/orders\/([\w-]+)$/))) return json(await kit.getOrder(m[1], request.headers.get('x-order-token') ?? url.searchParams.get('order_token')));

  if (r === 'POST /host/login') {
    const { code } = await body(request);
    if (!kit.hostAllowed(String(code ?? ''), null)) throw new kit.KitError('host_auth', 'That host code is not right.', 401);
    return json({ ok: true }, 200, { 'Set-Cookie': signInCookie(request) });
  }
  if (r === 'POST /host/logout') return json({ ok: true }, 200, { 'Set-Cookie': signOutCookie(request) });
  if (path.startsWith('host/') || path === 'host') {
    requireHost(request);
    if (r === 'GET /host/overview') return json(kit.overview());
    if (r === 'POST /host/sessions') return json(await kit.createSession(await body(request)), 201);
    if ((m = r.match(/^POST \/host\/bookings\/([\w-]+)\/admit$/))) return json(kit.admit(m[1]));
    if ((m = r.match(/^POST \/host\/sessions\/([\w-]+)\/join$/))) return json(await kit.hostJoin(m[1], (await body(request)).name));
    if ((m = r.match(/^POST \/host\/sessions\/([\w-]+)\/observe$/))) return json(await kit.observe(m[1], (await body(request)).name));
    if (r === 'GET /host/contacts') return json(await kit.hostContacts());
    if (r === 'GET /host/recordings') return json(await kit.hostRecordings());
    if (r === 'POST /host/webhook-test') return json(await kit.webhookTest());
    if (r === 'GET /host/conference') return json({ settings: look.settings(), ...catalog().conference, mode: mode() });
    if (r === 'POST /host/conference') return json({ settings: look.saveHostChoice(await body(request)) });
    if (r === 'POST /host/conference/reset') return json({ settings: look.resetHostChoice() });
  }
  return json({ error: 'not_found', message: 'No such kit API route.' }, 404);
}

/** An error as the contract's { error, message } and its HTTP status (Meet Hour, Stripe and plan errors included). */
export function problem(e: unknown): { status: number; body: { error: string; message: string } & Record<string, unknown> } {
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

export function errorResponse(e: unknown): Response {
  const p = problem(e);
  return json(p.body, p.status);
}

/** /api/kit/<path> */
export async function handleKitApi(request: Request, path: string): Promise<Response> {
  try {
    return await route(request, path);
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST /api/webhooks/meethour: X-Signature (HMAC-SHA256 of the raw body) is checked before anything is stored. */
export async function meethourWebhook(request: Request): Promise<Response> {
  const raw = await request.text();
  try {
    return json(kit.receiveWebhook(raw, request.headers.get('x-signature')));
  } catch (e) {
    return errorResponse(e);
  }
}

/** POST /api/webhooks/stripe: Stripe-Signature (STRIPE_WEBHOOK_SECRET, 300 s) is checked before anything changes. */
export async function stripeWebhook(request: Request): Promise<Response> {
  const raw = await request.text();
  try {
    return json(kit.receiveStripeWebhook(raw, request.headers.get('stripe-signature')));
  } catch (e) {
    return errorResponse(e);
  }
}
