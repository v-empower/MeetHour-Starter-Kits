// Waiting room: the booking, check-in, the payment step of paid bookings and the demo note. The status box asks the
// server again every 4 seconds (204 when nothing changed, so the page and the keyboard focus stay as they are); once
// the host admits the guest (use cases with admit) the answer opens the meeting page. It also picks up a Stripe payment
// when the guest comes back from Stripe Checkout.
import { createHash } from 'node:crypto';
import { fill, mode, useCase, vars } from '../lib/kit.js';
import { paidBookings, payments } from '../lib/service.js';
import { attrs, html } from './html.js';
import { layout } from './layout.js';
import { formatTime, paidLine, payStep } from './parts.js';

/**
 * @typedef {{ booking: Record<string, any>, session: Record<string, any> }} BookingView
 * @typedef {{ id: string, token: string, data: BookingView | null, error?: string | null, payError?: string | null,
 *   back?: boolean }} WaitingState back: the guest came back from Stripe Checkout
 */

const visitUrl = (/** @type {string} */ id, /** @type {string} */ token) => `/visit/${id}?t=${encodeURIComponent(token)}`;

/** The status box's content (no poll attributes). @param {WaitingState} s */
function statusBody({ id, token, data, error = null, payError = null, back = false }) {
  if (!data) return html`<div class="alert error" role="alert">${error ?? 'This booking was not found.'}</div>`;
  const u = useCase();
  const copy = { ...u.copy.waiting, done: u.copy.book.done ?? '', doneText: u.copy.book.doneText ?? '' };
  const pay = paidBookings() ? u.copy.pay ?? {} : null;
  const { booking, session } = data;
  const f = (/** @type {string | undefined} */ s) => fill(s, { ...vars(), time: formatTime(session.startsAt), title: session.title });
  const waiting = booking.status === 'waiting';
  const unpaid = booking.paymentStatus === 'unpaid' && Boolean(pay);
  const payBox = unpaid && pay ? payStep({
    booking, copy: pay, payments: payments(), error: payError, back,
    post: { 'hx-post': `/visit/${id}/pay`, 'hx-vals': { from: 'waiting' }, 'hx-target': '#waiting-status', 'hx-swap': 'outerHTML' },
  }) : null;
  const checkin = attrs({ 'hx-post': `/visit/${id}/checkin`, 'hx-target': '#waiting-status', 'hx-swap': 'outerHTML', 'hx-disabled-elt': 'this' });
  const status = u.admit
    ? html`<h1 style="font-size: 30px">${f(copy.title)}</h1>
    ${waiting && !unpaid && html`<div class="pulse" aria-hidden="true"></div>`}
    <p class="muted">${waiting ? f(copy.text) : f(copy.doneText)}</p>
    ${payBox}
    ${!waiting ? html`<button class="${unpaid ? 'btn ghost' : 'btn'}" type="button" data-checkin${checkin}>${f(copy.checkin)}</button>` : html`<span class="badge wait">${f(copy.title)}</span>`}`
    : html`<h1 style="font-size: 30px">${f(copy.done)}</h1>
    <p class="muted">${f(copy.doneText)}</p>
    ${payBox}
    ${!unpaid && html`<a class="btn" href="${visitUrl(id, token)}">${f(copy.checkin)}</a>`}`;
  // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
  const demoNote = mode() === 'demo' ? u.copy.demo?.booked ?? null : null;
  return html`<section class="card" aria-live="polite">
    ${status}
    ${demoNote && html`<p class="pay-note" style="margin-top: 16px">${demoNote}</p>`}
    ${error && html`<div class="alert error" role="alert" style="margin-top: 14px">${error}</div>`}
  </section>
  <aside class="card">
    <h2 style="font-size: 20px">${session.title}</h2>
    <div class="kv">
      <span class="muted">When</span><span>${formatTime(session.startsAt)}</span>
      <span class="muted">Length</span><span>${session.durationMin} min</span>
      <span class="muted">Name</span><span>${booking.name}</span>
      ${pay && booking.paymentStatus === 'paid' && html`<span class="muted">${pay.title}</span><span>${paidLine(booking, pay)}</span>`}
    </div>
    ${copy.tips?.length > 0 && html`<ul class="tips" style="margin-top: 16px">${copy.tips.map((/** @type {string} */ t) => html`<li>${t}</li>`)}</ul>`}
    <p class="muted" style="font-size: 14px">Keep this link to come back: it is your private ${vars().noun} link.</p>
  </aside>`;
}

/**
 * The status box. Its poll carries a hash of what it shows (v): the server answers 204 while that is unchanged.
 * @param {WaitingState} s
 * @returns {{ markup: import('./html.js').Html, version: string }}
 */
export function waitingStatus(s) {
  const body = statusBody(s);
  const version = createHash('sha256').update(body.value).digest('hex').slice(0, 16);
  const poll = s.data ? { 'hx-get': `/visit/${s.id}/waiting/status?v=${version}`, 'hx-trigger': 'every 4s', 'hx-swap': 'outerHTML' } : {};
  return { markup: html`<div class="layout-2" id="waiting-status"${attrs(poll)}>${body}</div>`, version };
}

/** @param {WaitingState} s */
export function waitingPage(s) {
  return layout({
    title: 'Waiting room',
    body: html`<div class="page"><div class="wrap">
  <div id="waiting"${attrs({ 'hx-headers': { 'X-Booking-Token': s.token } })}>${waitingStatus(s).markup}</div>
</div></div>`,
  });
}
