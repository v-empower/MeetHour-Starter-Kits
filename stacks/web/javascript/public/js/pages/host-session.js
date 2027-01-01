// The host's side of a session:
//  - /host/session/<id>: POST /api/kit/host/sessions/{id}/join answers a join with role "host" (a moderator: admits
//    from the lobby, ends the meeting for everyone);
//  - /host/session/<id>/observe (quality review): POST .../observe answers role "observer", the silent observer with
//    the read-only buttons (hidden in live mode with Meet Hour Ghost mode; in demo mode the page says they are seen).
// The host code stays on the server: the browser sends only the httpOnly cookie from signing in (no cookie: 401, back
// to the sign-in).
import { api, config, html, icon, joinProblem, on, pathId, show } from '../kit.js';
import { frame } from '../layout.js';
import { closeMeeting, meetingBox, mountMeeting } from '../meeting.js';

export async function start() {
  const kit = await config();
  frame(kit);
  const u = kit.useCase;
  const id = pathId();
  const observer = location.pathname.endsWith('/observe');
  const o = u.copy.observer || {};
  const root = /** @type {Element} */ (document.getElementById('visit'));
  const back = () => { closeMeeting(root); location.assign('/host'); };
  const problem = (/** @type {string | undefined} */ code, /** @type {string} */ message) => { closeMeeting(root); show(root, joinProblem(code, message)); };
  on(root, 'click', '[data-back]', back);

  try {
    const { join } = await api(`/api/kit/host/sessions/${encodeURIComponent(id)}/${observer ? 'observe' : 'join'}`, { method: 'POST', body: JSON.stringify({ name: u.hostLabel }) });
    show(root, html`<div class="meeting-bar">
        ${observer
          ? html`<div class="observer-head"><span class="pay-tile" aria-hidden="true">${icon('eye-off', 20)}</span><div><h1 style="font-size: 24px; margin: 0">${o.title}</h1><p class="muted" style="margin: 0">${o.hint}</p></div></div>`
          : html`<h1 style="font-size: 24px; margin: 0">${u.hostLabel} view</h1>`}
        <span>${join.demo ? html`<span class="badge wait">Demo meeting</span>` : null} <button class="btn ghost small" type="button" data-back>Back to dashboard</button></span>
      </div>
      ${observer && join.observerVisible ? html`<div class="alert" role="status">${o.visible}</div>` : null}
      ${meetingBox()}`);
    mountMeeting(root, join, { onLeave: back, onProblem: (e) => problem('script', e.message) });
  } catch (e) {
    const err = /** @type {Error & { code?: string, status?: number }} */ (e);
    if (err.status === 401) location.replace('/host');
    else problem(err.code, err.message);
  }
}
