// The kit API (contract/kit-api.md 1.1): one router for /api/kit/*. Web pages and the mobile app both call it.
import { NextRequest, NextResponse } from 'next/server';
import { env, mode, theme, useCase, appName, catalog, payments } from '@/lib/kit';
import { MeetHourError } from '@/lib/meethour';
import * as kit from '@/lib/service';
import * as look from '@/lib/conference';
import { StripeError } from '@/lib/stripe';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ path: string[] }> };

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

function origin(req: NextRequest): string {
  return env.publicUrl || req.nextUrl.origin;
}

async function body(req: NextRequest): Promise<Record<string, any>> {
  try {
    return (await req.json()) ?? {};
  } catch {
    return {};
  }
}

function requireHost(req: NextRequest) {
  if (!kit.hostAllowed(req.headers.get('x-host-code'), req.cookies.get('kit_host')?.value)) {
    throw new kit.KitError('host_auth', 'Sign in with the host code.', 401);
  }
}

async function handle(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  const path = (await ctx.params).path ?? [];
  const route = `${req.method} /${path.join('/')}`;
  const token = req.headers.get('x-booking-token') ?? req.nextUrl.searchParams.get('token');
  const m = (re: RegExp) => route.match(re);
  let match: RegExpMatchArray | null;

  if (route === 'GET /health') return json({ ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version });
  if (route === 'GET /config') {
    const t = theme();
    return json({
      mode: mode(), appName: appName(), theme: { ...t, photoUrl: `${origin(req)}/${t.photo}` }, useCase: useCase(),
      conference: { domain: env.domain }, hostCodeHint: mode() === 'demo' ? env.hostCode : null, timezone: env.timezone,
      payments: payments(),
    });
  }
  if (route === 'GET /slots') return json(kit.slots(req.nextUrl.searchParams.get('date') ?? ''));
  if (route === 'GET /sessions') return json(kit.sessions());
  if (route === 'POST /bookings') return json(await kit.createBooking(await body(req)), 201);
  if ((match = m(/^GET \/bookings\/([\w-]+)$/))) return json(await kit.getBooking(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/pay$/))) return json(await kit.pay(match[1], token, await body(req), origin(req)));
  if (route === 'GET /products') return json(kit.products());
  if (route === 'POST /orders') return json(await kit.createOrder(await body(req), origin(req)), 201);
  if ((match = m(/^GET \/orders\/([\w-]+)$/))) return json(await kit.getOrder(match[1], req.headers.get('x-order-token') ?? req.nextUrl.searchParams.get('order_token')));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/checkin$/))) return json(kit.checkin(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/join$/))) return json(await kit.join(match[1], token));

  if (route === 'POST /host/login') {
    const { code } = await body(req);
    if (!kit.hostAllowed(String(code ?? ''), null)) throw new kit.KitError('host_auth', 'That host code is not right.', 401);
    const res = json({ ok: true });
    res.cookies.set('kit_host', kit.hostCookieValue(), { httpOnly: true, sameSite: 'lax', path: '/', secure: req.nextUrl.protocol === 'https:', maxAge: 60 * 60 * 12 });
    return res;
  }
  if (route === 'POST /host/logout') {
    const res = json({ ok: true });
    res.cookies.delete('kit_host');
    return res;
  }
  if (path[0] === 'host') {
    requireHost(req);
    if (route === 'GET /host/overview') return json(kit.overview());
    if (route === 'POST /host/sessions') return json(await kit.createSession(await body(req)), 201);
    if ((match = m(/^POST \/host\/bookings\/([\w-]+)\/admit$/))) return json(kit.admit(match[1]));
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/join$/))) return json(await kit.hostJoin(match[1], (await body(req)).name));
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/observe$/))) return json(await kit.observe(match[1], (await body(req)).name));
    if (route === 'GET /host/contacts') return json(await kit.hostContacts());
    if (route === 'GET /host/recordings') return json(await kit.hostRecordings());
    if (route === 'POST /host/webhook-test') return json(await kit.webhookTest(req.nextUrl.origin));
    if (route === 'GET /host/conference') return json({ settings: look.settings(), ...catalog().conference, mode: mode() });
    if (route === 'POST /host/conference') return json({ settings: look.saveHostChoice(await body(req)) });
    if (route === 'POST /host/conference/reset') return json({ settings: look.resetHostChoice() });
  }
  return json({ error: 'not_found', message: 'No such kit API route.' }, 404);
}

async function safe(req: NextRequest, ctx: Ctx): Promise<NextResponse> {
  try {
    return await handle(req, ctx);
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
}

export const GET = safe;
export const POST = safe;
