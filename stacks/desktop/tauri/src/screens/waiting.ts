// Waiting room: shows the booking, checks the guest in, and opens the meeting by itself when the host admits them
// (use cases with admit), or offers the Join button (the rest). Paid bookings go to the payment step first. Checks every
// 4 seconds while it is on screen.
import { errorMessage, isUnreachable, KitApiError, type Booking, type Session } from '../lib/api';
import { waitingModel } from '../lib/screens';
import { api, state } from '../state';
import { alertBox, badge, busy, button, card, h, keyValue, loading, mount, muted, note, page } from '../ui/dom';
import type { ScreenContext } from '../ui/context';
import { bookingGone, loadProblem } from '../ui/problems';

export function waitingScreen(view: HTMLElement, ctx: ScreenContext): void {
  const id = ctx.params.id;
  const u = state.kit.useCase;
  const enc = encodeURIComponent(id);
  let data: { booking: Booking; session: Session } | null = null;
  let opened = false;
  let actionError = '';
  let lastError: unknown = null;
  let drawn = '';

  const openMeeting = () => {
    if (opened) return;
    opened = true;
    ctx.replace(`/visit/${enc}`);
  };

  async function refresh(): Promise<void> {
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

  async function checkin(btn: HTMLButtonElement): Promise<void> {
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

  function draw(): void {
    // Polling every 4 seconds: draw again only when something changed (keeps the focus where it is).
    const key = JSON.stringify([data, actionError, lastError instanceof KitApiError ? lastError.code : String(lastError ?? ''), state.mode]);
    if (key === drawn) return;
    drawn = key;
    if (!data && lastError) {
      if (lastError instanceof KitApiError && (lastError.code === 'not_on_device' || lastError.status === 404)) {
        mount(view, page(null, bookingGone(u, lastError.code === 'not_on_device', ctx.go)));
        return;
      }
      mount(view, page(null, loadProblem(lastError, () => void refresh(), ctx.go)));
      return;
    }
    if (!data) {
      mount(view, page(null, loading()));
      return;
    }
    const m = waitingModel(u, data.booking, data.session, state.payments, state.mode);
    const action = m.action === 'pay'
      ? () => ctx.go(`/pay/${enc}`)
      : m.action === 'checkin' ? (e: MouseEvent) => void checkin(e.currentTarget as HTMLButtonElement) : openMeeting;
    mount(view, page(null,
      lastError && isUnreachable(lastError) ? alertBox('The kit server stopped answering. Still trying…', 'error') : null,
      h('div', { class: 'layout-2' },
        card({ class: 'waiting', 'data-testid': 'waiting', 'aria-live': 'polite' },
          h('h1', { 'data-testid': 'waiting-title' }, m.title),
          m.pulse ? h('div', { class: 'pulse', 'aria-hidden': 'true' }) : null,
          h('p', { class: 'muted', 'data-testid': 'waiting-text' }, m.text),
          h('div', { class: 'badges' }, m.live ? badge('Live now', 'live') : null, badge(m.badge, 'wait', 'waiting-badge')),
          m.button ? button(m.button, action, { icon: m.action === 'pay' ? 'credit-card' : m.action === 'open' ? 'video' : null, testId: `waiting-${m.action}` }) : null,
          note(m.testNotice, 'test-notice'),
          note(m.demoNote, 'demo-note', 'demo-note'),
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
