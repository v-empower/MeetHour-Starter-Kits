// Host dashboard: sign in with the host code (sent as X-Host-Code, kept encrypted by the main process), see who is
// waiting and admit them, start a session as host (moderator), watch one silently (quality review), add sessions
// (classes, webinars), see orders (use cases that sell) and who has paid (paid bookings), contacts and recordings.
// "Scheduled on Meet Hour" marks sessions whose meeting exists (live mode); the plan badge marks Webinar plan use
// cases. Meeting settings open the kit's web host dashboard in the browser. Refreshes every 5 seconds while shown.
import { errorMessage, isHostAuth, isUnreachable } from '../../shared/api.js';
import { formatTime, nextDays, ymd } from '../../shared/fill.js';
import { formatMoney } from '../../shared/features.js';
import { hostModel } from '../../shared/screens.js';
import { api, desktop } from '../bridge.js';
import { state } from '../state.js';
import { alertBox, badge, busy, button, card, field, h, icon, loading, mount, muted, page } from '../dom.js';
import { loadProblem, serverUnreachable } from '../problems.js';

export function hostScreen(view, ctx) {
  mount(view, page(null, loading()));
  api.host.status().then(({ signedIn }) => (signedIn ? dashboard(view, ctx) : signIn(view, ctx)), () => signIn(view, ctx));
}

function signIn(view, ctx, notice = '') {
  const u = state.kit.useCase;
  const error = h('div', { 'aria-live': 'polite' });
  const code = field('Host code', { kind: 'password', value: state.hostCodeHint ?? '', autocomplete: 'off', testId: 'host-code', onEnter: () => submit.click() });
  const submit = button('Sign in', () => busy(submit, async () => {
    mount(error);
    try {
      await api.host.login(code.input.value);
      dashboard(view, ctx);
    } catch (e) {
      mount(error, alertBox(isHostAuth(e) ? 'That host code is not right.' : errorMessage(e), 'error', 'host-error'));
    }
  }), { testId: 'host-signin' });
  mount(view, page(null,
    state.server === 'unreachable' ? serverUnreachable(state.serverError, null, ctx.go) : null,
    card({ class: 'narrow', 'data-testid': 'host-signin-card' },
      h('h1', null, state.f(u.copy.host?.title)),
      muted(`Enter the host code (HOST_ACCESS_CODE in the kit server's .env).${state.hostCodeHint ? ` In demo mode it is "${state.hostCodeHint}".` : ''}`),
      notice ? alertBox(notice, null) : null,
      error, code.el, submit)));
  code.input.focus();
}

function dashboard(view, ctx) {
  const u = state.kit.useCase;
  let stopped = false;
  let stopPolling = () => {};
  /** Back to the sign-in form (signed out, or the host code changed on the kit server): no more refreshing. */
  const toSignIn = (notice) => {
    stopped = true;
    stopPolling();
    signIn(view, ctx, notice);
  };
  let data = null;
  let error = null;
  let note = '';
  let actionError = '';
  let drawn = '';
  const newSession = hostModel(u, state.payments).canAdd ? sessionForm(ctx, (title) => act(async () => undefined, `${title} added.`)) : null;
  const top = h('div');
  const lists = h('div');

  async function load() {
    if (stopped) return;
    try {
      data = await api.host.overview();
      error = null;
    } catch (e) {
      if (isHostAuth(e)) return toSignIn('The host code changed on the kit server. Please sign in again.');
      error = e;
    }
    if (ctx.alive() && !stopped) draw();
  }

  async function act(fn, done) {
    actionError = '';
    note = '';
    try {
      await fn();
      if (done) note = done;
    } catch (e) {
      if (isHostAuth(e)) return toSignIn('The host code changed on the kit server. Please sign in again.');
      actionError = errorMessage(e);
    }
    await load();
  }

  const start = (sessionId) => ctx.go(`/host/session/${encodeURIComponent(sessionId)}`);
  const watch = (sessionId) => ctx.go(`/host/session/${encodeURIComponent(sessionId)}?observe=1`);

  function draw() {
    const key = JSON.stringify([data, error?.code ?? null, note, actionError]);
    if (key === drawn) return;
    drawn = key;
    if (error && !data) return mount(lists, loadProblem(error, load, ctx.go));
    if (!data) return mount(lists, loading());
    const m = hostModel(u, state.payments, data.mode ?? state.mode);
    const observeButton = (sessionId) => (m.observe
      ? button(m.observe.button, () => watch(sessionId), { variant: 'secondary', small: true, icon: 'eye', ariaLabel: `${m.observe.button}: ${m.observe.hint}`, testId: `observe-${sessionId}` }) : null);

    mount(top,
      h('div', { class: 'badges' }, m.planBadge ? badge(m.planBadge, 'plan', 'plan-badge') : null),
      muted(m.modeLine, { 'data-testid': 'host-mode' }),
      m.observe ? muted(`${m.observe.button}: ${m.observe.hint}`, { class: 'muted small' }) : null,
      error && isUnreachable(error) ? alertBox('The kit server stopped answering. Still trying…', 'error') : null,
      alertBox(actionError, 'error', 'host-action-error'),
      alertBox(note, null, 'host-note'));

    mount(lists,
      m.showWaiting(data.waiting.length) ? card({ 'data-testid': 'host-waiting' },
        h('div', { class: 'card-head' }, h('h2', null, m.waitingTitle), badge(String(data.waiting.length), 'wait')),
        data.waiting.length === 0 ? muted('Nobody is waiting.') : h('div', { class: 'list' }, data.waiting.map(({ booking, session }) => h('div', { class: 'row', 'data-testid': `waiting-${booking.id}` },
          h('div', { class: 'who' }, h('strong', null, booking.name), h('span', { class: 'muted' }, `${session.title} · ${formatTime(session.startsAt)}`), booking.notes ? h('span', { class: 'muted small' }, booking.notes) : null),
          h('div', { class: 'actions' },
            button(m.admit, (e) => busy(e.currentTarget, () => act(() => api.host.admit(booking.id), `${booking.name} can join now.`)), { small: true, testId: `admit-${booking.id}` }),
            button(m.join, () => start(session.id), { small: true, variant: 'ghost' }),
            observeButton(session.id)))))) : null,

      card({ 'data-testid': 'host-upcoming' },
        h('h2', null, m.upcomingTitle),
        data.upcoming.length === 0 ? muted(m.empty) : h('div', { class: 'list' }, data.upcoming.map(({ session, bookings }) => h('div', { class: 'row', 'data-testid': `session-${session.id}` },
          h('div', { class: 'who' },
            h('strong', null, session.title),
            h('span', { class: 'muted' }, `${formatTime(session.startsAt)} · ${session.durationMin} min · ${bookings.length ? bookings.map(m.guestLine).join(', ') : `No ${u.guestLabel.toLowerCase()}s yet`}`)),
          h('div', { class: 'actions' },
            session.status === 'live' ? badge('Live', 'live') : null,
            m.scheduled(session) ? badge(m.scheduled(session), null, 'scheduled') : null,
            button(m.join, () => start(session.id), { small: true, testId: `start-${session.id}` }),
            observeButton(session.id)))))),

      m.orders ? ordersCard(data.orders ?? [], m.orders) : null,

      newSession ?? card({ class: 'surface-card' },
        h('h2', null, 'Share your booking page'),
        muted(`${u.guestLabel}s book in this app, the mobile app or on the web page (/book). You see them here as soon as they book${u.admit ? ' or check in' : ''}.`)),

      moreCard(ctx, data, u));
  }

  const signOut = button('Sign out', () => busy(signOut, async () => { await api.host.logout(); toSignIn(); }), { variant: 'ghost', small: true, icon: 'log-out', testId: 'host-signout' });
  mount(view, page(null,
    h('div', { class: 'page-head' }, h('h1', null, state.f(u.copy.host?.title)), signOut),
    top, h('div', { class: 'host-grid' }, lists)));
  mount(lists, loading());
  stopPolling = ctx.poll(load, 5000);
}

/** The latest orders (live shopping) or gifts (fundraising), with the paid total. */
function ordersCard(orders, copy) {
  const paid = orders.filter((o) => o.status === 'paid');
  const currency = paid[0]?.currency;
  const sum = paid.filter((o) => o.currency === currency).reduce((n, o) => n + o.amount, 0);
  return card({ 'data-testid': 'host-orders' },
    h('div', { class: 'card-head' }, h('h2', null, copy.title), badge(String(orders.length)), currency && sum ? badge(`${copy.paid} ${formatMoney(sum, currency)}`, 'live') : null),
    orders.length === 0 ? muted(copy.empty) : h('div', { class: 'list order-list' }, orders.map((o) => h('div', { class: 'order-row' },
      h('div', { class: 'who' }, h('strong', null, `${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ''}`), h('span', { class: 'muted' }, `${o.buyerName} · ${o.buyerEmail} · ${formatTime(o.createdAt)}`)),
      h('div', { class: 'actions' }, h('strong', null, formatMoney(o.amount, o.currency)), badge(o.status === 'paid' ? copy.paid : copy.unpaid, o.status === 'paid' ? 'live' : 'wait'))))));
}

/** Add a class or webinar: title, day, time, length and seats. */
function sessionForm(ctx, onAdded) {
  const u = state.kit.useCase;
  const days = nextDays(14);
  const nextHour = new Date().getHours() + 1;
  const error = h('div', { 'aria-live': 'polite' });
  const title = field('Title', { maxLength: 120, testId: 'session-title' });
  const day = h('select', { class: 'input', 'aria-label': 'Day' }, days.map((d) => h('option', { value: ymd(d) }, d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))));
  day.value = ymd(days[nextHour >= 21 ? 1 : 0]);
  const time = h('input', { class: 'input', type: 'time', step: '900', 'aria-label': 'Starts at', value: `${String(Math.min(Math.max(nextHour, 8), 20)).padStart(2, '0')}:00` });
  const length = h('input', { class: 'input', type: 'number', min: '15', max: '480', step: '15', 'aria-label': 'Length (minutes)', value: String(u.session.durationMin) });
  const seats = h('input', { class: 'input', type: 'number', min: '1', max: '10000', 'aria-label': 'Seats', value: String(u.session.capacity) });
  const add = button(`Add ${u.session.noun}`, () => busy(add, async () => {
    mount(error);
    const [y, mo, d] = day.value.split('-').map(Number);
    const [hh, mm] = (time.value || '00:00').split(':').map(Number);
    const startsAt = new Date(y, mo - 1, d, hh, mm);
    if (!title.input.value.trim()) return mount(error, alertBox('Enter a title.', 'error'));
    if (startsAt.getTime() < Date.now()) return mount(error, alertBox('Pick a start time in the future.', 'error'));
    try {
      await api.host.createSession({ title: title.input.value.trim(), startsAt: startsAt.toISOString(), durationMin: Number(length.value) || u.session.durationMin, capacity: Math.max(1, Number(seats.value) || 1) });
      onAdded(title.input.value.trim());
      title.input.value = '';
    } catch (e) {
      mount(error, alertBox(errorMessage(e), 'error'));
    }
  }), { testId: 'session-add' });
  const labelled = (label, input) => h('div', { class: 'field' }, h('label', null, label), input);
  return card({ 'data-testid': 'host-new-session' },
    h('h2', null, `New ${u.session.noun}`),
    error, title.el,
    h('div', { class: 'form-grid' }, labelled('Day', day), labelled('Starts at', time), labelled('Length (minutes)', length), labelled('Seats', seats)),
    muted("Times on this computer's clock.", { class: 'muted small' }),
    add);
}

/** Meeting settings (on the web host dashboard), contacts, recordings, webhooks. */
function moreCard(ctx, data, u) {
  const out = h('div');
  const show = (title, rows) => mount(out, h('h3', null, title), rows.length ? h('div', { class: 'list' }, rows) : muted('Nothing here yet.'));
  const list = async (kind) => {
    mount(out, loading());
    try {
      if (kind === 'contacts') {
        const r = await api.host.contacts();
        show('Contacts', r.contacts.map((c) => h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', null, c.name), h('span', { class: 'muted' }, c.email)))));
      } else {
        const r = await api.host.recordings();
        show('Recordings', r.recordings.map((x) => h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', null, x.name), h('span', { class: 'muted' }, [x.date, x.duration].filter(Boolean).join(' · '))))));
        if (!r.recordings.length) mount(out, h('h3', null, 'Recordings'), muted(data.mode === 'live' ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).'));
      }
    } catch (e) {
      mount(out, alertBox(errorMessage(e), 'error'));
    }
  };
  const webhook = async (btn) => busy(btn, async () => {
    try {
      const r = await api.host.webhookTest();
      mount(out, alertBox(`Test event ${r.event?.type ?? ''} received${r.event?.verified ? ' and verified' : ''}.`, null));
    } catch (e) {
      mount(out, alertBox(errorMessage(e), 'error'));
    }
  });
  const row = (ico, title, subtitle, onClick, testId) => h('button', { type: 'button', class: 'row nav-row', onclick: onClick, 'data-testid': testId },
    h('span', { class: 'ico small' }, icon(ico, 18)), h('span', { class: 'who' }, h('strong', null, title), h('span', { class: 'muted' }, subtitle)), icon('chevron-right', 18));
  return card({ 'data-testid': 'host-more' },
    h('h2', null, 'More'),
    h('div', { class: 'list' },
      row('sliders', 'Meeting settings', 'Toolbar, colours, joining and video: on the web host dashboard', () => desktop.openExternal(`${state.settings.apiBase}/host`), 'host-settings'),
      row('zap', 'Webhooks', data.events.length ? `${data.events.length} recent events · send a test event` : 'No events yet · send a test event', (e) => webhook(e.currentTarget), 'host-webhooks'),
      row('users', 'Contacts', 'Your Meet Hour contacts', () => list('contacts'), 'host-contacts'),
      u.pages.includes('recordings') ? row('film', 'Recordings', 'Recorded meetings', () => list('recordings'), 'host-recordings') : null),
    out,
    muted(`Signed in on this computer. Kit server: ${state.settings.apiBase}`, { class: 'muted small' }));
}
