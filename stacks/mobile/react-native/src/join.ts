// From the kit API's `join` answer to the Meet Hour React Native SDK's conference options (MeetHourView `options`).
// The kit server decides how the meeting looks and behaves (Meeting settings on the host dashboard); the app passes
// its feature flags and pre-join choice straight to the SDK.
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

/** Off for the silent observer whatever the server sends: it watches, it does not take part. */
export const OBSERVER_OFF = ['chat.enabled', 'raise-hand.enabled', 'invite.enabled'] as const;

/** The feature flags the kit API documents (contract/kit-api.md › Meeting look and behaviour). */
export const KNOWN_FLAGS = [
  'chat.enabled', 'raise-hand.enabled', 'recording.enabled', 'live-streaming.enabled', 'tile-view.enabled',
  'invite.enabled', 'video-share.enabled', 'close-captions.enabled', 'toolbox.enabled', 'prejoinpage.enabled',
  'welcomepage.enabled',
] as const;

// Toolbar button → feature flag, the same mapping as the kit server (web/lib/conference.ts featureFlags()).
const FROM_TOOLBAR: Record<string, string> = {
  'chat.enabled': 'chat',
  'invite.enabled': 'invite',
  'raise-hand.enabled': 'raisehand',
  'recording.enabled': 'recording',
  'live-streaming.enabled': 'livestreaming',
  'tile-view.enabled': 'tileview',
  'video-share.enabled': 'sharedvideo',
  'close-captions.enabled': 'closedcaptions',
};

const asBool = (v: unknown): boolean | undefined =>
  typeof v === 'boolean' ? v : v === 'true' || v === 1 ? true : v === 'false' || v === 0 ? false : undefined;

/** Pre-join page: on unless the kit's Config Settings turn it off. */
export function prejoinEnabled(join: Pick<Join, 'conference'>): boolean {
  return asBool(join.conference?.config?.prejoinPageEnabled) !== false;
}

/**
 * The SDK feature flags: the server's `conference.featureFlags` (booleans only), filled in from the toolbar when an
 * older kit server sends none. The welcome page is always off (the app is the welcome page) and the pre-join flag
 * always matches prejoinPageEnabled.
 */
export function featureFlags(join: Pick<Join, 'conference'>): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  const fromServer = join.conference?.featureFlags ?? {};
  for (const [key, value] of Object.entries(fromServer)) {
    const b = asBool(value);
    if (b !== undefined && /^[a-z0-9.-]+$/i.test(key)) out[key] = b;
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
 * flags with chat, raise hand and invite off, and starts with microphone and camera off.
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
