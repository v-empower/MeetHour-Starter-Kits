// Why something could not load, and what to do about it: the kit server is not reachable, demo meetings are switched
// off, the Meet Hour plan lacks a feature (plan_required), the booking is not paid (payment_required), it is too early
// to join, the meeting could not open.
import { isPlanRequired, isUnreachable, planName, planRequiredMessage } from '../shared/api.js';
import { payCopy } from '../shared/features.js';
import { state } from './state.js';
import { button, card, h, icon, muted } from './dom.js';

function panel(ico, title, body, actions) {
  return card({ class: 'problem', role: 'alert', 'data-testid': 'problem' },
    h('div', { class: 'ico' }, icon(ico)),
    h('h2', null, title),
    ...body,
    actions.length ? h('div', { class: 'actions' }, ...actions) : null);
}

/** The kit server did not answer: the URL the app tried and how to point it elsewhere. */
export function serverUnreachable(error, onRetry, go) {
  const tried = error?.url || state.settings.apiBase;
  return panel('wifi-off', "Can't reach the kit server", [
    muted('The app tried:'),
    h('p', { class: 'mono' }, tried),
    muted("Start the kit's web app (it serves the kit API), then try again. If it runs on another computer or port, set its address in Settings."),
    state.source === 'bundled' ? muted("Until it answers, the app shows the theme and texts packaged in it; the kit server's own (.env) win once it is reachable.") : null,
  ], [
    onRetry ? button('Try again', onRetry, { icon: 'refresh-cw' }) : null,
    go ? button('Settings', () => go('/settings'), { variant: 'ghost', icon: 'settings' }) : null,
  ].filter(Boolean));
}

/** 503 demo_unavailable: the kit runs in demo mode and Meet Hour's demo meetings are switched off. */
export function demoUnavailable(message, back) {
  return panel('video-off', 'Demo meetings are not available right now', [
    muted(message),
    h('p', null, "Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in the kit server's .env (Meet Hour dashboard › Developers) and restart it. Everything else in this kit works the same."),
  ], [back]);
}

/** 402 plan_required (live mode): the kit's Meet Hour account needs another plan for this use case. */
export function planRequired(error, back) {
  const name = planName(error.body.plan);
  return panel('lock', name ? `Needs the Meet Hour ${name} plan` : 'Needs another Meet Hour plan', [
    h('p', null, planRequiredMessage(error)),
    muted("The kit's Meet Hour account does not have this feature. Upgrade the account (Meet Hour dashboard › Plans), or try the kit in demo mode, which works without any plan."),
  ], back ? [back] : []);
}

/** Any error from joining a meeting, with the right panel for it. */
export function joinProblem(error, { onRetry, go, backTo = '/', onPay } = {}) {
  const back = button(backTo === '/host' ? 'Back to the dashboard' : 'Back to home', () => go(backTo), { variant: 'ghost' });
  if (error.code === 'network' || error.code === 'timeout') return serverUnreachable(error, onRetry, go);
  if (error.code === 'demo_unavailable') return demoUnavailable(error.message, back);
  if (error.code === 'plan_required') return planRequired(error, back);
  if (error.code === 'payment_required' || error.status === 402) {
    const copy = state.kit ? payCopy(state.kit.useCase) : { required: 'Please pay to join.', title: 'Payment' };
    return panel('credit-card', copy.required, [error.message && error.message !== copy.required ? muted(error.message) : null],
      [onPay ? button(copy.title, onPay, { icon: 'credit-card' }) : null, back].filter(Boolean));
  }
  const early = error.code === 'too_early';
  const startsAt = typeof error.body.startsAt === 'string' ? new Date(error.body.startsAt) : null;
  return panel(early ? 'clock' : 'alert-triangle', early ? 'It is a little early' : error.code === 'ended' ? 'This has ended' : 'The meeting could not open', [
    muted(error.message),
    early && startsAt && !Number.isNaN(startsAt.getTime())
      ? h('p', null, `Come back a few minutes before ${startsAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`) : null,
  ], [onRetry ? button('Try again', onRetry, { icon: 'refresh-cw' }) : null, back].filter(Boolean));
}

/** A load error on a regular screen: the unreachable panel for network failures, the message otherwise. */
export function loadProblem(error, onRetry, go) {
  if (isUnreachable(error)) return serverUnreachable(error, onRetry, go);
  if (isPlanRequired(error)) return planRequired(error, null);
  return panel('alert-triangle', 'Something went wrong', [muted(error instanceof Error ? error.message : String(error))],
    onRetry ? [button('Try again', onRetry, { icon: 'refresh-cw' })] : []);
}

/** A booking that is not saved on this computer, or no longer on the kit server. */
export function bookingGone(u, notOnDevice, go) {
  return card({ class: 'narrow' },
    h('h2', null, notOnDevice ? `This ${u.session.noun} is not saved on this computer` : 'This booking was not found'),
    muted(notOnDevice ? `Book again, or open the ${u.session.noun} on the computer or phone you booked it with.` : 'It may have been removed on the kit server. You can book again.'),
    button('Back to home', () => go('/'), { variant: 'ghost' }));
}
