// The meeting, inside the app window: the Meet Hour External API script (join.scriptUrl, loaded once) builds the
// meeting frame from the kit API's join answer (src/shared/join.js meetingOptions: room, jwt, passcode, API key, display
// name, configOverwrite.toolbarButtons = join.conference.toolbar). A slim bar above it has the title, the demo end time,
// a notice (the silent observer's "visible to others" in demo mode), one more button (the shop in live shopping and
// fundraising, opening beside the meeting) and Leave. Leaving, from the bar or from the meeting's own hang-up button
// (readyToClose), goes to the ended screen. The main process grants the camera and microphone to https://<join.domain>
// only, and only while the meeting is open.
import { isHostAuth, isPaymentRequired, KitApiError } from '../../shared/api.js';
import { demoEndsAt, meetingOptions, scriptSrc } from '../../shared/join.js';
import { observeModel, visitModel } from '../../shared/screens.js';
import { observerCopy } from '../../shared/features.js';
import { api, desktop } from '../bridge.js';
import { state } from '../state.js';
import { button, h, icon, loading, mount, page } from '../dom.js';
import { bookingGone, joinProblem } from '../problems.js';
import { shopPanel } from './shop.js';

let scriptPromise = null;

/** Load the External API script once; resolves with window.MeetHourExternalAPI. */
export function loadExternalApi(join) {
  const w = /** @type {any} */ (window);
  if (w.MeetHourExternalAPI) return Promise.resolve(w.MeetHourExternalAPI);
  const src = scriptSrc(join);
  if (!src) return Promise.reject(new Error('The join answer has no https scriptUrl for the Meet Hour External API.'));
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.async = true;
      script.src = src;
      script.onload = () => (w.MeetHourExternalAPI ? resolve(w.MeetHourExternalAPI) : reject(new Error('The Meet Hour meeting script did not start.')));
      script.onerror = () => {
        scriptPromise = null;
        script.remove();
        reject(new Error(`The Meet Hour meeting script could not be loaded (${join.scriptUrl}).`));
      };
      document.head.append(script);
    });
  }
  return scriptPromise;
}

const clock = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * The meeting screen for a join answer.
 * @param {{ title: string, leaveLabel?: string, notice?: string | null, observer?: boolean,
 *   side?: { label: string, panel: () => HTMLElement } | null, onEnd: (reason: string) => void }} opts
 */
function meetingStage(ctx, join, opts) {
  ctx.meeting(true);
  const { domain, options } = meetingOptions(join, { observer: opts.observer });
  const endsAt = demoEndsAt(join);
  const frameBox = h('div', { class: 'meeting-frame', 'data-testid': 'meeting', 'data-room': join.meetingId });
  const sub = h('span', { class: 'sub', 'data-testid': 'meeting-sub' }, endsAt ? `Demo meeting · ends ${clock(endsAt)}` : 'Connecting…');
  const sidePanel = h('aside', { class: 'meeting-side', hidden: true, 'aria-label': opts.side?.label ?? '' });
  let meeting = null;
  let ended = false;
  const close = () => {
    try { meeting?.dispose?.(); } catch { /* already closed */ }
    meeting = null;
    desktop.meetingClosed();
  };
  const end = (reason) => {
    if (ended) return;
    ended = true;
    close();
    opts.onEnd(reason);
  };
  ctx.onDispose(() => {
    if (ended) return;
    ended = true;
    close();
  });

  let sideBuilt = false;
  const toggleSide = () => {
    if (!sideBuilt && opts.side) {
      mount(sidePanel,
        h('div', { class: 'side-head' }, h('strong', null, opts.side.label), button('Close', () => { sidePanel.hidden = true; }, { variant: 'ghost', small: true })),
        opts.side.panel());
      sideBuilt = true;
    }
    sidePanel.hidden = !sidePanel.hidden;
  };

  const stage = h('div', { class: 'stage', 'data-testid': 'stage' },
    h('div', { class: 'meeting-bar' },
      h('div', { class: 'meeting-title' },
        h('strong', { 'data-testid': 'meeting-title' }, opts.title),
        sub,
        opts.notice ? h('span', { class: 'notice', role: 'status', 'data-testid': 'meeting-notice' }, opts.notice) : null),
      opts.side ? h('button', { type: 'button', class: 'bar-btn', 'data-testid': 'meeting-side', onclick: toggleSide }, icon('shopping-bag', 16), opts.side.label) : null,
      h('button', { type: 'button', class: 'bar-btn leave', 'data-testid': 'meeting-leave', onclick: () => end('left') }, opts.leaveLabel || 'Leave')),
    h('div', { class: 'meeting-body' }, frameBox, sidePanel));

  loadExternalApi(join).then((MeetHourExternalAPI) => {
    if (!ctx.alive() || ended) return;
    meeting = new MeetHourExternalAPI(domain, { ...options, parentNode: frameBox, width: '100%', height: '100%' });
    const frame = frameBox.querySelector('iframe');
    if (frame) frame.style.display = 'block';
    meeting.on?.('videoConferenceJoined', () => {
      if (!endsAt) sub.textContent = '';
    });
    meeting.on?.('readyToClose', () => end('left'));
  }).catch((e) => {
    if (!ctx.alive()) return;
    mount(frameBox, h('div', { class: 'meeting-error', role: 'alert', 'data-testid': 'meeting-error' },
      h('h2', null, 'The meeting could not open'), h('p', null, e.message),
      button('Leave', () => end('error'), { variant: 'ghost' })));
  });
  return stage;
}

const waitingView = (text) => h('div', { class: 'meeting-loading' }, loading(text));

/** The guest's meeting: POST /bookings/{id}/join. Not admitted yet: the waiting room; not paid yet (402): the payment step. */
export function visitScreen(view, ctx) {
  const id = ctx.params.id;
  const enc = encodeURIComponent(id);
  const u = state.kit.useCase;
  const m = visitModel(u, state.payments);

  async function load() {
    mount(view, waitingView(`Getting your ${u.session.noun} ready…`));
    try {
      const r = await api.join(id);
      if (!ctx.alive()) return;
      let shop = null;
      if (m.shopButton) {
        // The shop's order form starts with the booking's name and e-mail.
        api.booking(id).then((b) => shop?.prefill({ name: b.booking.name, email: b.booking.email }), () => undefined);
      }
      mount(view, meetingStage(ctx, r.join, {
        title: m.title,
        leaveLabel: m.leave,
        side: m.shopButton ? { label: m.shopButton, panel: () => (shop = shopPanel(ctx, { compact: true })).el } : null,
        onEnd: () => ctx.replace(`/ended?who=guest&id=${enc}`),
      }));
    } catch (e) {
      if (!ctx.alive()) return;
      const err = e instanceof KitApiError ? e : new KitApiError(String(e?.message ?? e), 'unknown', 0, '');
      if (err.code === 'not_admitted') return ctx.replace(`/waiting/${enc}`);
      if (isPaymentRequired(err)) return ctx.replace(`/pay/${enc}`);
      if (err.code === 'not_on_device' || err.status === 404) return mount(view, page(null, bookingGone(u, err.code === 'not_on_device', ctx.go)));
      mount(view, page(null, joinProblem(err, { onRetry: load, go: ctx.go, onPay: () => ctx.go(`/pay/${enc}`) })));
    }
  }
  load();
}

/**
 * The host's side of a session: joins as moderator, or, with ?observe=1 (quality review), as the silent observer
 * (POST /host/sessions/{id}/observe: the read-only toolbar, invite, recording and streaming off, microphone and camera
 * off). In demo mode the observer is visible (join.observerVisible) and the bar says so.
 */
export function hostSessionScreen(view, ctx) {
  const id = ctx.params.id;
  const observing = ctx.query.observe === '1' || ctx.query.observe === 'true';
  const u = state.kit.useCase;

  async function load() {
    mount(view, waitingView(observing ? `${observerCopy(u).title}…` : 'Starting…'));
    try {
      // The observer's name is the kit server's ("Quality reviewer"); the host joins as the use case's host label.
      const r = observing ? await api.host.observe(id) : await api.host.join(id, u.hostLabel);
      if (!ctx.alive()) return;
      const obs = observing ? observeModel(u, r.join) : null;
      mount(view, meetingStage(ctx, r.join, {
        title: obs ? obs.title : `${u.hostLabel} view`,
        notice: obs?.notice ?? null,
        observer: observing,
        leaveLabel: 'Leave',
        onEnd: () => ctx.replace('/ended?who=host'),
      }));
    } catch (e) {
      if (!ctx.alive()) return;
      if (isHostAuth(e)) return ctx.replace('/host');
      const err = e instanceof KitApiError ? e : new KitApiError(String(e?.message ?? e), 'unknown', 0, '');
      mount(view, page(null, joinProblem(err, { onRetry: load, go: ctx.go, backTo: '/host' })));
    }
  }
  load();
}
