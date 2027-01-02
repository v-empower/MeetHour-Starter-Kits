// The kit API (contract/kit-api.md 1.1): one router for /api/kit/*, plus the Meet Hour and Stripe webhook receivers.
// Web pages and the mobile app both call it. JSON in and out, never cached.
import express from 'express';
import { appName, catalog, env, mode, theme, useCase } from './kit.js';
import { MeetHourError } from './meethour.js';
import { StripeError } from './stripe.js';
import * as kit from './service.js';
import * as look from './conference.js';

/** @typedef {import('express').Request} Request */
/** @typedef {import('express').Response} Response */

// Bodies are read as raw bytes: the webhook signatures are over the exact bytes sent, and a body that is not JSON
// counts as {} for the kit API.
const raw = express.raw({ type: () => true, limit: '1mb' });

const json = (/** @type {Response} */ res, /** @type {unknown} */ data, status = 200) => res.status(status).set('Cache-Control', 'no-store').json(data);

const rawText = (/** @type {Request} */ req) => (Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '');

/** The JSON body as an object; anything that is not a JSON object counts as {}. */
function body(/** @type {Request} */ req) {
  try {
    const v = JSON.parse(rawText(req) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** This kit's address for absolute links: KIT_PUBLIC_URL, else the address the request came in on. */
export function origin(/** @type {Request} */ req) {
  return env.publicUrl || `${req.protocol}://${req.get('host')}`;
}

/** The value of one cookie of the request. */
export function cookie(/** @type {Request} */ req, /** @type {string} */ name) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i !== -1 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return part.slice(i + 1).trim();
      }
    }
  }
  return null;
}

/**
 * GET /api/kit/config: this kit's theme (with its photo's absolute URL), use case, texts, brand and payments. The pages
 * (public/js/pages/*.js) render from it, and so does the mobile app. src/pages.js also puts it into every page.
 */
export function kitConfigAnswer(/** @type {Request} */ req) {
  const t = theme();
  const photoUrl = /^https?:\/\//.test(t.photo) ? t.photo : `${origin(req)}/${t.photo.replace(/^\/+/, '')}`;
  return {
    mode: mode(), appName: appName(), theme: { ...t, photoUrl }, useCase: useCase(),
    // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
    brand: t.key === 'my-brand' ? { name: t.name, logo: t.logo ?? null, colors: t.colors } : null,
    conference: { domain: env.domain }, hostCodeHint: mode() === 'demo' ? env.hostCode : null, timezone: env.timezone,
    payments: kit.payments(),
  };
}

function requireHost(/** @type {Request} */ req) {
  if (!kit.hostAllowed(req.get('x-host-code') ?? null, cookie(req, 'kit_host'))) {
    throw new kit.KitError('host_auth', 'Sign in with the host code.', 401);
  }
}

/** @returns {Promise<[number, unknown] | null>} status and answer, or null for an unknown route */
async function handle(/** @type {Request} */ req, /** @type {Response} */ res) {
  const path = /** @type {string[]} */ (req.params.path ?? []);
  const route = `${req.method === 'HEAD' ? 'GET' : req.method} /${path.join('/')}`;
  const query = new URL(req.originalUrl, 'http://kit').searchParams;
  const token = req.get('x-booking-token') ?? query.get('token');
  const m = (/** @type {RegExp} */ re) => route.match(re);
  let match;

  if (route === 'GET /health') return [200, { ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version }];
  if (route === 'GET /config') return [200, kitConfigAnswer(req)];
  if (route === 'GET /slots') return [200, kit.slots(query.get('date') ?? '')];
  if (route === 'GET /sessions') return [200, kit.sessions()];
  if (route === 'POST /bookings') return [201, await kit.createBooking(body(req))];
  if ((match = m(/^GET \/bookings\/([\w-]+)$/))) return [200, await kit.getBooking(match[1], token)];
  if ((match = m(/^POST \/bookings\/([\w-]+)\/checkin$/))) return [200, kit.checkin(match[1], token)];
  if ((match = m(/^POST \/bookings\/([\w-]+)\/join$/))) return [200, await kit.join(match[1], token)];
  if ((match = m(/^POST \/bookings\/([\w-]+)\/pay$/))) return [200, await kit.pay(match[1], token, body(req), origin(req))];
  if (route === 'GET /products') return [200, kit.products()];
  if (route === 'POST /orders') return [201, await kit.createOrder(body(req), origin(req))];
  if ((match = m(/^GET \/orders\/([\w-]+)$/))) return [200, await kit.getOrder(match[1], req.get('x-order-token') ?? query.get('order_token'))];

  if (route === 'POST /host/login') {
    const { code } = body(req);
    if (!kit.hostAllowed(typeof code === 'string' || typeof code === 'number' ? String(code) : '', null)) throw new kit.KitError('host_auth', 'That host code is not right.', 401);
    // httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on HTTPS
    // (also behind a proxy when KIT_PUBLIC_URL is https).
    res.cookie('kit_host', kit.hostCookieValue(), { httpOnly: true, sameSite: 'lax', path: '/', secure: req.secure || env.publicUrl.startsWith('https://'), maxAge: 12 * 60 * 60 * 1000 });
    return [200, { ok: true }];
  }
  if (route === 'POST /host/logout') {
    res.clearCookie('kit_host', { path: '/' });
    return [200, { ok: true }];
  }
  if (path[0] === 'host') {
    requireHost(req);
    if (route === 'GET /host/overview') return [200, kit.overview()];
    if (route === 'POST /host/sessions') return [201, await kit.createSession(body(req))];
    if ((match = m(/^POST \/host\/bookings\/([\w-]+)\/admit$/))) return [200, kit.admit(match[1])];
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/join$/))) return [200, await kit.hostJoin(match[1], body(req).name)];
    if ((match = m(/^POST \/host\/sessions\/([\w-]+)\/observe$/))) return [200, await kit.hostObserve(match[1], body(req).name)];
    if (route === 'GET /host/contacts') return [200, await kit.hostContacts()];
    if (route === 'GET /host/recordings') return [200, await kit.hostRecordings()];
    if (route === 'POST /host/webhook-test') return [200, await kit.webhookTest(req.socket.localPort ?? Number(process.env.PORT || 8080))];
    if (route === 'GET /host/conference') return [200, { settings: look.settings(), ...catalog().conference, mode: mode() }];
    if (route === 'POST /host/conference') return [200, { settings: look.saveHostChoice(body(req)) }];
    if (route === 'POST /host/conference/reset') return [200, { settings: look.resetHostChoice() }];
  }
  return null;
}

/** Errors as { error, message }: kit rules, Meet Hour (503 demo_unavailable in demo, 502 meethour live), Stripe. */
function failure(/** @type {unknown} */ e) {
  if (e instanceof kit.KitError) return [e.status, { error: e.code, message: e.message, ...e.extra }];
  if (e instanceof MeetHourError) {
    if (mode() === 'demo') return [503, { error: 'demo_unavailable', message: e.message, code: e.code ?? null }];
    if (e.planMissing) {
      // Meet Hour 403 / 1181: the account's plan lacks a feature this use case needs.
      const plan = useCase().plan || 'developer';
      return [402, { error: 'plan_required', plan, message: `This needs the Meet Hour ${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan.` }];
    }
    return [502, { error: 'meethour', message: e.message, code: e.code ?? null }];
  }
  if (e instanceof StripeError) return [502, { error: 'payment_provider', message: e.message }];
  console.error(e);
  return [500, { error: 'server', message: 'Something went wrong. Please try again.' }];
}

export function apiRouter() {
  const router = express.Router();

  router.all('/kit{/*path}', raw, async (req, res) => {
    try {
      const out = await handle(req, res);
      if (out) json(res, out[1], out[0]);
      else json(res, { error: 'not_found', message: 'No such kit API route.' }, 404);
    } catch (e) {
      const [status, answer] = failure(e);
      json(res, answer, Number(status));
    }
  });

  // Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
  // (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored.
  router.post('/webhooks/meethour', raw, (req, res) => {
    try {
      json(res, kit.receiveWebhook(rawText(req), req.get('x-signature') ?? null));
    } catch (e) {
      const [status, answer] = failure(e);
      json(res, answer, Number(status));
    }
  });

  // Stripe webhooks (checkout.session.completed): Stripe-Signature over the raw body, t within 300 seconds.
  router.post('/webhooks/stripe', raw, (req, res) => {
    try {
      json(res, kit.receiveStripeWebhook(rawText(req), req.get('stripe-signature') ?? null));
    } catch (e) {
      const [status, answer] = failure(e);
      json(res, answer, Number(status));
    }
  });

  router.all('{/*rest}', (req, res) => json(res, { error: 'not_found', message: 'No such kit API route.' }, 404));
  return router;
}
