// The kit API (contract/kit-api.md 1.1): one rest route for /api/kit/*. The web pages and the mobile app both call it.
import { json as answer, type RequestEvent, type RequestHandler } from '@sveltejs/kit';
import { appName, catalog, env, mode, payments, theme, useCase } from '$lib/server/kit';
import { MeetHourError } from '$lib/server/meethour';
import * as kit from '$lib/server/service';
import * as look from '$lib/server/conference';
import { StripeError } from '$lib/server/stripe';

const json = (data: unknown, status = 200) => answer(data, { status, headers: { 'Cache-Control': 'no-store' } });

/** The kit's public address: KIT_PUBLIC_URL, else the address the request came to. */
const origin = (event: RequestEvent) => env.publicUrl || event.url.origin;

async function body(event: RequestEvent): Promise<Record<string, any>> {
  try {
    const parsed = await event.request.json();
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function requireHost(event: RequestEvent) {
  if (!kit.hostAllowed(event.request.headers.get('x-host-code'), event.cookies.get('kit_host'))) {
    throw new kit.KitError('host_auth', 'Sign in with the host code.', 401);
  }
}

async function route(event: RequestEvent): Promise<Response> {
  const { request, url, cookies } = event;
  const path = (event.params.path ?? '').split('/').filter(Boolean);
  const r = `${request.method} /${path.join('/')}`;
  const token = request.headers.get('x-booking-token') ?? url.searchParams.get('token');
  const m = (re: RegExp) => r.match(re);
  let match: RegExpMatchArray | null;

  if (r === 'GET /health') return json({ ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version });
  if (r === 'GET /config') {
    const t = theme();
    return json({
      mode: mode(), appName: appName(), theme: { ...t, photoUrl: `${origin(event)}/${t.photo}` }, useCase: useCase(),
      brand: t.key === 'my-brand' ? { name: t.name, colors: t.colors, logo: t.logo ?? null } : null,
      conference: { domain: env.domain }, hostCodeHint: mode() === 'demo' ? env.hostCode : null, timezone: env.timezone,
      payments: payments(),
    });
  }
  if (r === 'GET /slots') return json(kit.slots(url.searchParams.get('date') ?? ''));
  if (r === 'GET /sessions') return json(kit.sessions());
  if (r === 'POST /bookings') return json(await kit.createBooking(await body(event)), 201);
  if ((match = m(/^GET \/bookings\/([\w-]+)$/))) return json(await kit.getBooking(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/checkin$/))) return json(kit.checkin(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/join$/))) return json(await kit.join(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/pay$/))) return json(await kit.pay(match[1], token, await body(event), origin(event)));
  if (r === 'GET /products') return json(kit.products());
  if (r === 'POST /orders') return json(await kit.createOrder(await body(event), origin(event)), 201);
  if ((match = m(/^GET \/orders\/([\w-]+)$/))) return json(await kit.getOrder(match[1], request.headers.get('x-order-token') ?? url.searchParams.get('order_token')));

  if (r === 'POST /host/login') {
    const { code } = await body(event);
    if (!kit.hostAllowed(String(code ?? ''), null)) throw new kit.KitError('host_auth', 'That host code is not right.', 401);
    cookies.set('kit_host', kit.hostCookieValue(), { path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: 60 * 60 * 12 });
    return json({ ok: true });
  }
  if (r === 'POST /host/logout') {
    cookies.delete('kit_host', { path: '/', secure: url.protocol === 'https:' });
    return json({ ok: true });
  }
  if (path[0] === 'host') {
    requireHost(event);
    if (r === 'GET /host/overview') return json(kit.overview());
    if (r === 'POST /host/sessions') return json(await kit.createSession(await body(event)), 201);
    if ((match = m(/^POST \/host\/bookings\/([\w-]+)\/admit$/))) return json(kit.admit(match[1]));
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/join$/))) return json(await kit.hostJoin(match[1], (await body(event)).name));
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/observe$/))) return json(await kit.observe(match[1], (await body(event)).name));
    if (r === 'GET /host/contacts') return json(await kit.hostContacts());
    if (r === 'GET /host/recordings') return json(await kit.hostRecordings());
    if (r === 'POST /host/webhook-test') return json(await kit.webhookTest(event.fetch));
    if (r === 'GET /host/conference') return json({ settings: look.settings(), ...catalog().conference, mode: mode() });
    if (r === 'POST /host/conference') return json({ settings: look.saveHostChoice(await body(event)) });
    if (r === 'POST /host/conference/reset') return json({ settings: look.resetHostChoice() });
  }
  return json({ error: 'not_found', message: 'No such kit API route.' }, 404);
}

/** Every answer is JSON: kit errors with their code, Meet Hour and Stripe errors as the contract says. */
export const fallback: RequestHandler = async (event) => {
  try {
    return await route(event);
  } catch (e) {
    if (e instanceof kit.KitError) return json({ error: e.code, message: e.message, ...e.extra }, e.status);
    if (e instanceof MeetHourError && e.planMissing && mode() === 'live') {
      const plan = useCase().plan;
      return json({ error: 'plan_required', plan, message: `This needs the Meet Hour ${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan.` }, 402);
    }
    if (e instanceof StripeError) return json({ error: 'payment_provider', message: e.message }, 502);
    if (e instanceof MeetHourError) {
      const demo = mode() === 'demo';
      return json({ error: demo ? 'demo_unavailable' : 'meethour', message: e.message, code: e.code ?? null }, demo ? 503 : 502);
    }
    console.error(e);
    return json({ error: 'server', message: 'Something went wrong. Please try again.' }, 500);
  }
};

export const GET = fallback;
export const POST = fallback;
