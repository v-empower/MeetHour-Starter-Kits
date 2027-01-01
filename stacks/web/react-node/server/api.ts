// The kit API (contract/kit-api.md): one router for /api/kit/*, and the Meet Hour webhook receiver. Web pages and the
// mobile app both call it.
import express, { Router, type Request, type Response } from 'express';
import { appName, catalog, env, mode, payments, theme, useCase } from './lib/kit';
import { MeetHourError } from './lib/meethour';
import { StripeError } from './lib/stripe';
import * as kit from './lib/service';
import * as look from './lib/conference';
import { selfOrigin } from './listen';

// Bodies are read as raw bytes: the webhook signature is checked on exactly what Meet Hour sent.
const raw = express.raw({ type: () => true, limit: '1mb' });

const json = (res: Response, data: unknown, status = 200) => {
  res.status(status).set('Cache-Control', 'no-store').json(data);
};

function bytes(req: Request): Buffer {
  return Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
}

function body(req: Request): Record<string, any> {
  try {
    return JSON.parse(bytes(req).toString('utf8')) ?? {};
  } catch {
    return {};
  }
}

function origin(req: Request): string {
  return env.publicUrl || `${req.protocol}://${req.get('host')}`;
}

function cookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

function requireHost(req: Request) {
  if (!kit.hostAllowed(req.get('x-host-code'), cookie(req, 'kit_host'))) {
    throw new kit.KitError('host_auth', 'Sign in with the host code.', 401);
  }
}

async function handle(req: Request, res: Response): Promise<void> {
  const path = req.path.split('/').filter(Boolean);
  const route = `${req.method === 'HEAD' ? 'GET' : req.method} /${path.join('/')}`;
  const token = req.get('x-booking-token') ?? (typeof req.query.token === 'string' ? req.query.token : null);
  const m = (re: RegExp) => route.match(re);
  let match: RegExpMatchArray | null;

  if (route === 'GET /health') return json(res, { ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version });
  if (route === 'GET /config') {
    const t = theme();
    return json(res, {
      mode: mode(), appName: appName(), theme: { ...t, photoUrl: `${origin(req)}/${t.photo}` }, useCase: useCase(),
      brand: t.key === 'my-brand' ? { name: t.name, colors: t.colors, logo: t.logo ?? null } : null,
      conference: { domain: env.domain }, hostCodeHint: mode() === 'demo' ? env.hostCode : null, timezone: env.timezone,
      payments: payments(),
    });
  }
  if (route === 'GET /slots') return json(res, kit.slots(typeof req.query.date === 'string' ? req.query.date : ''));
  if (route === 'GET /sessions') return json(res, kit.sessions());
  if (route === 'POST /bookings') return json(res, await kit.createBooking(body(req)), 201);
  if ((match = m(/^GET \/bookings\/([\w-]+)$/))) return json(res, await kit.getBooking(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/checkin$/))) return json(res, kit.checkin(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/join$/))) return json(res, await kit.join(match[1], token));
  if ((match = m(/^POST \/bookings\/([\w-]+)\/pay$/))) return json(res, await kit.pay(match[1], token, body(req), origin(req)));
  if (route === 'GET /products') return json(res, kit.products());
  if (route === 'POST /orders') return json(res, await kit.createOrder(body(req), origin(req)), 201);
  if ((match = m(/^GET \/orders\/([\w-]+)$/))) return json(res, await kit.getOrder(match[1], req.get('x-order-token') ?? (typeof req.query.order_token === 'string' ? req.query.order_token : null)));

  if (route === 'POST /host/login') {
    const { code } = body(req);
    if (!kit.hostAllowed(String(code ?? ''), null)) throw new kit.KitError('host_auth', 'That host code is not right.', 401);
    res.cookie('kit_host', kit.hostCookieValue(), { httpOnly: true, sameSite: 'lax', path: '/', secure: req.protocol === 'https', maxAge: 12 * 60 * 60 * 1000 });
    return json(res, { ok: true });
  }
  if (route === 'POST /host/logout') {
    res.clearCookie('kit_host', { path: '/' });
    return json(res, { ok: true });
  }
  if (path[0] === 'host') {
    requireHost(req);
    if (route === 'GET /host/overview') return json(res, kit.overview());
    if (route === 'POST /host/sessions') return json(res, await kit.createSession(body(req)), 201);
    if ((match = m(/^POST \/host\/bookings\/([\w-]+)\/admit$/))) return json(res, kit.admit(match[1]));
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/join$/))) return json(res, await kit.hostJoin(match[1], body(req).name));
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/observe$/))) return json(res, await kit.observe(match[1], body(req).name));
    if (route === 'GET /host/contacts') return json(res, await kit.hostContacts());
    if (route === 'GET /host/recordings') return json(res, await kit.hostRecordings());
    if (route === 'POST /host/webhook-test') return json(res, await kit.webhookTest(selfOrigin()));
    if (route === 'GET /host/conference') return json(res, { settings: look.settings(), ...catalog().conference, mode: mode() });
    if (route === 'POST /host/conference') return json(res, { settings: look.saveHostChoice(body(req)) });
    if (route === 'POST /host/conference/reset') return json(res, { settings: look.resetHostChoice() });
  }
  return json(res, { error: 'not_found', message: 'No such kit API route.' }, 404);
}

async function safe(req: Request, res: Response): Promise<void> {
  try {
    await handle(req, res);
  } catch (e) {
    if (e instanceof kit.KitError) return json(res, { error: e.code, message: e.message, ...e.extra }, e.status);
    if (e instanceof MeetHourError && e.planMissing && mode() === 'live') {
      // A feature of a higher Meet Hour plan (webinars, ...): say which plan this use case needs.
      const plan = useCase().plan;
      return json(res, { error: 'plan_required', plan, message: `This needs the Meet Hour ${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan.` }, 402);
    }
    if (e instanceof StripeError) return json(res, { error: 'payment_provider', message: e.message }, 502);
    if (e instanceof MeetHourError) {
      const demo = mode() === 'demo';
      return json(res, { error: demo ? 'demo_unavailable' : 'meethour', message: e.message, code: e.code ?? null }, demo ? 503 : 502);
    }
    console.error(e);
    json(res, { error: 'server', message: 'Something went wrong. Please try again.' }, 500);
  }
}

export function kitApi(): Router {
  const router = Router();
  router.use('/api/kit', raw, (req, res) => {
    if (!['GET', 'HEAD', 'POST'].includes(req.method)) return void res.status(405).set('Allow', 'GET, POST').end();
    return safe(req, res);
  });

  // Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
  // (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored.
  router.use('/api/webhooks/meethour', raw, (req, res) => {
    if (req.method !== 'POST' || req.path !== '/') return void res.status(405).set('Allow', 'POST').end();
    try {
      res.json(kit.receiveWebhook(bytes(req), req.get('x-signature')));
    } catch (e) {
      if (e instanceof kit.KitError) return void res.status(e.status).json({ error: e.code, message: e.message });
      console.error(e);
      res.status(500).json({ error: 'server', message: 'Something went wrong. Please try again.' });
    }
  });

  // Stripe (payments): checkout.session.completed marks the booking or order paid. Stripe-Signature is checked on the
  // raw body before anything is stored.
  router.use('/api/webhooks/stripe', raw, (req, res) => {
    if (req.method !== 'POST' || req.path !== '/') return void res.status(405).set('Allow', 'POST').end();
    try {
      res.json(kit.receiveStripeWebhook(bytes(req), req.get('stripe-signature')));
    } catch (e) {
      if (e instanceof kit.KitError) return void res.status(e.status).json({ error: e.code, message: e.message });
      console.error(e);
      res.status(500).json({ error: 'server', message: 'Something went wrong. Please try again.' });
    }
  });

  // Anything else under /api is not a page.
  router.use('/api', (_req, res) => json(res, { error: 'not_found', message: 'No such kit API route.' }, 404));
  return router;
}
