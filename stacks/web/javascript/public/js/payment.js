// The payment step of a paid booking (use cases with payment.mode "booking": paid sessions, marketplace). The waiting
// room and the meeting page show it while the booking is unpaid; joining needs it paid (the kit API answers 402
// payment_required until then).
//  - Test payments (no STRIPE_SECRET_KEY): Pay marks the booking paid at once and nothing is charged; the step says so.
//  - Stripe: Pay opens Stripe Checkout, which sends the guest back to returnPath (?checkout=1). The Stripe webhook, or
//    the kit asking Stripe when the page reads the booking again, marks it paid.
import { api, fill, go, html, icon, money, param } from './kit.js';

/**
 * The step's markup. busy: the Pay button was pressed; redirecting: on the way to Stripe; error: what went wrong.
 * @param {{ booking: any, copy: Record<string, string>, payments: any, busy?: boolean, redirecting?: boolean, error?: string }} o
 */
export function payStep({ booking, copy, payments, busy = false, redirecting = false, error = '' }) {
  const amount = money(booking.amount, booking.currency);
  return html`<section class="pay-step" aria-label="${copy.title}" data-pay-step>
    <div class="pay-head">
      <span class="pay-tile" aria-hidden="true">${icon('credit-card', 22)}</span>
      <div class="pay-what"><strong>${copy.title}</strong><span class="muted">${[payments?.label, amount].filter(Boolean).join(' · ')}</span></div>
      <span class="badge wait">${copy.unpaid}</span>
    </div>
    <p class="muted" style="margin: 0">${copy.required}</p>
    <div><button class="btn" type="button" data-pay ${busy ? 'disabled' : ''}>${fill(copy.button, { amount })}</button></div>
    ${payments?.provider === 'test' ? html`<p class="pay-note">${copy.test}</p>` : null}
    ${param('checkout') ? html`<p class="muted" style="margin: 0; font-size: 14px">${copy.back}</p>` : null}
    <div aria-live="polite">${redirecting ? html`<p class="muted" style="margin: 0">${copy.redirect}</p>` : null}${error ? html`<div class="alert error" role="alert" style="margin: 0">${error}</div>` : null}</div>
  </section>`;
}

/**
 * Pay for the booking: POST /api/kit/bookings/{id}/pay. Test payments answer the booking, paid; with Stripe the answer
 * has checkoutUrl and the page moves to Stripe Checkout (answers { redirecting: true }).
 * @param {{ id: string, token: string, returnPath: string }} o
 * @returns {Promise<{ booking?: any, redirecting?: boolean }>}
 */
export async function pay({ id, token, returnPath }) {
  const r = await api(`/api/kit/bookings/${encodeURIComponent(id)}/pay`, {
    method: 'POST', headers: { 'X-Booking-Token': token }, body: JSON.stringify({ returnUrl: location.origin + returnPath }),
  });
  if (r.checkoutUrl) {
    go(r.checkoutUrl);
    return { redirecting: true };
  }
  return { booking: r.booking };
}

/** "Paid · $25.00" for a paid booking. */
export function paidLine(/** @type {any} */ booking, /** @type {Record<string, string>} */ copy) {
  return html`<span class="badge live">${copy.paid} · ${money(booking.amount, booking.currency)}</span>`;
}
