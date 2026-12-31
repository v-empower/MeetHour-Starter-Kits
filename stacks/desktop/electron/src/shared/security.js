// The window's security rules, as pure functions the main process applies and the tests check:
//  - camera, microphone (and screen sharing, full screen) only for the meeting's own origin (https://<join.domain>);
//  - the window stays on the app's own pages; web links (Stripe Checkout, the conference's help pages) open in the
//    system browser, https only (http only for the kit server on this computer);
//  - the page's Content-Security-Policy.

/** The app's own pages: app://kit/renderer/index.html (a custom, secure scheme instead of file://). */
export const APP_SCHEME = 'app';
export const APP_HOST = 'kit';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

/** What the meeting frame may ask for (storage-access: its own cookies inside the app's page). Everything else is refused, for every page. */
export const MEETING_PERMISSIONS = ['media', 'fullscreen', 'display-capture', 'clipboard-sanitized-write', 'speaker-selection', 'storage-access'];

/** The origin of a URL ("https://meethour.io"), or '' when it has none. */
export function originOf(url) {
  try {
    const u = new URL(String(url));
    return u.origin === 'null' ? '' : u.origin;
  } catch {
    return '';
  }
}

/**
 * Grant a permission? Only when a meeting is open (allowedOrigin = https://<join.domain>), only to that origin, and
 * only what a meeting needs. Media requests must ask for audio and/or video only.
 * @param {{ permission: string, requestingUrl?: string, securityOrigin?: string, allowedOrigin: string | null, mediaTypes?: string[] }} req
 */
export function permissionAllowed({ permission, requestingUrl, securityOrigin, allowedOrigin, mediaTypes }) {
  if (!allowedOrigin || !/^https:\/\//.test(allowedOrigin)) return false;
  if (!MEETING_PERMISSIONS.includes(permission)) return false;
  const origin = originOf(securityOrigin || requestingUrl || '');
  if (origin !== allowedOrigin) return false;
  if (permission === 'media' && Array.isArray(mediaTypes) && mediaTypes.some((t) => t !== 'audio' && t !== 'video')) return false;
  return true;
}

/** Open this link in the system browser? https anywhere, http only on this computer (the kit's web app). */
export function isExternalUrlAllowed(url) {
  try {
    const u = new URL(String(url));
    if (u.username || u.password) return false;
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]');
  } catch {
    return false;
  }
}

/** May the window itself load this URL? Only the app's own pages. */
export function isAppUrl(url) {
  return originOf(url) === APP_ORIGIN || String(url).startsWith(`${APP_ORIGIN}/`);
}

/**
 * The page's Content-Security-Policy: its own scripts and the Meet Hour External API script (https), the meeting
 * frame (https), images from the kit server (http on a computer of the local network too) and the theme photo
 * sources, no plugins, no other connections (the kit API is called by the main process).
 */
export function contentSecurityPolicy() {
  return [
    "default-src 'self'",
    "script-src 'self' https:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: http: https:",
    'frame-src https:',
    "connect-src 'self' https:",
    "media-src 'self' https: blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

/** The Content-Type for a file the app serves. */
export function contentType(path) {
  const ext = String(path).match(/\.[a-z0-9]+$/i)?.[0]?.toLowerCase() ?? '';
  return TYPES[ext] ?? 'application/octet-stream';
}

/**
 * The file behind an app:// URL, relative to src/: only renderer/ and shared/ are served (never main/ or preload/),
 * no "..", no hidden files. null = not found.
 */
export function appPath(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return null;
  }
  if (u.protocol !== `${APP_SCHEME}:` || u.host !== APP_HOST) return null;
  let path;
  try {
    path = decodeURIComponent(u.pathname).replace(/^\/+/, '');
  } catch {
    return null;
  }
  if (!path) path = 'renderer/index.html';
  const parts = path.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.') || p.includes('\\'))) return null;
  if (parts[0] !== 'renderer' && parts[0] !== 'shared') return null;
  return parts.join('/');
}
