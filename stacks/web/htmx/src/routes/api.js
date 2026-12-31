// The kit API (contract/kit-api.md 1.1) at exactly the contract's paths, JSON in and out, never cached, errors as
// { error, message }: the same answers the mobile apps get from every other web stack. The logic is in
// src/lib/service.js; the pages use it directly (src/routes/pages.js), so this file is only for API clients.
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { appName, catalog, env, mode, theme, useCase } from '../lib/kit.js';
import * as kit from '../lib/service.js';
import * as look from '../lib/conference.js';
import { failure, KitError } from '../lib/errors.js';

/** @typedef {import('hono').Context} Context */

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * A route that answers JSON with this status: fn returns the answer, or throws (KitError, Meet Hour, Stripe ...).
 * @param {(c: Context) => unknown} fn
 */
export function answer(fn, status = 200) {
  return async (/** @type {Context} */ c) => {
    try {
      return c.json(/** @type {any} */ (await fn(c)), /** @type {any} */ (status), NO_STORE);
    } catch (e) {
      const [code, body] = failure(e);
      return c.json(body, /** @type {any} */ (code), NO_STORE);
    }
  };
}

/** The request body as a JSON object; anything that is not a JSON object counts as {}. */
export async function jsonBody(/** @type {Context} */ c) {
  try {
    const value = JSON.parse((await c.req.text()) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** This kit's address for absolute links: KIT_PUBLIC_URL, else the address the request came in on. */
export function origin(/** @type {Context} */ c) {
  return env.publicUrl || new URL(c.req.url).origin;
}

/** The host code (X-Host-Code, mobile) or the kit_host cookie (web). */
export function isHost(/** @type {Context} */ c) {
  return kit.hostAllowed(c.req.header('x-host-code') ?? null, getCookie(c, 'kit_host') ?? null);
}

/** Sign the host in on this browser: httpOnly, SameSite=Lax, 12 hours; the value is a hash of the code, never the code. */
export function setHostCookie(/** @type {Context} */ c) {
  setCookie(c, 'kit_host', kit.hostCookieValue(), {
    httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 12 * 60 * 60,
    secure: new URL(c.req.url).protocol === 'https:' || env.publicUrl.startsWith('https://'),
  });
}

export function clearHostCookie(/** @type {Context} */ c) {
  deleteCookie(c, 'kit_host', { path: '/' });
}

/** The port this server listens on (the webhook test posts to it, never to the request's Host header). */
export function localPort(/** @type {Context} */ c) {
  return /** @type {any} */ (c.env)?.incoming?.socket?.localPort ?? Number(process.env.PORT || 8080);
}

/** A header, else a query value (?token= / ?order_token=) for links. */
const secret = (/** @type {Context} */ c, /** @type {string} */ header, /** @type {string} */ query) => c.req.header(header) ?? c.req.query(query) ?? null;
const bookingToken = (/** @type {Context} */ c) => secret(c, 'x-booking-token', 'token');

export const api = new Hono();

// ---- Public -------------------------------------------------------------------------------------------------------------

api.get('/health', answer(() => ({ ok: true, mode: mode(), theme: theme().key, useCase: useCase().key, version: catalog().version })));

api.get('/config', answer((c) => {
  const t = theme();
  const photoUrl = /^https?:\/\//.test(t.photo) ? t.photo : `${origin(c)}/${t.photo.replace(/^\/+/, '')}`;
  return {
    mode: mode(), appName: appName(), theme: { ...t, photoUrl }, useCase: useCase(),
    // my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
    brand: t.key === 'my-brand' ? { name: t.name, logo: t.logo ?? null, colors: t.colors } : null,
    conference: { domain: env.domain }, hostCodeHint: mode() === 'demo' ? env.hostCode : null, timezone: env.timezone,
    payments: kit.payments(),
  };
}));

api.get('/slots', answer((c) => kit.slots(c.req.query('date') ?? '')));
api.get('/sessions', answer(() => kit.sessions()));
api.post('/bookings', answer(async (c) => kit.createBooking(await jsonBody(c)), 201));
api.get('/bookings/:id', answer((c) => kit.getBooking(c.req.param('id'), bookingToken(c))));
api.post('/bookings/:id/checkin', answer((c) => kit.checkin(c.req.param('id'), bookingToken(c))));
api.post('/bookings/:id/join', answer((c) => kit.join(c.req.param('id'), bookingToken(c))));
api.post('/bookings/:id/pay', answer(async (c) => kit.pay(c.req.param('id'), bookingToken(c), await jsonBody(c), origin(c))));

api.get('/products', answer((c) => kit.products(origin(c))));
api.post('/orders', answer(async (c) => kit.createOrder(await jsonBody(c), origin(c)), 201));
api.get('/orders/:id', answer((c) => kit.getOrder(c.req.param('id'), secret(c, 'x-order-token', 'order_token'))));

// ---- Host -----------------------------------------------------------------------------------------------------------------
// Signing in and out need no host code; every other host route does (registered after the check below).

api.post('/host/login', answer(async (c) => {
  const { code } = await jsonBody(c);
  if (!kit.hostAllowed(typeof code === 'string' || typeof code === 'number' ? String(code) : '', null)) {
    throw new KitError('host_auth', 'That host code is not right.', 401);
  }
  setHostCookie(c);
  return { ok: true };
}));

api.post('/host/logout', answer((c) => {
  clearHostCookie(c);
  return { ok: true };
}));

api.use('/host/*', async (c, next) => {
  if (isHost(c)) return next();
  return c.json({ error: 'host_auth', message: 'Sign in with the host code.' }, 401, NO_STORE);
});

api.get('/host/overview', answer(() => kit.overview()));
api.post('/host/sessions', answer(async (c) => kit.createSession(await jsonBody(c)), 201));
api.post('/host/bookings/:id/admit', answer((c) => kit.admit(c.req.param('id'))));
api.post('/host/sessions/:id/join', answer(async (c) => kit.hostJoin(c.req.param('id'), (await jsonBody(c)).name)));
api.post('/host/sessions/:id/observe', answer(async (c) => kit.hostObserve(c.req.param('id'), (await jsonBody(c)).name)));
api.get('/host/contacts', answer(() => kit.hostContacts()));
api.get('/host/recordings', answer(() => kit.hostRecordings()));
api.post('/host/webhook-test', answer((c) => kit.webhookTest(localPort(c))));
api.get('/host/conference', answer(() => ({ settings: look.settings(), ...catalog().conference, mode: mode() })));
api.post('/host/conference', answer(async (c) => ({ settings: look.saveHostChoice(await jsonBody(c)) })));
api.post('/host/conference/reset', answer(() => ({ settings: look.resetHostChoice() })));

api.all('*', answer(() => { throw new KitError('not_found', 'No such kit API route.', 404); }));

// ---- Webhooks -------------------------------------------------------------------------------------------------------------
// Both check their signature over the raw request body before anything is stored.

export const webhooks = new Hono();

// Meet Hour (Developers › Webhooks): X-Signature = HMAC-SHA256 of the raw body with MEETHOUR_WEBHOOK_SECRET; bad: 401.
webhooks.post('/meethour', answer(async (c) => kit.receiveWebhook(await c.req.text(), c.req.header('x-signature') ?? null)));

// Stripe (checkout.session.completed): Stripe-Signature with STRIPE_WEBHOOK_SECRET, t within 300 s; bad: 400.
webhooks.post('/stripe', answer(async (c) => kit.receiveStripeWebhook(await c.req.text(), c.req.header('stripe-signature') ?? null)));
