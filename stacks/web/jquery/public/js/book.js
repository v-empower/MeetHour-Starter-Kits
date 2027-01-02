// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support). Loads the
// times or sessions from the kit API, sends the booking, and opens the guest's waiting room.
(function ($) {
  'use strict';
  const { api, el, formatTime, rememberBooking } = window.Kit;

  Kit.page((kit) => {
    const u = kit.useCase;
    const f = kit.f;
    const flow = u.flow;
    const copy = u.copy.book;
    const timezone = kit.timezone;
    const picker = flow === 'one_to_one' || flow === 'group' || flow === 'webinar';
    let pick = '';
    let busy = false;

    // The page, as on the other kit stacks.
    const $submit = el('button', { class: 'btn', type: 'submit', css: { width: '100%' } }, f(copy.submit || 'Book'));
    const $details = el('section', { class: 'card', 'aria-label': 'Your details', 'data-details': '', css: picker ? null : { maxWidth: '560px' } },
      el('div', { class: 'field' }, el('label', { for: 'name' }, f(copy.name || 'Your name')),
        el('input', { class: 'input', id: 'name', name: 'name', autocomplete: 'name', required: true, maxlength: '60' })),
      el('div', { class: 'field' }, el('label', { for: 'email' }, f(copy.email || 'E-mail')),
        el('input', { class: 'input', id: 'email', name: 'email', type: 'email', autocomplete: 'email', required: flow !== 'queue' })),
      copy.notes ? el('div', { class: 'field' }, el('label', { for: 'notes' }, f(copy.notes)), el('textarea', { class: 'input', id: 'notes', name: 'notes', maxlength: '500' })) : null,
      $submit);
    const $days = el('div', { class: 'days', role: 'group', 'aria-label': 'Day', 'data-days': '' });
    const $slots = el('div', { 'data-slots': '' }, el('p', { class: 'muted' }, 'Loading…'));
    const $sessions = el('div', { 'data-sessions': '' }, el('p', { class: 'muted' }, 'Loading…'));
    const $form = el('form', { id: 'book-form', class: picker ? 'layout-2' : null, novalidate: true },
      flow === 'one_to_one' ? el('section', { class: 'card', 'aria-labelledby': 'slots-title' },
        el('h2', { id: 'slots-title', css: { fontSize: '20px' } }, f(copy.slots || '')),
        $days, $slots,
        el('p', { class: 'muted', css: { marginTop: '12px', fontSize: '14px' } }, `Times in ${timezone}.`)) : null,
      flow === 'group' || flow === 'webinar' ? el('section', { class: 'card', 'aria-labelledby': 'sessions-title' },
        el('h2', { id: 'sessions-title', css: { fontSize: '20px' } }, f(kit.vars.nounPlural)),
        $sessions) : null,
      $details);
    $('#book').replaceWith(el('div', { id: 'book' },
      el('div', { class: 'page-head' }, el('div', null,
        el('h1', null, f(flow === 'queue' ? u.copy.cta : copy.title)),
        el('p', { class: 'muted', css: { margin: '8px 0 0' } }, f(copy.intro || '')))),
      $form));

    function setError(message) {
      $details.children('.alert').remove();
      if (message) $details.prepend(el('div', { class: 'alert error', role: 'alert' }, message));
    }

    /** Mark the pressed button of a group (days, times, sessions) without rebuilding it. */
    function press($group, attr, value) {
      $group.find(`[${attr}]`).each(function () { $(this).attr('aria-pressed', String($(this).attr(attr) === value)); });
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

    if (flow === 'one_to_one') {
      const days = nextDays(7);
      let day = ymd(days[0]);
      let seq = 0;

      const loadSlots = () => {
        const mine = ++seq;
        $slots.empty().append(el('p', { class: 'muted' }, 'Loading…'));
        api(`/api/kit/slots?date=${day}`).then((r) => {
          if (mine !== seq) return;
          if (r.slots.length === 0) { $slots.empty().append(el('p', { class: 'muted' }, f(copy.noSlots))); return; }
          const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: timezone });
          const $group = el('div', { class: 'slots', role: 'group', 'aria-label': 'Time' }, r.slots.map((s) => el('button', {
            type: 'button', class: 'slot', disabled: !s.available, 'aria-pressed': pick === s.startsAt, 'data-at': s.startsAt,
            on: { click: () => { pick = s.startsAt; press($group, 'data-at', pick); } },
          }, time.format(new Date(s.startsAt)))));
          $slots.empty().append($group);
        }).catch((e) => { if (mine === seq) setError(e.message); });
      };

      $days.append(days.map((d) => el('button', {
        type: 'button', class: 'day', 'aria-pressed': day === ymd(d), 'data-day': ymd(d),
        on: { click: () => { day = ymd(d); pick = ''; press($days, 'data-day', day); loadSlots(); } },
      }, el('small', null, d.toLocaleDateString(undefined, { weekday: 'short' })), d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))));
      loadSlots();
    } else if (flow === 'group' || flow === 'webinar') {
      api('/api/kit/sessions').then((r) => {
        pick = (r.sessions.find((s) => s.seatsLeft > 0) || {}).id || '';
        if (r.sessions.length === 0) { $sessions.empty().append(el('p', { class: 'muted' }, 'Nothing scheduled yet.')); return; }
        const $list = el('div', { class: 'list', role: 'group' }, r.sessions.map((s) => el('button', {
          type: 'button', class: 'row session-pick',
          css: { textAlign: 'left', font: 'inherit', color: 'inherit', cursor: s.seatsLeft ? 'pointer' : 'not-allowed' },
          'aria-pressed': pick === s.id, disabled: !s.seatsLeft, 'data-session': s.id,
          on: { click: () => { pick = s.id; press($list, 'data-session', pick); } },
        },
        el('span', { class: 'who' }, el('strong', null, s.title), el('span', { class: 'muted' }, `${formatTime(s.startsAt, timezone)} · ${s.durationMin} min`)),
        el('span', { class: 'badge' }, s.seatsLeft ? f(copy.seats || '{count} seats left', { count: s.seatsLeft }) : f(copy.full || 'Full')))));
        $sessions.empty().append($list);
      }).catch((e) => setError(e.message));
    }

    $form.on('submit', (e) => {
      e.preventDefault();
      if (busy) return;
      setError('');
      const body = { name: String($form.find('#name').val() || ''), email: String($form.find('#email').val() || ''), notes: String($form.find('#notes').val() || '') };
      if (flow === 'one_to_one') body.startsAt = pick;
      if (flow === 'group' || flow === 'webinar') body.sessionId = pick;
      if (flow !== 'queue' && !pick) { setError(flow === 'one_to_one' ? 'Please pick a time.' : 'Please pick a session.'); return; }
      busy = true;
      const label = $submit.text();
      $submit.prop('disabled', true).text('Please wait…');
      api('/api/kit/bookings', { method: 'POST', body }).then((r) => {
        rememberBooking(r.booking.id, r.guestToken);
        Kit.go(`/visit/${r.booking.id}/waiting?t=${encodeURIComponent(r.guestToken)}`);
      }).catch((err) => {
        setError(err.message);
        busy = false;
        $submit.prop('disabled', false).text(label);
      });
    });
  });
})(jQuery);
