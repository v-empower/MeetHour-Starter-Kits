// From the kit API's `join` answer to the Meet Hour External API (the `external_api.min.js` script at join.scriptUrl),
// which opens the meeting inside the app window: new MeetHourExternalAPI(domain, options).
//
// The kit server decides how the meeting looks and behaves (Meeting settings on the host dashboard): the join token
// carries the Conference UI / Config Settings, and the same values go into the embed here, as on the web kit's meeting
// page. The toolbar is `configOverwrite.toolbarButtons` = join.conference.toolbar (the conference reads the toolbar of
// an embedded meeting from there). Of the feature flags (join.conference.featureFlags), the web meeting acts on the
// pre-join page and invite; the others (recording, live streaming, tile view, shared video, the toolbox) are buttons, so
// the toolbar already says them. Chat, raise hand and captions flags are never sent, and the app never calls
// setInterfaceConfigOverride (no published Meet Hour SDK has it).
import type { Join } from './api';

/** Off for the silent observer whatever the server sends; its read-only buttons come from the token's ghost toolbar. */
export const OBSERVER_OFF = ['invite.enabled', 'recording.enabled', 'live-streaming.enabled'] as const;

/** The feature flags the kit API sends (contract/kit-api.md › Mobile rules). */
export const KNOWN_FLAGS = [
  'recording.enabled', 'live-streaming.enabled', 'tile-view.enabled', 'invite.enabled', 'video-share.enabled',
  'toolbox.enabled', 'prejoinpage.enabled', 'welcomepage.enabled',
] as const;

/** Flags no Meet Hour meeting acts on (the token's toolbar decides chat, raise hand and captions): never passed on. */
export const IGNORED_FLAGS: readonly string[] = ['chat.enabled', 'raise-hand.enabled', 'close-captions.enabled'];

/** The only address the External API script may come from (the window's Content Security Policy allows it alone). */
export const MEET_HOUR_API = 'https://api.meethour.io';

// Toolbar button → feature flag, the same mapping as the kit server (web/lib/conference.ts featureFlags()).
const FROM_TOOLBAR: Record<string, string> = {
  'invite.enabled': 'invite',
  'recording.enabled': 'recording',
  'live-streaming.enabled': 'livestreaming',
  'tile-view.enabled': 'tileview',
  'video-share.enabled': 'sharedvideo',
};

const asBool = (v: unknown): boolean | undefined =>
  typeof v === 'boolean' ? v : v === 'true' || v === 1 ? true : v === 'false' || v === 0 ? false : undefined;

/** Pre-join page: on unless the kit's Config Settings turn it off. */
export function prejoinEnabled(join: Pick<Join, 'conference'>): boolean {
  return asBool(join.conference?.config?.prejoinPageEnabled) !== false;
}

/**
 * The feature flags: the server's `conference.featureFlags` (booleans only, without the flags no meeting acts on),
 * filled in from the toolbar when an older kit server sends none. The welcome page is always off (the app is the
 * welcome page) and the pre-join flag always matches prejoinPageEnabled.
 */
export function featureFlags(join: Pick<Join, 'conference'>): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  const fromServer = join.conference?.featureFlags ?? {};
  for (const [key, value] of Object.entries(fromServer)) {
    const b = asBool(value);
    if (b !== undefined && /^[a-z0-9.-]+$/i.test(key) && !IGNORED_FLAGS.includes(key)) out[key] = b;
  }
  const toolbar = join.conference?.toolbar;
  if (Array.isArray(toolbar)) {
    for (const [flag, button] of Object.entries(FROM_TOOLBAR)) if (!(flag in out)) out[flag] = toolbar.includes(button);
    if (!('toolbox.enabled' in out)) out['toolbox.enabled'] = toolbar.length > 0;
  }
  out['prejoinpage.enabled'] = prejoinEnabled(join);
  out['welcomepage.enabled'] = false;
  return out;
}

/** "meethour.io", whatever form the domain comes in ("meethour.io", "https://meethour.io/"); meethour.io when unusable. */
export function meetingHost(domain: string | null | undefined): string {
  const host = String(domain || 'meethour.io').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) ? host : 'meethour.io';
}

/** https://<domain>: the meeting's origin, the only one that gets the camera and microphone. */
export function serverUrl(domain: string | null | undefined): string {
  return `https://${meetingHost(domain)}`;
}

/**
 * The External API script with the API key, as the web kit loads it; null unless it is served by Meet Hour
 * (https://api.meethour.io), the only script address the window allows.
 */
export function scriptSrc(join: Pick<Join, 'scriptUrl' | 'apiKey'>): string | null {
  const url = String(join.scriptUrl || '');
  if (!url.startsWith(`${MEET_HOUR_API}/`)) return null;
  return `${url}${url.includes('?') ? '&' : '?'}apiKey=${encodeURIComponent(join.apiKey || '')}`;
}

/** Strings "true" / "false" from the dashboard's Config Settings as booleans; numbers and other values as they are. */
function configValues(config: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config ?? {})) {
    if (!/^[A-Za-z0-9_.]+$/.test(key)) continue;
    const b = typeof value === 'string' ? asBool(value) : undefined;
    out[key] = b === undefined ? value : b;
  }
  return out;
}

/** What new MeetHourExternalAPI(domain, options) gets (parentNode, width and height are added by the meeting screen). */
export interface ExternalApiOptions {
  roomName: string;
  jwt: string;
  pcode: string;
  apiKey: string;
  userInfo: { displayName: string; email?: string };
  configOverwrite: Record<string, unknown>;
  interfaceConfigOverwrite: Record<string, unknown>;
}

export interface MeetingOptions {
  domain: string;
  options: ExternalApiOptions;
  flags: Record<string, boolean>;
  observer: boolean;
}

/**
 * The External API's arguments for a join. The silent observer (join.role "observer", or extra.observer) gets invite,
 * recording and live streaming off and starts with microphone and camera off; its buttons are the token's read-only
 * ghost toolbar.
 */
export function meetingOptions(join: Join, extra: { email?: string; observer?: boolean } = {}): MeetingOptions {
  const observer = extra.observer ?? join.role === 'observer';
  const flags = featureFlags(join);
  if (observer) for (const flag of OBSERVER_OFF) flags[flag] = false;
  const toolbar = Array.isArray(join.conference?.toolbar) ? join.conference.toolbar.filter((b): b is string => typeof b === 'string') : null;
  const configOverwrite: Record<string, unknown> = {
    ...configValues(join.conference?.config),
    prejoinPageEnabled: flags['prejoinpage.enabled'],
    // Invite links would point at the meeting itself, outside the kit; only the host's toolbar choice turns them on.
    disableInviteFunctions: flags['invite.enabled'] !== true,
    // The meeting already runs in a desktop app: no "Launch in the desktop app / Continue with browser" page first.
    disableDeepLinking: true,
    ...(toolbar ? { toolbarButtons: toolbar } : {}),
    ...(observer ? { startWithAudioMuted: true, startWithVideoMuted: true } : {}),
  };
  return {
    domain: meetingHost(join.domain),
    options: {
      roomName: join.meetingId,
      jwt: join.jwt,
      pcode: join.passcode || '',
      apiKey: join.apiKey || '',
      userInfo: { displayName: join.displayName, ...(extra.email ? { email: extra.email } : {}) },
      configOverwrite,
      // The conference drops TOOLBAR_BUTTONS from an embedded meeting (configOverwrite.toolbarButtons counts); harmless.
      interfaceConfigOverwrite: { DISABLE_TOURS: true, ...(toolbar ? { TOOLBAR_BUTTONS: toolbar } : {}) },
    },
    flags,
    observer,
  };
}

/** When a demo meeting ends, or null for live meetings. */
export function demoEndsAt(join: Pick<Join, 'demo' | 'expiresAt'>): Date | null {
  if (!join.demo || !join.expiresAt) return null;
  const d = new Date(join.expiresAt);
  return Number.isNaN(d.getTime()) ? null : d;
}
