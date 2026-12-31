// How the kit API answers (contract/kit-api.md): JSON, never cached, errors as { error, message }. The controllers wrap
// each action with answer(); res.kitError (api/responses/kitError.js) turns any error into the contract's error answer.
const { env, mode, useCase } = require('./kit');
const { MeetHourError } = require('./meethour');
const { StripeError } = require('./stripe');
const { KitError } = require('./service');

/** @typedef {import('express').Request & { rawBody?: string }} Request */
/** @typedef {import('express').Response & { kitError: (e: unknown) => void }} Response */

/**
 * An action that answers JSON with this status: fn returns the answer, or throws (KitError, Meet Hour, Stripe ...).
 * @param {(req: Request, res: Response) => unknown} fn
 * @param {number} [status]
 */
function answer(fn, status = 200) {
  return async function action(/** @type {Request} */ req, /** @type {Response} */ res) {
    try {
      const data = await fn(req, res);
      return res.status(status).set('Cache-Control', 'no-store').json(data);
    } catch (e) {
      return res.kitError(e);
    }
  };
}

/**
 * Status and answer for an error: kit rules, Meet Hour (503 demo_unavailable in demo, 502 meethour live, 402
 * plan_required for Meet Hour's 403 / 1181), Stripe (502 payment_provider), anything else 500.
 * @returns {[number, Record<string, unknown>]}
 */
function failure(/** @type {unknown} */ e) {
  if (e instanceof KitError) return [e.status, { error: e.code, message: e.message, ...e.extra }];
  if (e instanceof MeetHourError) {
    if (mode() === 'demo') return [503, { error: 'demo_unavailable', message: e.message, code: e.code ?? null }];
    if (e.planMissing) {
      const plan = useCase().plan || 'developer';
      return [402, { error: 'plan_required', plan, message: `This needs the Meet Hour ${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan.` }];
    }
    return [502, { error: 'meethour', message: e.message, code: e.code ?? null }];
  }
  if (e instanceof StripeError) return [502, { error: 'payment_provider', message: e.message }];
  console.error(e);
  return [500, { error: 'server', message: 'Something went wrong. Please try again.' }];
}

/** The request body as a JSON object (config/http.js reads it raw); anything that is not a JSON object counts as {}. */
function body(/** @type {Request} */ req) {
  const b = req.body;
  return b && typeof b === 'object' && !Array.isArray(b) && !Buffer.isBuffer(b) ? b : {};
}

/** This kit's address for absolute links: KIT_PUBLIC_URL, else the address the request came in on. */
function origin(/** @type {Request} */ req) {
  return env.publicUrl || `${req.protocol}://${req.get('host')}`;
}

module.exports = { answer, failure, body, origin, KitError };
