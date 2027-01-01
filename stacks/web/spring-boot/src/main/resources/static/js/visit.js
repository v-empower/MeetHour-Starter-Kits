// The meeting page. Guests (/visit/{id}) join with their booking token; the host (/host/session/{id}) joins as
// moderator (admits from the lobby, ends the meeting for everyone). Both embed the Meet Hour meeting. With ?observe=1
// (quality review) a supervisor watches silently instead: read-only buttons, hidden in live mode. Use cases that sell
// (live shopping, fundraising) show the shop under the guest's meeting.
(function () {
  'use strict';
  const { api, bookingToken, closeMeeting, fill, h, joinProblem, meeting, param, shop } = window.Kit;
  const page = window.Kit.data(); // { id, role, copy, vars, hostLabel?, shop?, observerCopy? }
  const root = document.getElementById('visit');
  const f = (s) => fill(s, page.vars);
  const show = (...nodes) => root.replaceChildren(...nodes);
  const problem = (code, message) => { closeMeeting(root); show(joinProblem(code, message)); };

  function guest() {
    const token = bookingToken(page.id, param('t'));
    const ended = () => {
      closeMeeting(root);
      show(h('div', { class: 'card', style: { maxWidth: '560px' } },
        h('h1', { style: { fontSize: '28px' } }, f(page.copy.ended)),
        h('a', { class: 'btn', href: '/' }, 'Back to home')));
    };
    api(`/api/kit/bookings/${page.id}/join`, { method: 'POST', headers: { 'X-Booking-Token': token } })
      .then(({ join }) => {
        const ends = join.demo ? new Date(join.expiresAt || '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        show(
          h('div', { class: 'meeting-bar' },
            h('h1', { style: { fontSize: '24px', margin: '0' } }, f(page.copy.title)),
            h('span', null,
              join.demo ? h('span', { class: 'badge wait' }, `Demo meeting · ends ${ends}`) : null, ' ',
              h('button', { class: 'btn ghost small', type: 'button', onclick: ended }, f(page.copy.leave)))),
          meeting(join, ended, (e) => problem('script', e.message)),
          page.shop ? h('div', { style: { marginTop: '24px' } }, shop({ ...page.shop, compact: true, prefill: { name: join.displayName } })) : '',
        );
      })
      .catch((e) => {
        if (e.code === 'not_admitted' || e.code === 'payment_required') location.replace(`/visit/${page.id}/waiting?t=${encodeURIComponent(token)}`);
        else problem(e.code, e.message);
      });
  }

  function host() {
    const back = () => { closeMeeting(root); location.href = '/host'; };
    const observe = param('observe') === '1';
    const observerCopy = page.observerCopy || {};
    api(`/api/kit/host/sessions/${page.id}/${observe ? 'observe' : 'join'}`, { method: 'POST', body: JSON.stringify(observe ? {} : { name: page.hostLabel }) })
      .then(({ join }) => {
        show(
          h('div', { class: 'meeting-bar' },
            h('h1', { style: { fontSize: '24px', margin: '0' } }, observe ? (observerCopy.title || 'Observing') : `${page.hostLabel} view`),
            h('span', null,
              join.demo ? h('span', { class: 'badge wait' }, 'Demo meeting') : null, ' ',
              h('button', { class: 'btn ghost small', type: 'button', onclick: back }, 'Back to dashboard'))),
          observe ? h('div', { class: 'alert', role: 'status' }, join.observerVisible ? observerCopy.visible : observerCopy.hint) : '',
          meeting(join, back, (e) => problem('script', e.message)),
        );
      })
      .catch((e) => (e.status === 401 ? location.replace('/host') : problem(e.code, e.message)));
  }

  if (page.role === 'host') host(); else guest();
})();
