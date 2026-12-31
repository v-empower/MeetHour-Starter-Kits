// How errors become answers (contract/kit-api.md): kit rules keep their own status and code; Meet Hour errors are 503
// demo_unavailable in demo mode, 402 plan_required for Meet Hour's 403 / 1181 and 502 meethour otherwise; Stripe
// errors 502 payment_provider; anything else 500. The kit API answers the body as JSON; the pages show its message.
import { mode, useCase } from './kit.js';
import { MeetHourError } from './meethour.js';
import { StripeError } from './stripe.js';
import { KitError } from './service.js';

/** @returns {[number, { error: string, message: string } & Record<string, unknown>]} */
export function failure(/** @type {unknown} */ e) {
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

export { KitError };
