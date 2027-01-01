// The kit API (contract/kit-api.md 1.1): one router for /api/kit/*, and the Meet Hour and Stripe webhook receivers.
// Web pages and the mobile app both call it.
import express, { type Request, type Response, type Router } from 'express';
import { appName, catalog, env, mode, payments, theme, useCase } from './kit';
import { MeetHourError } from './meethour';
import { StripeError } from './stripe';
import * as kit from './service';
import * as look from './conference';

type Body = Record<string, any>;

const json = (res: Response, data: unknown, status = 200) => {
  res.status(status).set('Cache-Control', 'no-store').json(data);
};

/** The raw request body: the routers read it with express.raw, so webhook signatures are checked on the exact bytes. */
function raw(req: Request): Buffer {
  return Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
}

function body(req: Request): Body {
  try {
    const parsed = JSON.parse(raw(req).toString('utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function cookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) {
      const value = part.slice(at + 1).trim();
      try { return decodeURIComponent(value); } catch { return value; }
    }
  }
  return undefined;
}

/** The kit's public address (KIT_PUBLIC_URL), else the address of the request. */
function origin(req: Request): string {
  return env.publicUrl || `${req.protocol}://${req.get('host')}`;
}

const query = (req: Request, name: string) => (typeof req.query[name] === 'string' ? (req.query[name] as string) : null);

function requireHost(req: Request) {
  if (!kit.hostAllowed(req.get('x-host-code'), cookie(req, 'kit_host'))) {
    throw new kit.KitError('host_auth', 'Sign in with the host code.', 401);
  }
}

/** Errors as the contract answers them. */
function fail(res: Response, e: unknown) {
  if (e instanceof kit.KitError) return json(res, { error: e.code, message: e.message, ...e.extra }, e.status);
  if (e instanceof MeetHourError) {
    if (mode() === 'demo') return json(res, { error: 'demo_unavailable', message: e.message, code: e.code ?? null }, 503);
    // 403 code 1181: the Meet Hour plan lacks the feature (webinars need the Webinar plan).
    if (e.planMissing) {
      const plan = useCase().plan;
      return json(res, { error: 'plan_required', plan, message: `This needs the Meet Hour ${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan.` }, 402);
    }
    return json(res, { error: 'meethour', message: e.message, code: e.code ?? null }, 502);
  }
  if (e instanceof StripeError) return json(res, { error: 'payment_provider', message: e.message }, 502);
  console.error(e);
  return json(res, { error: 'server', message: 'Something went wrong. Please try again.' }, 500);
}

/**
 * /api/kit/*. `selfOrigin` is this server's own listening address (http://127.0.0.1:<port>): the webhook test posts
 * there, never to the request's Host header (user input, and wrong behind Docker's port mapping).
 */
export function kitApi(selfOrigin: (req: Request) => string): Router {
  const router = express.Router();
  router.use(express.raw({ type: () => true, limit: '1mb' }));

  async function handle(req: Request, res: Response): Promise<void> {
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const path = req.path.replace(/\/+$/, '');
    const route = `${method} ${path || '/'}`;
    const token = req.get('x-booking-token') ?? query(req, 'token');
    const m = (re: RegExp) => route.match(re);
    let match: RegExpMatchArray | null;

    if (method !== 'GET' && method !== 'POST') {
      res.set('Allow', 'GET, POST');
      return json(res, { error: 'method_not_allowed', message: 'The kit API takes GET and POST.' }, 405);
    }
    if (route === 'GET /health') return json(res, { ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version });
    if (route === 'GET /config') {
      const t = theme();
      return json(res, {
        mode: mode(), appName: appName(), theme: { ...t, photoUrl: `${origin(req)}/${t.photo}` }, useCase: useCase(),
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
      res.cookie('kit_host', kit.hostCookieValue(), { httpOnly: true, sameSite: 'lax', path: '/', secure: req.protocol === 'https', maxAge: 12 * 60 * 60 * 1000 });
      return json(res, { ok: true });
    }
    if (route === 'POST /host/logout') {
      res.clearCookie('kit_host', { path: '/' });
      return json(res, { ok: true });
    }
    if (path === '/host' || path.startsWith('/host/')) {
      requireHost(req);
      if (route === 'GET /host/overview') return json(res, kit.overview());
      if (route === 'POST /host/sessions') return json(res, await kit.createSession(body(req)), 201);
      if ((match = m(/^POST \/host\/bookings\/([\w-]+)\/admit$/))) return json(res, kit.admit(match[1]));
      if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/join$/))) return json(res, await kit.hostJoin(match[1], body(req)['name']));
      if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/observe$/))) return json(res, await kit.observe(match[1], body(req)['name']));
      if (route === 'GET /host/contacts') return json(res, await kit.hostContacts());
      if (route === 'GET /host/recordings') return json(res, await kit.hostRecordings());
      if (route === 'POST /host/webhook-test') return json(res, await kit.webhookTest(selfOrigin(req)));
      if (route === 'GET /host/conference') return json(res, { settings: look.settings(), ...catalog().conference, mode: mode() });
      if (route === 'POST /host/conference') return json(res, { settings: look.saveHostChoice(body(req)) });
      if (route === 'POST /host/conference/reset') return json(res, { settings: look.resetHostChoice() });
    }
    return json(res, { error: 'not_found', message: 'No such kit API route.' }, 404);
  }

  router.use(async (req, res) => {
    try {
      await handle(req, res);
    } catch (e) {
      fail(res, e);
    }
  });
  return router;
}

/** A POST-only receiver that reads the raw body (for the signature) and answers JSON. */
function receiver(handle: (raw: Buffer, req: Request) => unknown): Router {
  const router = express.Router();
  router.post('/', express.raw({ type: () => true, limit: '1mb' }), (req, res) => {
    try {
      json(res, handle(raw(req), req));
    } catch (e) {
      fail(res, e);
    }
  });
  router.all('/', (_req, res) => {
    res.set('Allow', 'POST');
    json(res, { error: 'method_not_allowed', message: 'Webhooks are posted here.' }, 405);
  });
  return router;
}

/**
 * Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
 * (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored.
 */
export function meetHourWebhook(): Router {
  return receiver((rawBody, req) => kit.receiveWebhook(rawBody, req.get('x-signature')));
}

/** Stripe webhooks (checkout.session.completed): Stripe-Signature checked on the raw body, t within 300 s. */
export function stripeWebhook(): Router {
  return receiver((rawBody, req) => kit.receiveStripeWebhook(rawBody, req.get('stripe-signature')));
}
