// From the kit API's `join` answer to the meeting this app opens. There is no Meet Hour Capacitor plugin, so the app
// does not embed a native SDK: it opens the person's own meeting link (join.joinUrl,
// https://<domain>/<meetingId>?pcode=<passcode>&mt=<jwt>) in Capacitor's in-app browser (SFSafariViewController on
// iOS, Chrome Custom Tabs on Android), where the Meet Hour web conference runs. The token decides the role, the toolbar
// (ui_config.TOOLBAR_BUTTONS) and the look; the kit server's feature flags are for native SDKs and are not used here.
import type { Join } from './api';

/** https://<domain>, whatever form the domain comes in ("meethour.io", "https://meethour.io/"). */
export function serverUrl(domain: string): string {
  const host = (domain || 'meethour.io').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return `https://${host}`;
}

const isHttps = (u: unknown): u is string => typeof u === 'string' && /^https:\/\/[^\s/]+\/\S+/i.test(u);

/**
 * Settings the web conference reads from the link's #fragment (a fragment stays on the device: it is never sent to a
 * server). Every link turns off the conference's "use the Meet Hour app" page for phones, which would send the person
 * out of the kit's app: the in-app browser goes straight to the pre-join page.
 */
export const LINK_FRAGMENT = 'config.disableDeepLinking=true';
/** The silent observer also starts with microphone and camera off. */
export const OBSERVER_FRAGMENT = 'config.startWithAudioMuted=true&config.startWithVideoMuted=true';

/**
 * The link to open: the join answer's own joinUrl, or the same link built from its fields when an older kit server
 * sends none, with the settings above in its fragment.
 */
export function meetingLink(join: Join, extra: { observer?: boolean } = {}): string {
  const observer = extra.observer ?? join.role === 'observer';
  let link: string;
  if (isHttps(join.joinUrl)) {
    link = join.joinUrl;
  } else {
    const q = new URLSearchParams();
    if (join.passcode) q.set('pcode', join.passcode);
    if (join.jwt) q.set('mt', join.jwt);
    const query = q.toString();
    link = `${serverUrl(join.domain)}/${encodeURIComponent(join.meetingId)}${query ? `?${query}` : ''}`;
  }
  const fragment = observer ? `${LINK_FRAGMENT}&${OBSERVER_FRAGMENT}` : LINK_FRAGMENT;
  return link.includes('#') ? `${link}&${fragment}` : `${link}#${fragment}`;
}

/** The meeting's host: what the in-app browser shows in its address bar. */
export function meetingHost(link: string): string {
  try {
    return new URL(link).host;
  } catch {
    return '';
  }
}

/** When a demo meeting ends ("10:42"), or null for live meetings. */
export function demoEndsAt(join: Pick<Join, 'demo' | 'expiresAt'>): Date | null {
  if (!join.demo || !join.expiresAt) return null;
  const d = new Date(join.expiresAt);
  return Number.isNaN(d.getTime()) ? null : d;
}
