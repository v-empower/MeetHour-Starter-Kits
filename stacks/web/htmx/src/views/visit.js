// The meeting pages. Guests (/visit/{id}) join with their booking token; the host (/host/session/{id}) joins as
// moderator; the silent observer (/host/session/{id}/observe, quality review) watches with the read-only ghost toolbar.
// The page asks for the join as soon as it loads (hx-trigger="load"), and the answer is the meeting (embedded by
// public/js/meeting.js), the payment step of an unpaid booking, or why it could not open.
import { fill, useCase, vars } from '../lib/kit.js';
import { icon } from '../lib/icon.js';
import { payments } from '../lib/service.js';
import { attrs, html, raw } from './html.js';
import { layout } from './layout.js';
import { clock, formatTime, meetingSlot, payStep } from './parts.js';
import { shopPanel } from './shop.js';

const f = (/** @type {string | undefined} */ s) => fill(s, vars());

/** @param {{ id: string, token: string, shop: import('./shop.js').Shop | null, shopStatus?: import('./shop.js').ShopStatus }} o */
export function visitPage({ id, token, shop, shopStatus }) {
  return layout({
    title: 'Video call',
    scripts: ['js/meeting.js'],
    body: html`<div class="page"><div class="wrap">
  <div id="visit"${attrs({ 'hx-post': `/visit/${id}/join`, 'hx-trigger': 'load', 'hx-headers': { 'X-Booking-Token': token } })}><p class="muted">Getting your ${vars().noun} ready…</p></div>
  ${shop && shopPanel(shop, { compact: true, status: shopStatus })}
</div></div>`,
  });
}

/** The guest's meeting. @param {string} id @param {Record<string, any>} join */
export function guestMeeting(id, join) {
  const copy = useCase().copy.visit;
  return html`<div class="meeting-bar">
  <h1 style="font-size: 24px; margin: 0">${f(copy.title)}</h1>
  <span>${join.demo && html`<span class="badge wait">Demo meeting · ends ${clock(join.expiresAt)}</span>`} <button class="btn ghost small" type="button" hx-get="/visit/${id}/left" hx-target="#visit">${f(copy.leave)}</button></span>
</div>
${meetingSlot(join, { url: `/visit/${id}/left`, target: '#visit' })}`;
}

/** After the meeting (left or ended). */
export function meetingEnded() {
  return html`<div class="card" style="max-width: 560px">
  <h1 style="font-size: 28px">${f(useCase().copy.visit.ended)}</h1>
  <a class="btn" href="/">Back to home</a>
</div>`;
}

/**
 * An unpaid booking on the meeting page: the payment step, then the meeting. Back from Stripe Checkout (back: true) the
 * card asks every 4 seconds for a minute whether the payment has arrived (the Stripe webhook, or the kit asking Stripe).
 * @param {{ id: string, booking: Record<string, any>, session: Record<string, any>, error?: string | null,
 *   back?: boolean, since?: number | null }} o
 */
export function payCard({ id, booking, session, error = null, back = false, since = null }) {
  const u = useCase();
  const pay = u.copy.pay ?? {};
  return html`<div class="card pay-card"${attrs(since != null
    ? { 'hx-post': `/visit/${id}/join`, 'hx-vals': { since }, 'hx-trigger': 'every 4s', 'hx-target': '#visit' } : {})}>
  <h1 style="font-size: 26px">${f(u.copy.visit.title)}</h1>
  <p class="muted">${session.title} · ${formatTime(session.startsAt)}</p>
  ${payStep({ booking, copy: pay, payments: payments(), error, back,
    post: { 'hx-post': `/visit/${id}/pay`, 'hx-vals': { from: 'visit' }, 'hx-target': '#visit' } })}
</div>`;
}

/** The host's (moderator) or the silent observer's meeting. @param {Record<string, any>} join */
export function hostMeeting(join, observer = false) {
  const u = useCase();
  const o = u.copy.observer ?? {};
  return html`<div class="meeting-bar">
  ${observer
    ? html`<div class="observer-head"><span class="pay-tile" aria-hidden="true">${raw(icon('eye-off', 20))}</span><div><h1 style="font-size: 24px; margin: 0">${o.title}</h1><p class="muted" style="margin: 0">${o.hint}</p></div></div>`
    : html`<h1 style="font-size: 24px; margin: 0">${u.hostLabel} view</h1>`}
  <span>${join.demo && html`<span class="badge wait">Demo meeting</span>`} <a class="btn ghost small" href="/host">Back to dashboard</a></span>
</div>
${observer && join.observerVisible && html`<div class="alert" role="status">${o.visible}</div>`}
${meetingSlot(join, { url: '/host' })}`;
}

/** @param {{ id: string, observer: boolean }} o */
export function hostSessionPage({ id, observer }) {
  const u = useCase();
  return layout({
    title: observer ? u.copy.observer?.title ?? 'Observing' : 'Host',
    scripts: ['js/meeting.js'],
    body: html`<div class="page"><div class="wrap">
  <div id="visit"${attrs({ 'hx-post': `/host/session/${id}/${observer ? 'observe' : 'join'}`, 'hx-trigger': 'load' })}><p class="muted">Starting…</p></div>
</div></div>`,
  });
}
