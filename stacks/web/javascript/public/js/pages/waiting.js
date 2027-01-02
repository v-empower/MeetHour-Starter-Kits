// Waiting room (/visit/<booking id>/waiting?t=<guest token>): the booking, checking in, and the way into the meeting:
//  - use cases with admit (telehealth, support ...): the guest checks in and the page opens the meeting as soon as the
//    host admits them;
//  - the others: "Join now" opens the meeting page (the kit API allows joining from shortly before the start).
// Paid bookings show the payment step first. The page asks for the booking again every 4 seconds (which also picks up
// a Stripe payment when the guest comes back from Stripe Checkout).
import { api, bookingToken, config, every, fill, formatTime, go, html, on, pathId, show, vars } from '../kit.js';
import { frame } from '../layout.js';
import { paidLine, pay, payStep } from '../payment.js';

export async function start() {
  const kit = await config();
  frame(kit);
  const u = kit.useCase;
  const id = pathId();
  const token = bookingToken(id);
  const headers = { 'X-Booking-Token': token };
  const admit = Boolean(u.admit);
  const timezone = kit.timezone || 'UTC';
  // The waiting room's texts, with the booking confirmation's ("Your seat is saved").
  const copy = { ...u.copy.waiting, done: u.copy.book.done ?? '', doneText: u.copy.book.doneText ?? '' };
  const payCopy = kit.payments?.mode === 'booking' ? u.copy.pay : null;
  // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
  const demoNote = kit.mode === 'demo' ? u.copy.demo?.booked ?? null : null;
  const root = /** @type {Element} */ (document.getElementById('waiting'));

  /** @type {{ booking: any, session: any } | null} */
  let data = null;
  let error = '';
  let shown = '';
  let leaving = false;
  const payState = { busy: false, redirecting: false, error: '' };

  const f = (/** @type {string} */ s) => fill(s, { ...vars(kit), time: data ? formatTime(data.session.startsAt, timezone) : '', title: data ? data.session.title : '' });
  const join = () => { leaving = true; go(`/visit/${id}?t=${encodeURIComponent(token)}`); };

  async function refresh() {
    if (leaving) return;
    try {
      data = await api(`/api/kit/bookings/${encodeURIComponent(id)}`, { headers });
      if (admit && ['admitted', 'joined'].includes(data.booking.status) && data.booking.paymentStatus !== 'unpaid') join();
    } catch (e) {
      error = /** @type {Error} */ (e).message;
    }
    render();
  }

  function render() {
    const key = JSON.stringify([data, error, payState]);
    if (key === shown) return; // nothing changed: keep the page (and the keyboard focus) as it is
    shown = key;
    if (error && !data) { show(root, html`<div class="alert error" role="alert">${error}</div>`); return; }
    if (!data) { show(root, html`<p class="muted">Loading…</p>`); return; }
    const { booking, session } = data;
    const waiting = booking.status === 'waiting';
    const unpaid = booking.paymentStatus === 'unpaid' && payCopy;
    // Paid bookings: the payment step until it is paid (the seat is held meanwhile); joining needs it paid.
    const payment = unpaid ? payStep({ booking, copy: payCopy, payments: kit.payments, ...payState }) : null;
    const status = admit
      ? html`<h1 style="font-size: 30px">${f(copy.title)}</h1>
        ${waiting && !unpaid ? html`<div class="pulse" aria-hidden="true"></div>` : null}
        <p class="muted">${waiting ? f(copy.text) : f(copy.doneText)}</p>
        ${payment}
        ${!waiting ? html`<button class="${unpaid ? 'btn ghost' : 'btn'}" type="button" data-checkin>${f(copy.checkin)}</button>` : html`<span class="badge wait">${f(copy.title)}</span>`}`
      : html`<h1 style="font-size: 30px">${f(copy.done)}</h1>
        <p class="muted">${f(copy.doneText)}</p>
        ${payment}
        ${unpaid ? null : html`<button class="btn" type="button" data-join>${f(copy.checkin)}</button>`}`;
    show(root, html`<div class="layout-2">
      <section class="card" aria-live="polite">
        ${status}
        ${demoNote ? html`<p class="pay-note" style="margin-top: 16px">${demoNote}</p>` : null}
        ${error ? html`<div class="alert error" role="alert" style="margin-top: 14px">${error}</div>` : null}
      </section>
      <aside class="card">
        <h2 style="font-size: 20px">${session.title}</h2>
        <div class="kv">
          <span class="muted">When</span><span>${formatTime(session.startsAt, timezone)}</span>
          <span class="muted">Length</span><span>${session.durationMin} min</span>
          <span class="muted">Name</span><span>${booking.name}</span>
          ${payCopy && booking.paymentStatus === 'paid' ? html`<span class="muted">${payCopy.title}</span><span>${paidLine(booking, payCopy)}</span>` : null}
        </div>
        ${copy.tips?.length ? html`<ul class="tips" style="margin-top: 16px">${copy.tips.map((/** @type {string} */ t) => html`<li>${t}</li>`)}</ul>` : null}
        <p class="muted" style="font-size: 14px">Keep this link to come back: it is your private ${u.session.noun} link.</p>
      </aside>
    </div>`);
  }

  // Check in (admit use cases): the host sees the guest as waiting.
  on(root, 'click', '[data-checkin]', async () => {
    await api(`/api/kit/bookings/${encodeURIComponent(id)}/checkin`, { method: 'POST', headers }).catch((e) => { error = e.message; });
    refresh();
  });
  on(root, 'click', '[data-join]', join);
  on(root, 'click', '[data-pay]', async () => {
    Object.assign(payState, { busy: true, error: '' });
    render();
    try {
      const r = await pay({ id, token, returnPath: `/visit/${id}/waiting?checkout=1` });
      if (r.redirecting) { leaving = true; Object.assign(payState, { redirecting: true }); render(); return; }
      if (data) data = { ...data, booking: r.booking };
      payState.busy = false;
    } catch (e) {
      Object.assign(payState, { busy: false, error: /** @type {Error} */ (e).message });
    }
    render();
  });

  await refresh();
  every(4000, refresh);
}
