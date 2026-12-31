// Stripe Checkout over plain HTTPS (no Stripe SDK needed): create a Checkout Session, read one back, and check the
// Stripe-Signature of a webhook. Used when STRIPE_SECRET_KEY is set; without it the kit takes test payments.
const { createHmac, timingSafeEqual } = require('node:crypto');
const { env } = require('./kit');
const { http } = require('./http');

class StripeError extends Error {}

async function call(/** @type {string} */ method, /** @type {string} */ path, /** @type {URLSearchParams | undefined} */ form = undefined) {
  /** @type {Record<string, string>} */
  const headers = { Authorization: `Bearer ${env.stripeSecretKey}`, Accept: 'application/json', 'User-Agent': 'meethour-starter-kit-sails/1.1' };
  if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  let res;
  try {
    res = await http()(`${env.stripeApiBase}${path}`, { method, headers, body: form?.toString(), signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new StripeError('Stripe could not be reached. Check the internet connection.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || typeof json !== 'object') throw new StripeError(json?.error?.message || `Stripe answered HTTP ${res.status}`);
  return json;
}

/**
 * A Checkout Session for one line (a booking's seat, or a product times its quantity), on the kit owner's own Stripe
 * account. amount is the line's total in minor units.
 * @param {{ amount: number, currency: string, name: string, quantity?: number, email?: string, reference: string,
 *   metadata: Record<string, string>, successUrl: string, cancelUrl: string }} o
 * @returns {Promise<{ id: string, url: string }>}
 */
async function createCheckout(o) {
  const quantity = o.quantity ?? 1;
  const form = new URLSearchParams({
    mode: 'payment',
    'line_items[0][price_data][currency]': o.currency.toLowerCase(),
    'line_items[0][price_data][unit_amount]': String(Math.round(o.amount / quantity)),
    'line_items[0][price_data][product_data][name]': o.name,
    'line_items[0][quantity]': String(quantity),
    client_reference_id: o.reference,
    success_url: o.successUrl,
    cancel_url: o.cancelUrl,
  });
  // Stripe refuses an empty customer_email: only when the person gave one.
  if (o.email) form.set('customer_email', o.email);
  for (const [k, v] of Object.entries(o.metadata)) form.set(`metadata[${k}]`, v);
  const json = await call('POST', '/v1/checkout/sessions', form);
  return { id: String(json.id), url: String(json.url) };
}

/** A Checkout Session as Stripe has it now (payment_status: paid | unpaid | no_payment_required). */
async function getCheckout(/** @type {string} */ id) {
  return call('GET', `/v1/checkout/sessions/${encodeURIComponent(id)}`);
}

/** Stripe-Signature for a body (what Stripe sends: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">). */
function sign(/** @type {string} */ rawBody, /** @type {string} */ secret, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex')}`;
}

/** Checks Stripe-Signature against the raw body in constant time, with t no more than 300 s away from now. */
function verifySignature(/** @type {string} */ rawBody, /** @type {string | null | undefined} */ header, /** @type {string} */ secret) {
  if (!header || !secret) return false;
  const pairs = header.split(',').map((part) => {
    const i = part.indexOf('=');
    return i === -1 ? ['', ''] : [part.slice(0, i).trim(), part.slice(i + 1).trim()];
  });
  const t = pairs.find(([k]) => k === 't')?.[1] ?? '';
  const given = pairs.filter(([k]) => k === 'v1').map(([, v]) => v.toLowerCase());
  if (!/^\d+$/.test(t) || !given.length || Math.abs(Math.floor(Date.now() / 1000) - Number(t)) > 300) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex'), 'utf8');
  return given.some((v) => {
    const b = Buffer.from(v, 'utf8');
    return b.length === expected.length && timingSafeEqual(b, expected);
  });
}

module.exports = { StripeError, createCheckout, getCheckout, sign, verifySignature };
