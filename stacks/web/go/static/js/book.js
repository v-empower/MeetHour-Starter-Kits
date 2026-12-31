// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
(function () {
  'use strict';
  const { api, fill, formatTime, h, rememberBooking } = window.Kit;
  const page = window.Kit.data(); // { flow, copy, vars, timezone }
  const { flow, copy, vars, timezone } = page;
  const f = (s, extra = {}) => fill(s, { ...vars, ...extra });
  const form = document.getElementById('book-form');
  const details = form.querySelector('[data-details]');
  const submit = details.querySelector('button[type="submit"]');
  const submitText = submit.textContent;
  let pick = '';
  let busy = false;

  function setError(message) {
    const old = details.querySelector(':scope > .alert');
    if (old) old.remove();
    if (message) details.prepend(h('div', { class: 'alert error', role: 'alert' }, message));
  }

  function nextDays(count) {
    const out = [];
    const d = new Date();
    while (out.length < count) {
      if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d));
      d.setDate(d.getDate() + 1);
    }
    return out;
  }

  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  /** Mark the pressed button of a group (days, times, sessions) without rebuilding it. */
  function press(group, attr, value) {
    for (const b of group.querySelectorAll(`[${attr}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(attr) === value));
  }

  if (flow === 'one_to_one') {
    const days = nextDays(7);
    let day = ymd(days[0]);
    let seq = 0;
    const daysEl = form.querySelector('[data-days]');
    const slotsEl = form.querySelector('[data-slots]');

    const loadSlots = async () => {
      const mine = ++seq;
      slotsEl.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
      try {
        const r = await api(`/api/kit/slots?date=${day}`);
        if (mine !== seq) return;
        if (r.slots.length === 0) { slotsEl.replaceChildren(h('p', { class: 'muted' }, f(copy.noSlots))); return; }
        const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: timezone });
        const group = h('div', { class: 'slots', role: 'group', 'aria-label': 'Time' }, r.slots.map((s) => h('button', {
          type: 'button', class: 'slot', disabled: !s.available, 'aria-pressed': pick === s.startsAt, 'data-at': s.startsAt,
          onclick: () => { pick = s.startsAt; press(group, 'data-at', pick); },
        }, time.format(new Date(s.startsAt)))));
        slotsEl.replaceChildren(group);
      } catch (e) {
        if (mine === seq) setError(e.message);
      }
    };

    daysEl.replaceChildren(...days.map((d) => h('button', {
      type: 'button', class: 'day', 'aria-pressed': day === ymd(d), 'data-day': ymd(d),
      onclick: () => { day = ymd(d); pick = ''; press(daysEl, 'data-day', day); loadSlots(); },
    }, h('small', null, d.toLocaleDateString(undefined, { weekday: 'short' })), d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))));
    loadSlots();
  } else if (flow === 'group' || flow === 'webinar') {
    const sessionsEl = form.querySelector('[data-sessions]');
    api('/api/kit/sessions').then((r) => {
      pick = (r.sessions.find((s) => s.seatsLeft > 0) || {}).id || '';
      if (r.sessions.length === 0) { sessionsEl.replaceChildren(h('p', { class: 'muted' }, 'Nothing scheduled yet.')); return; }
      const list = h('div', { class: 'list', role: 'group' }, r.sessions.map((s) => h('button', {
        type: 'button', class: 'row session-pick',
        style: { textAlign: 'left', font: 'inherit', color: 'inherit', cursor: s.seatsLeft ? 'pointer' : 'not-allowed' },
        'aria-pressed': pick === s.id, disabled: !s.seatsLeft, 'data-session': s.id,
        onclick: () => { pick = s.id; press(list, 'data-session', pick); },
      },
      h('span', { class: 'who' }, h('strong', null, s.title), h('span', { class: 'muted' }, `${formatTime(s.startsAt, timezone)} · ${s.durationMin} min`)),
      h('span', { class: 'badge' }, s.seatsLeft ? f(copy.seats || '{count} seats left', { count: s.seatsLeft }) : f(copy.full || 'Full')))));
      sessionsEl.replaceChildren(list);
    }).catch((e) => setError(e.message));
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    const data = new FormData(form);
    const body = { name: String(data.get('name') || ''), email: String(data.get('email') || ''), notes: String(data.get('notes') || '') };
    if (flow === 'one_to_one') body.startsAt = pick;
    if (flow === 'group' || flow === 'webinar') body.sessionId = pick;
    if (flow !== 'queue' && !pick) { setError(flow === 'one_to_one' ? 'Please pick a time.' : 'Please pick a session.'); return; }
    busy = true;
    submit.disabled = true;
    submit.textContent = 'Please wait…';
    try {
      const r = await api('/api/kit/bookings', { method: 'POST', body: JSON.stringify(body) });
      rememberBooking(r.booking.id, r.guestToken);
      location.href = `/visit/${r.booking.id}/waiting?t=${encodeURIComponent(r.guestToken)}`;
    } catch (err) {
      setError(err.message);
      busy = false;
      submit.disabled = false;
      submit.textContent = submitText;
    }
  });
})();
