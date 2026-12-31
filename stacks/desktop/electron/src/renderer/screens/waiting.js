// Waiting room: shows the booking, checks the guest in, and opens the meeting by itself when the host admits them
// (use cases with admit), or offers the Join button (the rest). Paid bookings go to the payment step first. Checks every
// 4 seconds while it is on screen.
import { errorMessage, isUnreachable, KitApiError } from '../../shared/api.js';
import { waitingModel } from '../../shared/screens.js';
import { api } from '../bridge.js';
import { state } from '../state.js';
import { alertBox, badge, busy, button, card, h, keyValue, loading, mount, muted, page } from '../dom.js';
import { bookingGone, loadProblem } from '../problems.js';

export function waitingScreen(view, ctx) {
  const id = ctx.params.id;
  const u = state.kit.useCase;
  const enc = encodeURIComponent(id);
  let data = null;
  let opened = false;
  let actionError = '';
  let lastError = null;
  let drawn = '';

  const openMeeting = () => {
    if (opened) return;
    opened = true;
    ctx.replace(`/visit/${enc}`);
  };

  async function refresh() {
    try {
      data = await api.booking(id);
      lastError = null;
      // Admitted (and paid): straight in. Already joined once (back from the meeting): the button instead.
      if (waitingModel(u, data.booking, data.session, state.payments).autoOpen) return openMeeting();
    } catch (e) {
      lastError = e;
    }
    if (ctx.alive()) draw();
  }

  async function checkin(btn) {
    actionError = '';
    await busy(btn, async () => {
      try {
        await api.checkin(id);
      } catch (e) {
        actionError = errorMessage(e);
      }
    });
    await refresh();
  }

  function draw() {
    // Polling every 4 seconds: draw again only when something changed (keeps the focus where it is).
    const key = JSON.stringify([data, actionError, lastError?.code ?? null, state.mode]);
    if (key === drawn) return;
    drawn = key;
    if (!data && lastError) {
      if (lastError instanceof KitApiError && (lastError.code === 'not_on_device' || lastError.status === 404)) {
        return mount(view, page(null, bookingGone(u, lastError.code === 'not_on_device', ctx.go)));
      }
      return mount(view, page(null, loadProblem(lastError, refresh, ctx.go)));
    }
    if (!data) return mount(view, page(null, loading()));
    const m = waitingModel(u, data.booking, data.session, state.payments, state.mode);
    const action = m.action === 'pay' ? () => ctx.go(`/pay/${enc}`) : m.action === 'checkin' ? (e) => checkin(e.currentTarget) : openMeeting;
    mount(view, page(null,
      lastError && isUnreachable(lastError) ? alertBox('The kit server stopped answering. Still trying…', 'error') : null,
      h('div', { class: 'layout-2' },
        card({ class: 'waiting', 'data-testid': 'waiting', 'aria-live': 'polite' },
          h('h1', { 'data-testid': 'waiting-title' }, m.title),
          m.pulse ? h('div', { class: 'pulse', 'aria-hidden': 'true' }) : null,
          h('p', { class: 'muted' }, m.text),
          h('div', { class: 'badges' }, m.live ? badge('Live now', 'live') : null, m.badge ? badge(m.badge, 'wait', 'waiting-badge') : null),
          m.button ? button(m.button, action, { icon: m.action === 'pay' ? 'credit-card' : m.action === 'open' ? 'video' : null, testId: `waiting-${m.action}` }) : null,
          m.testNotice ? h('p', { class: 'pay-note', 'data-testid': 'test-notice' }, m.testNotice) : null,
          m.demoNote ? h('p', { class: 'pay-note demo-note', 'data-testid': 'demo-note' }, m.demoNote) : null,
          alertBox(actionError, 'error')),
        card(null,
          h('h2', null, data.session.title),
          keyValue(m.rows),
          m.tips.length ? h('ul', { class: 'tips' }, m.tips.map((t) => h('li', null, t))) : null,
          muted(`This ${u.session.noun} is saved on this computer: open it again from the home screen.`, { class: 'muted small' })))));
  }

  mount(view, page(null, loading()));
  ctx.poll(refresh, 4000);
}
