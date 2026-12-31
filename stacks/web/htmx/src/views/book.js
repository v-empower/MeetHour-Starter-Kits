// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support). Picking a
// day, a time or a session asks the server for the picker again with that choice pressed (GET /book/picker); the form
// posts to /book, which answers the details card with its error (422) or sends the browser to the waiting room.
import { env, fill, useCase, vars } from '../lib/kit.js';
import { attrs, html } from './html.js';
import { layout } from './layout.js';
import { formatTime } from './parts.js';

/** @typedef {{ startsAt: string, available: boolean }} Slot */
/** @typedef {{ id: string, title: string, startsAt: string, durationMin: number, seatsLeft: number }} SessionView */
/**
 * What the picker shows: one_to_one: the next 7 weekdays, the chosen day's slots and the chosen time; group / webinar:
 * the sessions and the chosen one; queue: nothing.
 * @typedef {{ flow: 'one_to_one', days: string[], day: string, slots: Slot[], at: string }
 *   | { flow: 'group' | 'webinar', sessions: SessionView[], pick: string }
 *   | { flow: 'queue' }} Picker
 */

const f = (/** @type {string | undefined} */ s, extra = {}) => fill(s, { ...vars(), ...extra });

const swap = (/** @type {string} */ query) => attrs({ 'hx-get': `/book/picker?${query}`, 'hx-target': '#picker', 'hx-swap': 'outerHTML' });

/** "Mon" and "5 Jan" for a YYYY-MM-DD day. */
function dayLabel(/** @type {string} */ day) {
  const d = new Date(`${day}T12:00:00Z`);
  return {
    weekday: d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }),
    date: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
  };
}

/** @param {Picker} p @param {boolean} [oob] answer it out of band (next to the details card after a refused booking) */
export function picker(p, oob = false) {
  const swapOob = attrs({ 'hx-swap-oob': oob ? 'true' : null });
  const copy = useCase().copy.book;
  if (p.flow === 'one_to_one') {
    const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: env.timezone });
    return html`<section class="card" aria-labelledby="slots-title" id="picker"${swapOob}>
  <h2 id="slots-title" style="font-size: 20px">${f(copy.slots ?? '')}</h2>
  <div class="days" role="group" aria-label="Day">
    ${p.days.map((d) => {
      const label = dayLabel(d);
      return html`<button type="button" class="day" id="day-${d}" aria-pressed="${String(p.day === d)}" data-day="${d}"${swap(`date=${d}`)}><small>${label.weekday}</small>${label.date}</button>`;
    })}
  </div>
  <div data-slots>
    ${p.slots.length === 0
      ? html`<p class="muted">${f(copy.noSlots)}</p>`
      : html`<div class="slots" role="group" aria-label="Time">
      ${p.slots.map((s, i) => html`<button type="button" class="slot" id="slot-${i}"${attrs({ disabled: !s.available })} aria-pressed="${String(p.at === s.startsAt)}" data-at="${s.startsAt}"${swap(`date=${p.day}&at=${encodeURIComponent(s.startsAt)}`)}>${time.format(new Date(s.startsAt))}</button>`)}
    </div>`}
  </div>
  <p class="muted" style="margin-top: 12px; font-size: 14px">Times in ${env.timezone}.</p>
  <input type="hidden" name="startsAt" value="${p.at}">
</section>`;
  }
  if (p.flow === 'group' || p.flow === 'webinar') {
    return html`<section class="card" aria-labelledby="sessions-title" id="picker"${swapOob}>
  <h2 id="sessions-title" style="font-size: 20px">${f(vars().nounPlural)}</h2>
  <div data-sessions>
    ${p.sessions.length === 0
      ? html`<p class="muted">Nothing scheduled yet.</p>`
      : html`<div class="list" role="group">
      ${p.sessions.map((s) => html`<button type="button" class="row session-pick" id="session-${s.id}" style="text-align: left; font: inherit; color: inherit; cursor: ${s.seatsLeft ? 'pointer' : 'not-allowed'};" aria-pressed="${String(p.pick === s.id)}"${attrs({ disabled: !s.seatsLeft })} data-session="${s.id}"${swap(`session=${encodeURIComponent(s.id)}`)}>
        <span class="who"><strong>${s.title}</strong><span class="muted">${formatTime(s.startsAt)} · ${s.durationMin} min</span></span>
        <span class="badge">${s.seatsLeft ? f(copy.seats || '{count} seats left', { count: s.seatsLeft }) : f(copy.full || 'Full')}</span>
      </button>`)}
    </div>`}
  </div>
  <input type="hidden" name="sessionId" value="${p.pick}">
</section>`;
  }
  return html``;
}

/**
 * The details card (name, e-mail, notes and the submit button), with the error of a refused booking.
 * @param {{ error?: string | null, values?: Record<string, string> }} o
 */
export function details({ error = null, values = {} } = {}) {
  const u = useCase();
  const copy = u.copy.book;
  const hasPicker = u.flow !== 'queue';
  return html`<section class="card" aria-label="Your details" data-details id="details"${attrs({ style: hasPicker ? null : 'max-width: 560px' })}>
  ${error && html`<div class="alert error" role="alert">${error}</div>`}
  <div class="field"><label for="name">${f(copy.name ?? 'Your name')}</label><input class="input" id="name" name="name" autocomplete="name" required maxlength="60" value="${values.name ?? ''}"></div>
  <div class="field"><label for="email">${f(copy.email ?? 'E-mail')}</label><input class="input" id="email" name="email" type="email" autocomplete="email"${attrs({ required: u.flow !== 'queue' })} value="${values.email ?? ''}"></div>
  ${copy.notes && html`<div class="field"><label for="notes">${f(copy.notes)}</label><textarea class="input" id="notes" name="notes" maxlength="500">${values.notes ?? ''}</textarea></div>`}
  <button class="btn" type="submit" style="width: 100%">${f(copy.submit ?? 'Book')}</button>
</section>`;
}

/** @param {{ picker: Picker }} o */
export function bookPage({ picker: p }) {
  const u = useCase();
  const copy = u.copy.book;
  const hasPicker = u.flow !== 'queue';
  return layout({
    title: 'Book',
    body: html`<div class="page"><div class="wrap">
  <div class="page-head"><div><h1>${fill(u.flow === 'queue' ? u.copy.cta : copy.title)}</h1><p class="muted" style="margin: 8px 0 0">${f(copy.intro ?? '')}</p></div></div>
  <form id="book-form"${attrs({ class: hasPicker ? 'layout-2' : null })} novalidate hx-post="/book" hx-target="#details" hx-swap="outerHTML" hx-disabled-elt="find button[type=submit]" hx-disinherit="*">
    ${picker(p)}
    ${details()}
  </form>
</div></div>`,
  });
}
