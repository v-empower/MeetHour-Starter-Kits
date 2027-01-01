// Booking, the use case's way (its "flow"):
//  - one_to_one: pick a day and a free time (GET /api/kit/slots), e.g. a video visit;
//  - group / webinar: pick a session from the timetable (GET /api/kit/sessions), e.g. a class or a webinar;
//  - queue: just a name (e-mail optional), e.g. support.
// Sending the form books (POST /api/kit/bookings) and opens the waiting room with the guest's private token.
import { api, config, fill, formatTime, go, html, on, rememberBooking, show, vars } from '../kit.js';
import { frame } from '../layout.js';

export async function start() {
  const kit = await config();
  frame(kit);
  const u = kit.useCase;
  const flow = u.flow;
  const copy = u.copy.book;
  const timezone = kit.timezone || 'UTC';
  const f = (/** @type {string} */ s, extra = {}) => fill(s, { ...vars(kit), ...extra });
  const picker = ['one_to_one', 'group', 'webinar'].includes(flow);
  const root = /** @type {Element} */ (document.getElementById('book'));

  show(root, html`
    <div class="page-head"><div><h1>${f(flow === 'queue' ? u.copy.cta : copy.title)}</h1><p class="muted" style="margin: 8px 0 0">${f(copy.intro ?? '')}</p></div></div>
    <form id="book-form" class="${picker ? 'layout-2' : ''}" novalidate>
      ${flow === 'one_to_one' ? html`<section class="card" aria-labelledby="slots-title">
        <h2 id="slots-title" style="font-size: 20px">${f(copy.slots ?? '')}</h2>
        <div class="days" role="group" aria-label="Day" data-days></div>
        <div data-slots><p class="muted">Loading…</p></div>
        <p class="muted" style="margin-top: 12px; font-size: 14px">Times in ${timezone}.</p>
      </section>` : null}
      ${flow === 'group' || flow === 'webinar' ? html`<section class="card" aria-labelledby="sessions-title">
        <h2 id="sessions-title" style="font-size: 20px">${f(u.session.nounPlural)}</h2>
        <div data-sessions><p class="muted">Loading…</p></div>
      </section>` : null}
      <section class="card" aria-label="Your details" data-details ${picker ? '' : html`style="max-width: 560px"`}>
        <div data-error></div>
        <div class="field"><label for="name">${f(copy.name ?? 'Your name')}</label><input class="input" id="name" name="name" autocomplete="name" required maxlength="60"></div>
        <div class="field"><label for="email">${f(copy.email ?? 'E-mail')}</label><input class="input" id="email" name="email" type="email" autocomplete="email" ${flow !== 'queue' ? 'required' : ''}></div>
        ${copy.notes ? html`<div class="field"><label for="notes">${f(copy.notes)}</label><textarea class="input" id="notes" name="notes" maxlength="500"></textarea></div>` : null}
        <button class="btn" type="submit" style="width: 100%">${f(copy.submit ?? 'Book')}</button>
      </section>
    </form>`);

  const form = /** @type {HTMLFormElement} */ (root.querySelector('#book-form'));
  const errorBox = /** @type {Element} */ (root.querySelector('[data-error]'));
  const submit = /** @type {HTMLButtonElement} */ (form.querySelector('button[type="submit"]'));
  const submitText = submit.textContent;
  let pick = ''; // the chosen time (one_to_one) or session id (group, webinar)
  let busy = false;

  const setError = (/** @type {string} */ message) => show(errorBox, message ? html`<div class="alert error" role="alert">${message}</div>` : '');

  /** Mark the pressed button of a group (days, times, sessions) without drawing it again. */
  const press = (/** @type {Element} */ group, /** @type {string} */ attr, /** @type {string} */ value) => {
    for (const b of group.querySelectorAll(`[${attr}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(attr) === value));
  };

  if (flow === 'one_to_one') {
    const days = nextWeekdays(7);
    let day = ymd(days[0]);
    let seq = 0;
    const daysEl = /** @type {Element} */ (form.querySelector('[data-days]'));
    const slotsEl = /** @type {Element} */ (form.querySelector('[data-slots]'));
    const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: timezone });

    const loadSlots = async () => {
      const mine = ++seq; // a quicker click on another day wins
      show(slotsEl, html`<p class="muted">Loading…</p>`);
      try {
        const r = await api(`/api/kit/slots?date=${day}`);
        if (mine !== seq) return;
        if (r.slots.length === 0) { show(slotsEl, html`<p class="muted">${f(copy.noSlots)}</p>`); return; }
        show(slotsEl, html`<div class="slots" role="group" aria-label="Time">${r.slots.map((/** @type {any} */ s) => html`<button type="button" class="slot"
          ${s.available ? '' : 'disabled'} aria-pressed="${pick === s.startsAt}" data-at="${s.startsAt}">${time.format(new Date(s.startsAt))}</button>`)}</div>`);
      } catch (e) {
        if (mine === seq) setError(/** @type {Error} */ (e).message);
      }
    };

    show(daysEl, html`${days.map((d) => html`<button type="button" class="day" aria-pressed="${day === ymd(d)}" data-day="${ymd(d)}"><small>${d.toLocaleDateString(undefined, { weekday: 'short' })}</small>${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</button>`)}`);
    on(daysEl, 'click', '[data-day]', (button) => { day = button.dataset.day; pick = ''; press(daysEl, 'data-day', day); loadSlots(); });
    on(slotsEl, 'click', '[data-at]', (button) => { pick = button.dataset.at; press(slotsEl, 'data-at', pick); });
    loadSlots();
  } else if (flow === 'group' || flow === 'webinar') {
    const sessionsEl = /** @type {Element} */ (form.querySelector('[data-sessions]'));
    api('/api/kit/sessions').then((r) => {
      pick = (r.sessions.find((/** @type {any} */ s) => s.seatsLeft > 0) || {}).id || '';
      if (r.sessions.length === 0) { show(sessionsEl, html`<p class="muted">Nothing scheduled yet.</p>`); return; }
      show(sessionsEl, html`<div class="list" role="group">${r.sessions.map((/** @type {any} */ s) => html`<button type="button" class="row session-pick"
        style="text-align: left; font: inherit; color: inherit; cursor: ${s.seatsLeft ? 'pointer' : 'not-allowed'}" aria-pressed="${pick === s.id}" ${s.seatsLeft ? '' : 'disabled'} data-session="${s.id}">
        <span class="who"><strong>${s.title}</strong><span class="muted">${formatTime(s.startsAt, timezone)} · ${s.durationMin} min</span></span>
        <span class="badge">${s.seatsLeft ? f(copy.seats || '{count} seats left', { count: s.seatsLeft }) : f(copy.full || 'Full')}</span>
      </button>`)}</div>`);
    }).catch((e) => setError(e.message));
    on(sessionsEl, 'click', '[data-session]', (button) => { pick = button.dataset.session; press(sessionsEl, 'data-session', pick); });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    const data = new FormData(form);
    /** @type {Record<string, string>} */
    const body = { name: String(data.get('name') || ''), email: String(data.get('email') || ''), notes: String(data.get('notes') || '') };
    if (flow === 'one_to_one') body.startsAt = pick;
    if (flow === 'group' || flow === 'webinar') body.sessionId = pick;
    if (flow !== 'queue' && !pick) { setError(flow === 'one_to_one' ? 'Please pick a time.' : 'Please pick a session.'); return; }
    busy = true;
    submit.disabled = true;
    submit.textContent = 'Please wait…';
    try {
      const r = await api('/api/kit/bookings', { method: 'POST', body: JSON.stringify(body) });
      // The guest's private token: kept on this device and in the waiting room's link.
      rememberBooking(r.booking.id, r.guestToken);
      go(`/visit/${r.booking.id}/waiting?t=${encodeURIComponent(r.guestToken)}`);
    } catch (err) {
      setError(/** @type {Error} */ (err).message);
      busy = false;
      submit.disabled = false;
      submit.textContent = submitText;
    }
  });
}

/** The next count weekdays from today (this computer's calendar). */
function nextWeekdays(/** @type {number} */ count) {
  const out = [];
  const d = new Date();
  while (out.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

const ymd = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
