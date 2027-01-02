// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
// admit) or when it is time to join (the rest). Paid bookings show the payment step first. Checks again every 4 seconds
// (which also picks up a Stripe payment when the guest comes back from Stripe Checkout).
(function ($) {
  'use strict';
  const { api, bookingToken, el, formatTime, param, pathId, payStep, paidLine } = window.Kit;

  Kit.page((kit) => {
    const u = kit.useCase;
    const id = pathId();
    const admit = Boolean(u.admit);
    const timezone = kit.timezone;
    const copy = $.extend({}, u.copy.waiting, { done: u.copy.book.done || '', doneText: u.copy.book.doneText || '' });
    const payCopy = kit.paidBookings ? u.copy.pay || {} : null;
    // Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
    const demoNote = kit.mode === 'demo' && u.copy.demo ? u.copy.demo.booked || null : null;
    const $root = $('#waiting');
    const token = bookingToken(id, param('t'));
    const headers = { 'X-Booking-Token': token };
    let data = null;
    let error = '';
    let shown = '';
    let leaving = false;

    const f = (s) => kit.f(s, { time: data ? formatTime(data.session.startsAt, timezone) : '', title: data ? data.session.title : '' });
    const go = () => { leaving = true; Kit.go(`/visit/${id}?t=${encodeURIComponent(token)}`); };

    function refresh() {
      if (leaving) return Promise.resolve();
      return api(`/api/kit/bookings/${id}`, { headers }).then((r) => {
        data = r;
        if (admit && ['admitted', 'joined'].indexOf(data.booking.status) !== -1 && data.booking.paymentStatus !== 'unpaid') go();
      }).catch((e) => { error = e.message; }).then(render);
    }

    function checkin() {
      api(`/api/kit/bookings/${id}/checkin`, { method: 'POST', headers }).catch((e) => { error = e.message; }).then(refresh);
    }

    function render() {
      const key = JSON.stringify([data, error]);
      if (key === shown) return; // nothing changed: keep the page (and the keyboard focus) as it is
      shown = key;
      if (error && !data) { $root.empty().append(el('div', { class: 'alert error', role: 'alert' }, error)); return; }
      if (!data) { $root.empty().append(el('p', { class: 'muted' }, 'Loading…')); return; }
      const waiting = data.booking.status === 'waiting';
      const unpaid = data.booking.paymentStatus === 'unpaid' && payCopy;
      // Paid bookings: the payment step until it is paid (the seat is held meanwhile); joining needs it paid.
      const pay = unpaid ? payStep({
        id, token, booking: data.booking, copy: payCopy, payments: kit.payments,
        returnPath: `/visit/${id}/waiting?checkout=1`, onPaid: (booking) => { data = $.extend({}, data, { booking }); render(); },
      }) : null;
      const status = admit
        ? [
            el('h1', { css: { fontSize: '30px' } }, f(copy.title)),
            waiting && !unpaid ? el('div', { class: 'pulse', 'aria-hidden': 'true' }) : null,
            el('p', { class: 'muted' }, waiting ? f(copy.text) : f(copy.doneText)),
            pay,
            !waiting ? el('button', { class: unpaid ? 'btn ghost' : 'btn', type: 'button', 'data-checkin': '', on: { click: checkin } }, f(copy.checkin))
              : el('span', { class: 'badge wait' }, f(copy.title)),
          ]
        : [
            el('h1', { css: { fontSize: '30px' } }, f(copy.done)),
            el('p', { class: 'muted' }, f(copy.doneText)),
            pay,
            unpaid ? null : el('button', { class: 'btn', type: 'button', 'data-join': '', on: { click: go } }, f(copy.checkin)),
          ];
      $root.empty().append(el('div', { class: 'layout-2' },
        el('section', { class: 'card', 'aria-live': 'polite' }, status,
          demoNote ? el('p', { class: 'pay-note', css: { marginTop: '16px' } }, demoNote) : null,
          error ? el('div', { class: 'alert error', role: 'alert', css: { marginTop: '14px' } }, error) : null),
        el('aside', { class: 'card' },
          el('h2', { css: { fontSize: '20px' } }, data.session.title),
          el('div', { class: 'kv' },
            el('span', { class: 'muted' }, 'When'), el('span', null, formatTime(data.session.startsAt, timezone)),
            el('span', { class: 'muted' }, 'Length'), el('span', null, `${data.session.durationMin} min`),
            el('span', { class: 'muted' }, 'Name'), el('span', null, data.booking.name),
            payCopy && data.booking.paymentStatus === 'paid' ? [el('span', { class: 'muted' }, payCopy.title), el('span', null, paidLine(data.booking, payCopy))] : null),
          copy.tips && copy.tips.length ? el('ul', { class: 'tips', css: { marginTop: '16px' } }, copy.tips.map((t) => el('li', null, t))) : null,
          el('p', { class: 'muted', css: { fontSize: '14px' } }, `Keep this link to come back: it is your private ${kit.vars.noun} link.`))));
    }

    refresh();
    setInterval(refresh, 4000);
  });
})(jQuery);
