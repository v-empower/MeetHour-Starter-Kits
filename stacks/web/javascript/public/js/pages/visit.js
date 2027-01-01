// The guest's meeting (/visit/<booking id>?t=<guest token>). POST /api/kit/bookings/{id}/join answers the join: the
// kit server decides the role from the booking (a guest is a participant, never a moderator) and asks Meet Hour (or
// the demo service) for the token. The page then embeds the Meet Hour meeting. Not admitted yet: back to the waiting
// room. A paid booking that is not paid yet (402 payment_required) gets the payment step, then joins. Use cases that
// sell show the shop under the meeting.
import { api, bookingToken, config, fill, formatTime, html, joinProblem, later, on, param, pathId, show, vars } from '../kit.js';
import { frame } from '../layout.js';
import { closeMeeting, meetingBox, mountMeeting } from '../meeting.js';
import { pay, payStep } from '../payment.js';
import { mountShop } from '../shop.js';

export async function start() {
  const kit = await config();
  frame(kit);
  const u = kit.useCase;
  const copy = u.copy.visit;
  const id = pathId();
  const token = bookingToken(id);
  const headers = { 'X-Booking-Token': token };
  const payCopy = kit.payments?.mode === 'booking' ? u.copy.pay : null;
  const f = (/** @type {string} */ s) => fill(s, vars(kit));
  const root = /** @type {Element} */ (document.getElementById('visit'));
  const problem = (/** @type {string | undefined} */ code, /** @type {string} */ message) => { closeMeeting(root); show(root, joinProblem(code, message)); };
  let checks = 0;

  show(root, html`<p class="muted">Getting your ${u.session.noun} ready…</p>`);

  const ended = () => {
    closeMeeting(root);
    show(root, html`<div class="card" style="max-width: 560px">
      <h1 style="font-size: 28px">${f(copy.ended)}</h1>
      <a class="btn" href="/">Back to home</a>
    </div>`);
  };

  async function join() {
    try {
      const { join } = await api(`/api/kit/bookings/${encodeURIComponent(id)}/join`, { method: 'POST', headers });
      const ends = join.demo ? new Date(join.expiresAt || '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
      show(root, html`<div class="meeting-bar">
          <h1 style="font-size: 24px; margin: 0">${f(copy.title)}</h1>
          <span>${join.demo ? html`<span class="badge wait">Demo meeting · ends ${ends}</span>` : null} <button class="btn ghost small" type="button" data-leave>${f(copy.leave)}</button></span>
        </div>
        ${meetingBox()}`);
      mountMeeting(root, join, { onLeave: ended, onProblem: (e) => problem('script', e.message) });
    } catch (e) {
      const err = /** @type {Error & { code?: string }} */ (e);
      if (err.code === 'not_admitted') location.replace(`/visit/${id}/waiting?t=${encodeURIComponent(token)}`);
      else if (err.code === 'payment_required') payment();
      else problem(err.code, err.message);
    }
  }

  // Unpaid: the payment step. Back from Stripe Checkout (?checkout=1) the booking is asked for again every few seconds
  // (the Stripe webhook, or the kit asking Stripe, marks it paid), then the meeting opens.
  const payState = { busy: false, redirecting: false, error: '' };
  /** @type {{ booking: any, session: any } | null} */
  let unpaid = null;
  const drawPayment = () => {
    if (!unpaid || !payCopy) return;
    show(root, html`<div class="card pay-card">
      <h1 style="font-size: 26px">${f(copy.title)}</h1>
      <p class="muted">${unpaid.session.title} · ${formatTime(unpaid.session.startsAt, kit.timezone || 'UTC')}</p>
      ${payStep({ booking: unpaid.booking, copy: payCopy, payments: kit.payments, ...payState })}
    </div>`);
  };
  async function payment() {
    try {
      unpaid = await api(`/api/kit/bookings/${encodeURIComponent(id)}`, { headers });
      if (unpaid?.booking.paymentStatus !== 'unpaid' || !payCopy) { join(); return; }
      drawPayment();
      if (param('checkout') && checks++ < 20) later(4000, payment);
    } catch (e) {
      problem(/** @type {any} */ (e).code, /** @type {Error} */ (e).message);
    }
  }

  on(root, 'click', '[data-leave]', ended);
  on(root, 'click', '[data-pay]', async () => {
    Object.assign(payState, { busy: true, error: '' });
    drawPayment();
    try {
      const r = await pay({ id, token, returnPath: `/visit/${id}?checkout=1` });
      if (r.redirecting) { payState.redirecting = true; drawPayment(); return; }
      join();
    } catch (e) {
      Object.assign(payState, { busy: false, error: /** @type {Error} */ (e).message });
      drawPayment();
    }
  });

  const shop = document.querySelector('[data-shop-root]');
  await Promise.all([join(), shop && kit.payments?.mode === 'products' ? mountShop(shop, kit, { compact: true }) : null]);
}
