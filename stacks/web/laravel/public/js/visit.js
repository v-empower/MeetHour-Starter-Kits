// The meeting page. Guests (/visit/{id}) join with their booking token; the host (/host/session/{id}) joins as
// moderator (admits from the lobby, ends the meeting for everyone); the silent observer (/host/session/{id}/observe,
// quality review) watches with the read-only ghost toolbar. All three embed the Meet Hour meeting. A paid booking that
// is not paid yet gets the payment step instead (402 payment_required), then joins.
(function () {
  'use strict';
  const { api, bookingToken, closeMeeting, fill, formatTime, h, icon, joinProblem, meeting, param, payStep } = window.Kit;
  const page = window.Kit.data(); // { id, role, copy, vars, hostLabel?, timezone?, pay?, payments?, observer?, icons? }
  const root = document.getElementById('visit');
  const f = (s) => fill(s, page.vars);
  const show = (...nodes) => root.replaceChildren(...nodes.filter(Boolean)); // (null would show as "null")
  const problem = (code, message) => { closeMeeting(root); show(joinProblem(code, message)); };

  function guest() {
    const token = bookingToken(page.id, param('t'));
    const headers = { 'X-Booking-Token': token };
    let checks = 0;
    const ended = () => {
      closeMeeting(root);
      show(h('div', { class: 'card', style: { maxWidth: '560px' } },
        h('h1', { style: { fontSize: '28px' } }, f(page.copy.ended)),
        h('a', { class: 'btn', href: '/' }, 'Back to home')));
    };

    // Unpaid: the payment step. Back from Stripe Checkout (?checkout=1) the booking is asked for again every few
    // seconds (the Stripe webhook, or the kit asking Stripe, marks it paid), then the meeting opens.
    const payment = () => api(`/api/kit/bookings/${page.id}`, { headers }).then(({ booking, session }) => {
      if (booking.paymentStatus !== 'unpaid' || !page.pay) { join(); return; }
      show(h('div', { class: 'card pay-card' },
        h('h1', { style: { fontSize: '26px' } }, f(page.copy.title)),
        h('p', { class: 'muted' }, `${session.title} · ${formatTime(session.startsAt, page.timezone || 'UTC')}`),
        payStep({ id: page.id, token, booking, copy: page.pay, payments: page.payments, icon: page.icons && page.icons.pay,
          returnPath: `/visit/${page.id}?checkout=1`, onPaid: () => join() })));
      if (param('checkout') && checks++ < 20) setTimeout(payment, 4000);
    }).catch((e) => problem(e.code, e.message));

    const join = () => api(`/api/kit/bookings/${page.id}/join`, { method: 'POST', headers })
      .then(({ join }) => {
        const ends = join.demo ? new Date(join.expiresAt || '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        show(
          h('div', { class: 'meeting-bar' },
            h('h1', { style: { fontSize: '24px', margin: '0' } }, f(page.copy.title)),
            h('span', null,
              join.demo ? h('span', { class: 'badge wait' }, `Demo meeting · ends ${ends}`) : null, ' ',
              h('button', { class: 'btn ghost small', type: 'button', onclick: ended }, f(page.copy.leave)))),
          meeting(join, ended, (e) => problem('script', e.message)),
        );
      })
      .catch((e) => {
        if (e.code === 'not_admitted') location.replace(`/visit/${page.id}/waiting?t=${encodeURIComponent(token)}`);
        else if (e.code === 'payment_required') payment();
        else problem(e.code, e.message);
      });

    join();
  }

  /** The host (role "host", moderator) or the silent observer (role "observer", ghost toolbar). */
  function host(observer) {
    const back = () => { closeMeeting(root); location.href = '/host'; };
    const o = page.observer || {};
    api(`/api/kit/host/sessions/${page.id}/${observer ? 'observe' : 'join'}`, { method: 'POST', body: JSON.stringify({ name: page.hostLabel }) })
      .then(({ join }) => {
        show(
          h('div', { class: 'meeting-bar' },
            observer
              ? h('div', { class: 'observer-head' }, icon(page.icons && page.icons.observer, 'pay-tile'),
                h('div', null, h('h1', { style: { fontSize: '24px', margin: '0' } }, o.title), h('p', { class: 'muted', style: { margin: '0' } }, o.hint)))
              : h('h1', { style: { fontSize: '24px', margin: '0' } }, `${page.hostLabel} view`),
            h('span', null,
              join.demo ? h('span', { class: 'badge wait' }, 'Demo meeting') : null, ' ',
              h('button', { class: 'btn ghost small', type: 'button', onclick: back }, 'Back to dashboard'))),
          observer && join.observerVisible ? h('div', { class: 'alert', role: 'status' }, o.visible) : null,
          meeting(join, back, (e) => problem('script', e.message)),
        );
      })
      .catch((e) => (e.status === 401 ? location.replace('/host') : problem(e.code, e.message)));
  }

  if (page.role === 'host' || page.role === 'observer') host(page.role === 'observer'); else guest();
})();
