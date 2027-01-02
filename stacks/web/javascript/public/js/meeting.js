// The embedded Meet Hour meeting, with the Meet Hour External API script (external_api.min.js). The kit API's join
// answer has everything it needs: the script's address (scriptUrl), the conference domain, the meeting id, the
// person's token (jwt, with their role: moderator for the host, participant for guests), the passcode, the API key,
// and the kit's meeting look (conference.toolbar and conference.config).
import { html } from './kit.js';

/** @type {Promise<any> | null} */
let loading = null;

/** Load {scriptUrl}?apiKey=... once; resolves with window.MeetHourExternalAPI. */
function loadExternalApi(/** @type {any} */ join) {
  if (window.MeetHourExternalAPI) return Promise.resolve(window.MeetHourExternalAPI);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.async = true;
      script.src = `${join.scriptUrl}${join.scriptUrl.includes('?') ? '&' : '?'}apiKey=${encodeURIComponent(join.apiKey || '')}`;
      script.onload = () => (window.MeetHourExternalAPI ? resolve(window.MeetHourExternalAPI) : reject(new Error('The Meet Hour meeting script did not start.')));
      script.onerror = () => { loading = null; reject(new Error(`The Meet Hour meeting script could not be loaded (${join.scriptUrl}).`)); };
      document.head.appendChild(script);
    });
  }
  return loading;
}

/** The meeting's place on the page; mountMeeting() puts the meeting into it. */
export const meetingBox = () => html`<div class="meeting" data-testid="meeting"><div data-meeting-frame></div></div>`;

/**
 * Start the meeting inside root's meeting box. The token already carries the kit's Conference UI and Config Settings;
 * the same values here cover the embed: conference.toolbar as configOverwrite.toolbarButtons (the conference takes the
 * toolbar from there in an iframe; interfaceConfigOverwrite.TOOLBAR_BUTTONS too is harmless) and conference.config as
 * configOverwrite. onLeave runs when the meeting ends or the person leaves (readyToClose).
 * @param {Element} root
 * @param {any} join
 * @param {{ onLeave: () => void, onProblem: (e: Error) => void }} handlers
 */
export function mountMeeting(root, join, { onLeave, onProblem }) {
  const parentNode = /** @type {HTMLElement} */ (root.querySelector('[data-meeting-frame]'));
  loadExternalApi(join).then((MeetHourExternalAPI) => {
    const conference = join.conference || {};
    const meeting = new MeetHourExternalAPI(join.domain, {
      roomName: join.meetingId,
      jwt: join.jwt,
      pcode: join.passcode,
      apiKey: join.apiKey,
      parentNode,
      userInfo: { displayName: join.displayName },
      configOverwrite: { disableInviteFunctions: true, ...(conference.config || {}), toolbarButtons: conference.toolbar },
      interfaceConfigOverwrite: { DISABLE_TOURS: true, TOOLBAR_BUTTONS: conference.toolbar },
    });
    /** @type {any} */ (parentNode).meetHour = meeting;
    parentNode.style.height = '100%';
    parentNode.style.width = '100%';
    // A block iframe: an inline one sits on the text baseline and would stick out below the rounded frame.
    const frame = parentNode.querySelector('iframe');
    if (frame) frame.style.display = 'block';
    meeting.on('readyToClose', () => onLeave());
  }).catch(onProblem);
}

/** Close the meeting inside root (when the page moves on). */
export function closeMeeting(/** @type {Element} */ root) {
  const node = /** @type {any} */ (root.querySelector('[data-meeting-frame]'));
  try { node?.meetHour?.dispose?.(); } catch { /* already closed */ }
}
