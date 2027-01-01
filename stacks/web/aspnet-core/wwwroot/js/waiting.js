// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases with
// admit) or when it is time to join (the rest). A paid booking that is not paid yet shows the payment step first: test
// payments mark it paid at once; with Stripe the guest goes to Stripe Checkout and comes back here. Checks again every
// 4 seconds.
(function () {
  'use strict';
  const { api, bookingToken, fill, formatTime, h, money, param } = window.Kit;
  const page = window.Kit.data(); // { id, admit, flow, copy, vars, timezone, payments, payCopy, demoNote }
  const { id, admit, copy, vars, timezone, payments } = page;
  const payCopy = page.payCopy || {};
  const root = document.getElementById('waiting');
  const token = bookingToken(id, param('t'));
  const headers = { 'X-Booking-Token': token };
  let data = null;
  let error = '';
  let shown = '';
  let leaving = false;
  let payBusy = false;
  let payError = '';

  const f = (s) => fill(s, { ...vars, time: data ? formatTime(data.session.startsAt, timezone) : '', title: data ? data.session.title : '' });
  const go = () => { leaving = true; location.href = `/visit/${id}?t=${encodeURIComponent(token)}`; };

  async function refresh() {
    if (leaving) return;
    try {
      data = await api(`/api/kit/bookings/${id}`, { headers });
      if (admit && data.booking.paymentStatus !== 'unpaid' && ['admitted', 'joined'].includes(data.booking.status)) go();
    } catch (e) {
      error = e.message;
    }
    render();
  }

  async function checkin() {
    await api(`/api/kit/bookings/${id}/checkin`, { method: 'POST', headers }).catch((e) => { error = e.message; });
    refresh();
  }

  /** Pay: test payments mark the booking paid at once; with Stripe the page moves to Stripe Checkout. */
  async function pay() {
    payBusy = true;
    payError = '';
    render();
    try {
      const r = await api(`/api/kit/bookings/${id}/pay`, { method: 'POST', headers, body: JSON.stringify({ returnUrl: location.href }) });
      if (r.checkoutUrl) { location.assign(r.checkoutUrl); return; }
      payBusy = false;
      refresh();
    } catch (e) {
      payError = e.message;
      payBusy = false;
      render();
    }
  }

  /** The payment step: what it costs, Pay {amount}, and the test-payment note. */
  function payment() {
    const amount = money(data.booking.amount ?? payments.price ?? 0, data.booking.currency ?? payments.currency);
    return h('div', { class: 'pay', 'aria-live': 'polite' },
      h('div', { class: 'pay-amount' }, h('span', { class: 'muted' }, fill(payCopy.title, {})), h('strong', null, amount)),
      h('p', { class: 'muted', style: { margin: '0 0 14px' } }, fill(payCopy.required, {})),
      h('button', { class: 'btn', type: 'button', onclick: pay, disabled: payBusy },
        payBusy && payments.provider === 'stripe' ? fill(payCopy.redirect, {}) : fill(payCopy.button, { amount })),
      payments.provider === 'test' ? h('p', { class: 'pay-test' }, fill(payCopy.test, {})) : null,
      payError ? h('div', { class: 'alert error', role: 'alert', style: { marginTop: '12px' } }, payError) : null);
  }

  function render() {
    const key = JSON.stringify([data, error, payBusy, payError]);
    if (key === shown) return; // nothing changed: keep the page (and the keyboard focus) as it is
    shown = key;
    if (error && !data) { root.replaceChildren(h('div', { class: 'alert error', role: 'alert' }, error)); return; }
    if (!data) { root.replaceChildren(h('p', { class: 'muted' }, 'Loading…')); return; }
    const waiting = data.booking.status === 'waiting';
    const unpaid = data.booking.paymentStatus === 'unpaid';
    const status = unpaid && payments
      ? [
          h('h1', { style: { fontSize: '30px' } }, f(copy.done)),
          payment(),
        ]
      : admit
      ? [
          h('h1', { style: { fontSize: '30px' } }, f(copy.title)),
          waiting ? h('div', { class: 'pulse', 'aria-hidden': 'true' }) : null,
          h('p', { class: 'muted' }, waiting ? f(copy.text) : f(copy.doneText)),
          !waiting ? h('button', { class: 'btn', type: 'button', onclick: checkin }, f(copy.checkin)) : h('span', { class: 'badge wait' }, f(copy.title)),
        ]
      : [
          h('h1', { style: { fontSize: '30px' } }, f(copy.done)),
          h('p', { class: 'muted' }, f(copy.doneText)),
          h('button', { class: 'btn', type: 'button', onclick: go }, f(copy.checkin)),
        ];
    root.replaceChildren(h('div', { class: 'layout-2' },
      h('section', { class: 'card', 'aria-live': 'polite' }, status,
        // Demo mode: nothing is scheduled ahead; the room is made at the first join.
        page.demoNote ? h('p', { class: 'pay-test', style: { marginTop: '16px' } }, page.demoNote) : null,
        error ? h('div', { class: 'alert error', role: 'alert', style: { marginTop: '14px' } }, error) : null),
      h('aside', { class: 'card' },
        h('h2', { style: { fontSize: '20px' } }, data.session.title),
        h('div', { class: 'kv' },
          h('span', { class: 'muted' }, 'When'), h('span', null, formatTime(data.session.startsAt, timezone)),
          h('span', { class: 'muted' }, 'Length'), h('span', null, `${data.session.durationMin} min`),
          h('span', { class: 'muted' }, 'Name'), h('span', null, data.booking.name),
          data.booking.paymentStatus && data.booking.paymentStatus !== 'none'
            ? [h('span', { class: 'muted' }, f(payCopy.title)), h('span', null, h('span', { class: unpaid ? 'badge wait' : 'badge live' }, unpaid ? f(payCopy.unpaid) : f(payCopy.paid)))]
            : null),
        copy.tips && copy.tips.length ? h('ul', { class: 'tips', style: { marginTop: '16px' } }, copy.tips.map((t) => h('li', null, t))) : null,
        h('p', { class: 'muted', style: { fontSize: '14px' } }, `Keep this link to come back: it is your private ${vars.noun} link.`))));
  }

  refresh();
  setInterval(refresh, 4000);
})();
