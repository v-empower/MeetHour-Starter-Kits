// From the kit API's `join` answer to the Meet Hour React Native SDK's conference options (MeetHourView `options`).
// The kit server decides how the meeting looks and behaves (Meeting settings on the host dashboard). The toolbar comes
// from the join token itself (ui_config.TOOLBAR_BUTTONS with applyMeetingSettings: "true", contract "Mobile rules");
// the app passes only the feature flags the SDK acts on, and the pre-join choice.
import type { Join } from './api';

/** The options MeetHourView takes (react-native-meet-hour-sdk MeetHourConferenceOptions). */
export interface MeetHourOptions {
  room: string;
  serverUrl: string;
  token: string;
  pcode: string;
  userInfo: { displayName: string; email?: string };
  prejoinPageEnabled: boolean;
  disableInviteFunctions: boolean;
  featureFlags: Record<string, boolean>;
  subject?: string;
  audioMuted?: boolean;
  videoMuted?: boolean;
}

/**
 * Off for the silent observer whatever the server sends. Its read-only buttons come from the token's toolbar (the
 * ghost buttons); these flags keep inviting, recording and streaming out of its meeting too.
 */
export const OBSERVER_OFF = ['invite.enabled', 'recording.enabled', 'live-streaming.enabled'] as const;

/** The feature flags the kit API sends and the mobile SDKs act on (contract/kit-api.md › Mobile rules). */
export const KNOWN_FLAGS = [
  'recording.enabled', 'live-streaming.enabled', 'tile-view.enabled', 'invite.enabled', 'video-share.enabled',
  'toolbox.enabled', 'prejoinpage.enabled', 'welcomepage.enabled',
] as const;

/** Flags the mobile meeting ignores (the token's toolbar decides chat, raise hand and captions): never passed on. */
export const IGNORED_FLAGS: readonly string[] = ['chat.enabled', 'raise-hand.enabled', 'close-captions.enabled'];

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
 * The SDK feature flags: the server's `conference.featureFlags` (booleans only, without the flags the mobile meeting
 * ignores), filled in from the toolbar when an older kit server sends none. The welcome page is always off (the app is the welcome page) and the pre-join flag
 * always matches prejoinPageEnabled.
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

/** https://<domain>, whatever form the domain comes in ("meethour.io", "https://meethour.io/"). */
export function serverUrl(domain: string): string {
  const host = (domain || 'meethour.io').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return `https://${host}`;
}

/**
 * MeetHourView options for a join. The silent observer (join.role "observer", or extra.observer) gets the server's
 * flags with invite, recording and live streaming off (its buttons are the token's ghost toolbar), and starts with
 * microphone and camera off.
 */
export function meetHourOptions(join: Join, extra: { email?: string; subject?: string; observer?: boolean } = {}): MeetHourOptions {
  const observer = extra.observer ?? join.role === 'observer';
  const flags = featureFlags(join);
  if (observer) for (const flag of OBSERVER_OFF) flags[flag] = false;
  const options: MeetHourOptions = {
    room: join.meetingId,
    serverUrl: serverUrl(join.domain),
    token: join.jwt,
    pcode: join.passcode ?? '',
    userInfo: { displayName: join.displayName },
    prejoinPageEnabled: prejoinEnabled(join),
    // Invite links would point at the meeting itself, outside the kit; only the host's toolbar choice turns them on.
    disableInviteFunctions: flags['invite.enabled'] !== true,
    featureFlags: flags,
  };
  if (observer) {
    options.audioMuted = true;
    options.videoMuted = true;
  }
  if (extra.email) options.userInfo.email = extra.email;
  if (extra.subject) options.subject = extra.subject;
  return options;
}

/** When a demo meeting ends ("10:42"), or null for live meetings. */
export function demoEndsAt(join: Pick<Join, 'demo' | 'expiresAt'>): Date | null {
  if (!join.demo || !join.expiresAt) return null;
  const d = new Date(join.expiresAt);
  return Number.isNaN(d.getTime()) ? null : d;
}
