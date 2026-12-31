// Payment step (paid bookings: paid sessions, marketplace): what the booking costs and a Pay button. Test payments (no
// STRIPE_SECRET_KEY on the kit server) are marked paid at once and say so; with Stripe the app opens Checkout in the
// system browser and asks for the booking again (GET /bookings/{id}) when the window comes back to the front. Once
// paid, on to the waiting room, where the person joins.
import { errorMessage, KitApiError } from '../../shared/api.js';
import { formatTime } from '../../shared/fill.js';
import { isPaid, payOutcome } from '../../shared/features.js';
import { payModel } from '../../shared/screens.js';
import { api, desktop } from '../bridge.js';
import { state } from '../state.js';
import { alertBox, badge, busy, button, card, h, keyValue, loading, mount, muted, page } from '../dom.js';
import { bookingGone, loadProblem } from '../problems.js';

export function payScreen(view, ctx) {
  const id = ctx.params.id;
  const u = state.kit.useCase;
  const enc = encodeURIComponent(id);
  let data = null;
  let error = null;
  let actionError = '';
  let note = '';
  // Stripe Checkout is open in the browser: ask for the booking again when the window is back in front.
  let away = false;

  async function refresh() {
    try {
      data = await api.booking(id);
      error = null;
      if (isPaid(data.booking)) {
        away = false;
        note = '';
      }
    } catch (e) {
      error = e;
    }
    if (ctx.alive()) draw();
  }

  async function pay(btn) {
    actionError = '';
    note = '';
    await busy(btn, async () => {
      try {
        const out = payOutcome(await api.pay(id));
        data = { ...data, booking: out.value };
        if (out.kind === 'checkout') {
          const copy = payModel(u, out.value, state.payments);
          note = copy.redirect;
          away = true;
          draw();
          await desktop.openExternal(out.url);
          note = copy.back;
        }
      } catch (e) {
        actionError = errorMessage(e);
        // Nothing to pay after all (paid elsewhere, or the kit stopped taking payments): show the fresh booking.
        if (e instanceof KitApiError && e.code === 'no_payment') await refresh();
      }
    });
    if (ctx.alive()) draw();
  }

  function draw() {
    if (!data && error) {
      if (error instanceof KitApiError && (error.code === 'not_on_device' || error.status === 404)) return mount(view, page(null, bookingGone(u, error.code === 'not_on_device', ctx.go)));
      return mount(view, page(null, loadProblem(error, refresh, ctx.go)));
    }
    if (!data) return mount(view, page(null, loading()));
    const { booking, session } = data;
    const m = payModel(u, booking, state.payments, state.mode);
    const check = away && !m.paid ? button('Refresh', (e) => busy(e.currentTarget, refresh), { variant: 'ghost', icon: 'refresh-cw', testId: 'pay-refresh' }) : null;
    mount(view, page(m.title,
      h('div', { class: 'layout-2' },
        card({ class: 'pay-card', 'data-testid': 'pay', 'aria-live': 'polite' },
          h('h2', null, session.title),
          muted(`${formatTime(session.startsAt)} · ${session.durationMin} min`),
          h('div', { class: 'pay-step' },
            h('div', { class: 'pay-head' },
              h('div', { class: 'pay-what' }, m.amount ? h('strong', { class: 'amount', 'data-testid': 'pay-amount' }, m.amount) : null, m.label ? h('span', { class: 'muted' }, m.label) : null),
              badge(m.status, m.paid ? 'live' : 'wait', 'pay-status')),
            m.paid
              ? button('Continue', () => ctx.replace(`/waiting/${enc}`), { iconRight: 'arrow-right', testId: 'pay-continue' })
              : h('div', { class: 'actions' }, muted(m.required), button(m.button, (e) => pay(e.currentTarget), { icon: 'credit-card', testId: 'pay-button' })),
            m.testNotice ? h('p', { class: 'pay-note', 'data-testid': 'test-notice' }, m.testNotice) : null,
            alertBox(note, null, 'pay-note'),
            check,
            alertBox(actionError, 'error'))),
        card(null,
          keyValue([['Name', booking.name], ...(booking.email ? [['E-mail', booking.email]] : [])]),
          muted(`Your place is held while you pay. This ${u.session.noun} is saved on this computer.`, { class: 'muted small' }),
          m.demoNote ? h('p', { class: 'pay-note demo-note', 'data-testid': 'demo-note' }, m.demoNote) : null))));
  }

  mount(view, page(null, loading()));
  refresh();
  ctx.onFocus(() => { if (away) refresh(); });
}
