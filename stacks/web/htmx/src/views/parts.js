// Pieces several pages share: times and amounts as the pages write them, the payment step of paid bookings, why a
// meeting could not open, and the embedded meeting (public/js/meeting.js mounts it with the External API script).
import { env, fill } from '../lib/kit.js';
import { icon } from '../lib/icon.js';
import { formatMoney } from '../lib/money.js';
import { attrs, html, raw } from './html.js';

/** "Tue 30 Dec, 10:00" in the kit's time zone. */
export function formatTime(/** @type {string} */ isoTime, timeZone = env.timezone) {
  return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(isoTime));
}

/** "10:10 UTC": a clock time in the kit's time zone. */
export function clock(/** @type {string} */ isoTime, timeZone = env.timezone) {
  const d = new Date(isoTime);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(d);
}

/** An error and / or a note (role alert / status). */
export function alerts(/** @type {string | null | undefined} */ error, /** @type {string | null | undefined} */ note = null) {
  return html`${error && html`<div class="alert error" role="alert">${error}</div>`}${note && html`<div class="alert" role="status">${note}</div>`}`;
}

/** "Paid · $25.00" for a paid booking. */
export function paidLine(/** @type {{ amount?: number, currency?: string | null }} */ booking, /** @type {Record<string, string>} */ copy) {
  return html`<span class="badge live">${copy.paid} · ${formatMoney(booking.amount ?? 0, booking.currency ?? 'USD')}</span>`;
}

/**
 * The payment step of an unpaid booking: what it costs, "Pay {amount}" (POST to the page's pay fragment), the
 * test-payment notice (no Stripe key: nothing is charged and the booking is paid at once), and errors. With Stripe the
 * answer sends the browser to Stripe Checkout (HX-Redirect), which sends it back here.
 * @param {{ booking: { amount?: number, currency?: string | null }, copy: Record<string, string>,
 *   payments: { provider: string, label?: string | null } | null, post: Record<string, unknown>, error?: string | null,
 *   back?: boolean }} o post: the button's hx- attributes
 */
export function payStep({ booking, copy, payments, post, error = null, back = false }) {
  const amount = formatMoney(booking.amount ?? 0, booking.currency ?? 'USD');
  const stripe = payments?.provider === 'stripe';
  return html`<section class="pay-step" aria-label="${copy.title}" data-pay-step>
  <div class="pay-head">
    <span class="pay-tile" aria-hidden="true">${raw(icon('credit-card', 22))}</span>
    <div class="pay-what"><strong>${copy.title}</strong><span class="muted">${[payments?.label, amount].filter(Boolean).join(' · ')}</span></div>
    <span class="badge wait">${copy.unpaid}</span>
  </div>
  <p class="muted" style="margin: 0">${copy.required}</p>
  <div><button class="btn" type="button" data-pay${attrs({ ...post, 'hx-disabled-elt': 'this', 'hx-indicator': stripe ? '#pay-redirect' : null })}>${fill(copy.button, { amount })}</button></div>
  ${payments?.provider === 'test' && html`<p class="pay-note">${copy.test}</p>`}
  ${back && html`<p class="muted" style="margin: 0; font-size: 14px">${copy.back}</p>`}
  <div aria-live="polite">${error && html`<div class="alert error" role="alert" style="margin: 0">${error}</div>`}${stripe && html`<p class="muted htmx-indicator" id="pay-redirect" style="margin: 0">${copy.redirect}</p>`}</div>
</section>`;
}

/** Why the meeting could not open, and what to do about it. */
export function joinProblem(/** @type {string | undefined} */ code, /** @type {string} */ message) {
  const demo = code === 'demo_unavailable';
  const title = demo ? 'Demo meetings are not available right now'
    : code === 'too_early' ? 'It is a little early'
      : code === 'plan_required' ? 'A Meet Hour plan is needed' : 'The meeting could not open';
  return html`<div class="card" role="alert" style="max-width: 680px">
  <h1 style="font-size: 26px">${title}</h1>
  <p class="muted">${message}</p>
  ${code === 'plan_required' && html`<p class="muted">The account in <code>.env</code> needs that plan for this kind of meeting (Meet Hour dashboard › Plans). Demo mode works without it.</p>`}
  ${demo && html`<p class="muted">Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in <code>.env</code> (Meet Hour dashboard › Developers) and restart the app. Everything else in this kit works the same.</p>`}
  <a class="btn ghost" href="/">Back to home</a>
</div>`;
}

/**
 * The meeting's place on the page. public/js/meeting.js reads the join answer from data-join (JSON; htmx drops script
 * elements from what it swaps in) and embeds the Meet Hour meeting there (External API script,
 * configOverwrite.toolbarButtons = the join's toolbar). When the meeting ends or the person leaves it loads leave.url
 * into leave.target (a fragment), or opens leave.url when there is no target.
 * @param {Record<string, unknown>} join @param {{ url: string, target?: string }} leave
 */
export function meetingSlot(join, leave) {
  return html`<div class="meeting" data-testid="meeting" data-meeting${attrs({ 'data-join': join, 'data-leave-url': leave.url, 'data-leave-target': leave.target ?? null })}></div>`;
}
