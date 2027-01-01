// The meeting page. Guests (/visit/<id>) join with their booking token; the host (/host/session/<id>) joins as
// moderator (admits from the lobby, ends the meeting for everyone); the silent observer (/host/session/<id>/observe,
// quality review) watches with the read-only ghost toolbar. All three embed the Meet Hour meeting. A paid booking that
// is not paid yet gets the payment step instead (402 payment_required), then joins. Use cases that sell show the shop
// under the guest's meeting.
(function ($) {
  'use strict';
  const { api, bookingToken, closeMeeting, el, formatTime, icon, joinProblem, meeting, param, pathId, payStep } = window.Kit;

  Kit.page((kit) => {
    const u = kit.useCase;
    const f = kit.f;
    const id = pathId();
    const $root = $('#visit');
    const show = (...nodes) => $root.empty().append(...nodes.filter(Boolean));
    const problem = (code, message) => { closeMeeting($root); show(joinProblem(code, message)); };
    const role = location.pathname.indexOf('/host/session/') === 0 ? (/\/observe\/?$/.test(location.pathname) ? 'observer' : 'host') : 'guest';

    function guest() {
      const token = bookingToken(id, param('t'));
      const headers = { 'X-Booking-Token': token };
      const copy = u.copy.visit;
      const payCopy = kit.paidBookings ? u.copy.pay || {} : null;
      let checks = 0;
      const ended = () => {
        closeMeeting($root);
        show(el('div', { class: 'card', css: { maxWidth: '560px' } },
          el('h1', { css: { fontSize: '28px' } }, f(copy.ended)),
          el('a', { class: 'btn', href: '/' }, 'Back to home')));
      };

      // Unpaid: the payment step. Back from Stripe Checkout (?checkout=1) the booking is asked for again every few
      // seconds (the Stripe webhook, or the kit asking Stripe, marks it paid), then the meeting opens.
      const payment = () => api(`/api/kit/bookings/${id}`, { headers }).then(({ booking, session }) => {
        if (booking.paymentStatus !== 'unpaid' || !payCopy) { join(); return; }
        show(el('div', { class: 'card pay-card' },
          el('h1', { css: { fontSize: '26px' } }, f(copy.title)),
          el('p', { class: 'muted' }, `${session.title} · ${formatTime(session.startsAt, kit.timezone)}`),
          payStep({ id, token, booking, copy: payCopy, payments: kit.payments, returnPath: `/visit/${id}?checkout=1`, onPaid: () => join() })));
        if (param('checkout') && checks++ < 20) setTimeout(payment, 4000);
      }).catch((e) => problem(e.code, e.message));

      const join = () => api(`/api/kit/bookings/${id}/join`, { method: 'POST', headers }).then((r) => {
        const j = r.join;
        const ends = j.demo ? new Date(j.expiresAt || '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        show(
          el('div', { class: 'meeting-bar' },
            el('h1', { css: { fontSize: '24px', margin: '0' } }, f(copy.title)),
            el('span', null,
              j.demo ? el('span', { class: 'badge wait' }, `Demo meeting · ends ${ends}`) : null, ' ',
              el('button', { class: 'btn ghost small', type: 'button', on: { click: ended } }, f(copy.leave)))),
          meeting(j, ended, (e) => problem('script', e.message)));
      }).catch((e) => {
        if (e.code === 'not_admitted') Kit.replace(`/visit/${id}/waiting?t=${encodeURIComponent(token)}`);
        else if (e.code === 'payment_required') payment();
        else problem(e.code, e.message);
      });

      join();
      if (kit.sells) $root.after(Kit.shop(kit, { compact: true }));
    }

    /** The host (role "host", moderator) or the silent observer (role "observer", ghost toolbar). */
    function host(observer) {
      const back = () => { closeMeeting($root); Kit.go('/host'); };
      const o = u.copy.observer || {};
      api(`/api/kit/host/sessions/${id}/${observer ? 'observe' : 'join'}`, { method: 'POST', body: { name: u.hostLabel } }).then((r) => {
        const j = r.join;
        show(
          el('div', { class: 'meeting-bar' },
            observer
              ? el('div', { class: 'observer-head' }, el('span', { class: 'pay-tile', 'aria-hidden': 'true' }, icon('eye-off', 20)),
                el('div', null, el('h1', { css: { fontSize: '24px', margin: '0' } }, o.title), el('p', { class: 'muted', css: { margin: '0' } }, o.hint)))
              : el('h1', { css: { fontSize: '24px', margin: '0' } }, `${u.hostLabel} view`),
            el('span', null,
              j.demo ? el('span', { class: 'badge wait' }, 'Demo meeting') : null, ' ',
              el('button', { class: 'btn ghost small', type: 'button', on: { click: back } }, 'Back to dashboard'))),
          observer && j.observerVisible ? el('div', { class: 'alert', role: 'status' }, o.visible) : null,
          meeting(j, back, (e) => problem('script', e.message)));
      }).catch((e) => (e.status === 401 ? Kit.replace('/host') : problem(e.code, e.message)));
    }

    if (role === 'guest') guest(); else host(role === 'observer');
  });
})(jQuery);
