// The meeting, inside the app window: the Meet Hour External API script (join.scriptUrl, loaded once) builds the
// meeting frame from the kit API's join answer (src/lib/join.ts meetingOptions: room, jwt, passcode, API key, display
// name, configOverwrite.toolbarButtons = join.conference.toolbar). A slim bar above it has the title, the demo end time,
// a notice (the silent observer's "visible to others" in demo mode), one more button (the shop in live shopping and
// fundraising, opening beside the meeting) and Leave. Leaving, from the bar or from the meeting's own hang-up button
// (readyToClose), goes to the ended screen. While the meeting is open the Rust core gives the camera and microphone to
// https://<join.domain> only (src-tauri/src/media.rs), and the window's Content Security Policy allows frames from the
// meeting addresses it knows only: a new one (a white-label kit's own domain) is added with a restart.
import { isHostAuth, isPaymentRequired, KitApiError, type Join } from '../lib/api';
import { demoEndsAt, meetingHost, meetingOptions, scriptSrc } from '../lib/join';
import { observeModel, visitModel } from '../lib/screens';
import { observerCopy } from '../lib/features';
import { api, desktop, state } from '../state';
import { button, h, icon, loading, mount, muted, page } from '../ui/dom';
import type { ScreenContext } from '../ui/context';
import { asKitError, bookingGone, joinProblem } from '../ui/problems';
import { shopPanel, type ShopPanel } from './shop';

interface ExternalApi {
  on?: (event: string, cb: (...args: unknown[]) => void) => void;
  dispose?: () => void;
}
type ExternalApiClass = new (domain: string, options: Record<string, unknown>) => ExternalApi;

let scriptPromise: Promise<ExternalApiClass> | null = null;

/** Load the External API script once; resolves with window.MeetHourExternalAPI. */
export function loadExternalApi(join: Join): Promise<ExternalApiClass> {
  const w = window as unknown as { MeetHourExternalAPI?: ExternalApiClass };
  if (w.MeetHourExternalAPI) return Promise.resolve(w.MeetHourExternalAPI);
  const src = scriptSrc(join);
  if (!src) return Promise.reject(new Error(`The Meet Hour meeting script must come from https://api.meethour.io (the join answer named ${join.scriptUrl || 'none'}).`));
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

const clock = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** External API events the app notes (the conference's own names). */
export const MEETING_EVENTS = ['prejoinScreenLoaded', 'videoConferenceJoined', 'videoConferenceLeft', 'readyToClose', 'errorOccurred', 'cameraError', 'micError', 'browserSupport'];
const meetingLog: { event: string; at: string; data?: string }[] = [];
(window as unknown as { __kitMeetingEvents: typeof meetingLog }).__kitMeetingEvents = meetingLog;

interface StageOptions {
  title: string;
  leaveLabel?: string;
  notice?: string | null;
  observer?: boolean;
  side?: { label: string; panel: () => HTMLElement } | null;
  onEnd: (reason: string) => void;
}

/** The window does not allow this meeting address yet: allow it (a restart) or go back. */
function newDomain(ctx: ScreenContext, domain: string, back: string): HTMLElement {
  const allow = button(`Allow ${domain} and restart`, () => {
    allow.disabled = true;
    void desktop.allowConferenceDomain(domain);
  }, { icon: 'refresh-cw', testId: 'allow-domain' });
  return page(null, h('section', { class: 'card problem narrow', role: 'alert', 'data-testid': 'new-domain' },
    h('div', { class: 'ico' }, icon('shield')),
    h('h2', null, `This kit's meetings run on ${domain}`),
    muted(`The app opens meetings only from addresses it allows (so far: ${state.settings.conferenceDomains.join(', ')}). Allow ${domain} once: the app restarts, then join again.`),
    h('div', { class: 'actions' }, allow, button('Back', () => ctx.go(back), { variant: 'ghost' }))));
}

/** The meeting screen for a join answer. */
function meetingStage(ctx: ScreenContext, join: Join, opts: StageOptions): HTMLElement {
  ctx.meeting(true);
  const { domain, options } = meetingOptions(join, { observer: opts.observer });
  const endsAt = demoEndsAt(join);
  const frameBox = h('div', { class: 'meeting-frame', 'data-testid': 'meeting', 'data-room': join.meetingId, 'data-domain': domain });
  const sub = h('span', { class: 'sub', 'data-testid': 'meeting-sub' }, endsAt ? `Demo meeting · ends ${clock(endsAt)}` : 'Connecting…');
  const sidePanel = h('aside', { class: 'meeting-side', hidden: true, 'aria-label': opts.side?.label ?? '' });
  let meeting: ExternalApi | null = null;
  let ended = false;
  const note = (event: string, data?: unknown) => {
    let text = '';
    try { text = data === undefined ? '' : JSON.stringify(data).slice(0, 300); } catch { /* not JSON */ }
    meetingLog.push({ event, at: new Date().toISOString(), ...(text ? { data: text } : {}) });
    frameBox.dataset.meeting = event;
  };
  const close = () => {
    try { meeting?.dispose?.(); } catch { /* already closed */ }
    meeting = null;
    void desktop.meetingMedia(null);
  };
  const end = (reason: string) => {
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

  void desktop.meetingMedia(domain)
    .then(() => loadExternalApi(join))
    .then((MeetHourExternalAPI) => {
      if (!ctx.alive() || ended) return;
      meeting = new MeetHourExternalAPI(domain, { ...options, parentNode: frameBox, width: '100%', height: '100%' });
      const frame = frameBox.querySelector('iframe');
      if (frame) {
        frame.style.display = 'block';
        frame.addEventListener('load', () => note('frameLoaded'));
      }
      // What the meeting reports (the pre-join screen, joined, errors), on the frame's data-meeting attribute and in
      // window.__kitMeetingEvents, for support and for the window tests.
      for (const event of MEETING_EVENTS) meeting.on?.(event, (data: unknown) => note(event, data));
      meeting.on?.('videoConferenceJoined', () => { if (!endsAt) sub.textContent = ''; });
      meeting.on?.('readyToClose', () => end('left'));
    })
    .catch((e: unknown) => {
      if (!ctx.alive()) return;
      mount(frameBox, h('div', { class: 'meeting-error', role: 'alert', 'data-testid': 'meeting-error' },
        h('h2', null, 'The meeting could not open'), h('p', null, e instanceof Error ? e.message : String(e)),
        button('Leave', () => end('error'), { variant: 'ghost' })));
    });
  return stage;
}

const waitingView = (text: string) => h('div', { class: 'meeting-loading' }, loading(text));

/** True when the window allows frames from the meeting's address (see newDomain). */
const allowed = (join: Join) => state.settings.conferenceDomains.includes(meetingHost(join.domain));

/** The guest's meeting: POST /bookings/{id}/join. Not admitted yet: the waiting room; not paid yet (402): the payment step. */
export function visitScreen(view: HTMLElement, ctx: ScreenContext): void {
  const id = ctx.params.id;
  const enc = encodeURIComponent(id);
  const u = state.kit.useCase;
  const m = visitModel(u, state.payments);

  async function load(): Promise<void> {
    mount(view, waitingView(`Getting your ${u.session.noun} ready…`));
    try {
      const r = await api.join(id);
      if (!ctx.alive()) return;
      if (!allowed(r.join)) {
        mount(view, newDomain(ctx, meetingHost(r.join.domain), `/waiting/${enc}`));
        return;
      }
      let shop: ShopPanel | null = null;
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
      const err = asKitError(e);
      if (err.code === 'not_admitted') return ctx.replace(`/waiting/${enc}`);
      if (err.code === 'not_on_device' || err.status === 404) {
        mount(view, page(null, bookingGone(u, err.code === 'not_on_device', ctx.go)));
        return;
      }
      if (isPaymentRequired(err)) return ctx.replace(`/pay/${enc}`);
      mount(view, page(null, joinProblem(err, { onRetry: () => void load(), go: ctx.go, onPay: () => ctx.go(`/pay/${enc}`) })));
    }
  }
  void load();
}

/**
 * The host's side of a session: joins as moderator, or, with ?observe=1 (quality review), as the silent observer
 * (POST /host/sessions/{id}/observe: the read-only toolbar, invite, recording and streaming off, microphone and camera
 * off). In demo mode the observer is visible (join.observerVisible) and the bar says so.
 */
export function hostSessionScreen(view: HTMLElement, ctx: ScreenContext): void {
  const id = ctx.params.id;
  const observing = ctx.query.observe === '1' || ctx.query.observe === 'true';
  const u = state.kit.useCase;

  async function load(): Promise<void> {
    mount(view, waitingView(observing ? `${observerCopy(u).title}…` : 'Starting…'));
    try {
      // The observer's name is the kit server's; the host joins as the use case's host label.
      const r = observing ? await api.host.observe(id) : await api.host.join(id, u.hostLabel);
      if (!ctx.alive()) return;
      if (!allowed(r.join)) {
        mount(view, newDomain(ctx, meetingHost(r.join.domain), '/host'));
        return;
      }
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
      const err = e instanceof KitApiError ? e : asKitError(e);
      mount(view, page(null, joinProblem(err, { onRetry: () => void load(), go: ctx.go, backTo: '/host' })));
    }
  }
  void load();
}
