// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
// admit) or when it is time to join (the rest). Paid bookings show the payment step first. Checks again every 4 seconds
// (which also picks up a Stripe payment when the guest comes back from Stripe Checkout).
(function () {
  'use strict';
  const { api, bookingToken, fill, formatTime, h, param, payStep, paidLine } = window.Kit;
  const page = window.Kit.data(); // { id, admit, flow, copy, vars, timezone, demoNote, pay, payments, icons }
  const { id, admit, copy, vars, timezone } = page;
  const root = document.getElementById('waiting');
  const token = bookingToken(id, param('t'));
  const headers = { 'X-Booking-Token': token };
  let data = null;
  let error = '';
  let shown = '';
  let leaving = false;

  const f = (s) => fill(s, { ...vars, time: data ? formatTime(data.session.startsAt, timezone) : '', title: data ? data.session.title : '' });
  const go = () => { leaving = true; location.href = `/visit/${id}?t=${encodeURIComponent(token)}`; };

  async function refresh() {
    if (leaving) return;
    try {
      data = await api(`/api/kit/bookings/${id}`, { headers });
      if (admit && ['admitted', 'joined'].includes(data.booking.status) && data.booking.paymentStatus !== 'unpaid') go();
    } catch (e) {
      error = e.message;
    }
    render();
  }

  async function checkin() {
    await api(`/api/kit/bookings/${id}/checkin`, { method: 'POST', headers }).catch((e) => { error = e.message; });
    refresh();
  }

  function render() {
    const key = JSON.stringify([data, error]);
    if (key === shown) return; // nothing changed: keep the page (and the keyboard focus) as it is
    shown = key;
    if (error && !data) { root.replaceChildren(h('div', { class: 'alert error', role: 'alert' }, error)); return; }
    if (!data) { root.replaceChildren(h('p', { class: 'muted' }, 'Loading…')); return; }
    const waiting = data.booking.status === 'waiting';
    const unpaid = data.booking.paymentStatus === 'unpaid' && page.pay;
    // Paid bookings: the payment step until it is paid (the seat is held meanwhile); joining needs it paid.
    const pay = unpaid ? payStep({
      id, token, booking: data.booking, copy: page.pay, payments: page.payments, icon: page.icons && page.icons.pay,
      returnPath: `/visit/${id}/waiting?checkout=1`, onPaid: (booking) => { data = { ...data, booking }; render(); },
    }) : null;
    const status = admit
      ? [
          h('h1', { style: { fontSize: '30px' } }, f(copy.title)),
          waiting && !unpaid ? h('div', { class: 'pulse', 'aria-hidden': 'true' }) : null,
          h('p', { class: 'muted' }, waiting ? f(copy.text) : f(copy.doneText)),
          pay,
          !waiting ? h('button', { class: unpaid ? 'btn ghost' : 'btn', type: 'button', onclick: checkin }, f(copy.checkin)) : h('span', { class: 'badge wait' }, f(copy.title)),
        ]
      : [
          h('h1', { style: { fontSize: '30px' } }, f(copy.done)),
          h('p', { class: 'muted' }, f(copy.doneText)),
          pay,
          unpaid ? null : h('button', { class: 'btn', type: 'button', onclick: go }, f(copy.checkin)),
        ];
    root.replaceChildren(h('div', { class: 'layout-2' },
      h('section', { class: 'card', 'aria-live': 'polite' }, status,
        page.demoNote ? h('p', { class: 'pay-note', style: { marginTop: '16px' } }, page.demoNote) : null,
        error ? h('div', { class: 'alert error', role: 'alert', style: { marginTop: '14px' } }, error) : null),
      h('aside', { class: 'card' },
        h('h2', { style: { fontSize: '20px' } }, data.session.title),
        h('div', { class: 'kv' },
          h('span', { class: 'muted' }, 'When'), h('span', null, formatTime(data.session.startsAt, timezone)),
          h('span', { class: 'muted' }, 'Length'), h('span', null, `${data.session.durationMin} min`),
          h('span', { class: 'muted' }, 'Name'), h('span', null, data.booking.name),
          page.pay && data.booking.paymentStatus === 'paid' ? [h('span', { class: 'muted' }, page.pay.title), h('span', null, paidLine(data.booking, page.pay))] : null),
        copy.tips && copy.tips.length ? h('ul', { class: 'tips', style: { marginTop: '16px' } }, copy.tips.map((t) => h('li', null, t))) : null,
        h('p', { class: 'muted', style: { fontSize: '14px' } }, `Keep this link to come back: it is your private ${vars.noun} link.`))));
  }

  refresh();
  setInterval(refresh, 4000);
})();
