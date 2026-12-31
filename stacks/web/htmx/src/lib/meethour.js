// Meet Hour API v1.2 client for the kit backend (server only): access token, schedule meeting, join token (getjwt),
// webinars, contacts, recordings, the demo token, and the webhook signature check. API reference:
// https://portal.meethour.io/docs/api  ·  SDK catalogue: https://github.com/v-empower/MeetHour-Web-MobileSDKs
//
// Every call is a plain REST call with fetch (Node.js 22 has it built in). The browser side embeds the meeting with the
// Meet Hour External API script (public/js/kit.js, mounted by public/js/meeting.js).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from './kit.js';
import { http, setHttp } from './http.js';

const USER_AGENT = 'meethour-starter-kit-htmx/1.1';

class MeetHourError extends Error {
  /**
   * @param {string} message
   * @param {number} [status]
   * @param {number | string} [code]
   * @param {unknown} [body]
   */
  constructor(message, status = 502, code = undefined, body = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }

  /** Meet Hour's "your plan does not include this feature" (HTTP 403, code 1181). */
  get planMissing() {
    return this.status === 403 && String(this.code) === '1181';
  }
}

/** @type {{ key: string, value: string, expiresAt: number } | null} */
let token = null;

/** Tests replace the HTTP client (Meet Hour and Stripe calls). */
function setFetch(/** @type {typeof fetch} */ f) {
  setHttp(f);
  token = null;
}

/** POST JSON; a Meet Hour that cannot be reached is a MeetHourError too. */
async function send(/** @type {string} */ url, /** @type {unknown} */ body, /** @type {Record<string, string>} */ headers) {
  try {
    return await http()(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new MeetHourError('Meet Hour could not be reached. Check the internet connection and MEETHOUR_API_BASE.', 503, 'unreachable');
  }
}

/** POST to the Meet Hour API with the account's access token; Meet Hour's own errors become MeetHourError. */
async function post(/** @type {string} */ path, /** @type {unknown} */ body, auth = true) {
  /** @type {Record<string, string>} */
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': USER_AGENT };
  if (auth) headers.Authorization = `Bearer ${await accessToken()}`;
  const res = await send(`${env.apiBase}/${path.replace(/^\//, '')}`, body, headers);
  const json = await res.json().catch(() => null);
  if (!json || typeof json !== 'object') throw new MeetHourError(`Meet Hour answered HTTP ${res.status} without JSON`, 502);
  if (!res.ok || json.success === false) {
    throw new MeetHourError(json.message || `Meet Hour answered HTTP ${res.status}`, res.status >= 400 ? res.status : 502, json.code, json);
  }
  return json;
}

/** OAuth password grant with the account in .env; kept until a minute before it expires. */
async function accessToken() {
  const key = `${env.apiBase}|${env.clientId}|${env.username}`;
  if (token && token.key === key && token.expiresAt > Date.now() + 60_000) return token.value;
  const json = await post('oauth/token', {
    grant_type: 'password', client_id: env.clientId, client_secret: env.clientSecret, username: env.username, password: env.password, scope: '',
  }, false);
  if (!json.access_token) throw new MeetHourError('No access token in the Meet Hour answer', 502);
  token = { key, value: String(json.access_token), expiresAt: Date.now() + (Number(json.expires_in) || 3600) * 1000 };
  return token.value;
}

/** Date parts Meet Hour's schedule API takes, in the kit's time zone. */
function scheduleParts(/** @type {Date} */ startsAt, /** @type {string} */ timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true,
  }).formatToParts(startsAt).map((p) => [p.type, p.value]));
  const hour = parts.hour === '00' ? '12' : parts.hour;
  return { meeting_date: `${parts.day}-${parts.month}-${parts.year}`, meeting_time: `${hour}:${parts.minute}`, meeting_meridiem: String(parts.dayPeriod).toUpperCase() };
}

function localDateTime(/** @type {Date} */ d, /** @type {string} */ timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/**
 * Schedule Meeting with no attendees (people join as app users). ghostOwner (use cases with a silent observer) makes the
 * account owner a ghost: tokens for the owner's own e-mail then join unseen.
 * @param {{ title: string, startsAt: Date, durationMin: number, passcode: string, options?: string[], ghostOwner?: boolean }} o
 */
async function scheduleMeeting(o) {
  const json = await post('api/v1.2/meeting/schedulemeeting', {
    meeting_name: o.title, agenda: o.title, passcode: o.passcode, ...scheduleParts(o.startsAt, env.timezone), timezone: env.timezone,
    duration_hr: Math.floor(o.durationMin / 60), duration_min: o.durationMin % 60,
    options: o.options?.length ? o.options : ['ALLOW_GUEST'], is_show_portal: 0, send_calendar_invite: 0,
    ...(o.ghostOwner ? { ghost_owner: 1 } : {}),
  });
  return { meetingId: String(json.data?.meeting_id ?? ''), passcode: String(json.data?.passcode ?? o.passcode) };
}

/**
 * Generate JWT for an app user (no Meet Hour contact needed): the kit's own person id, name and e-mail, and the role the
 * kit server decides (moderator for the host, participant for everyone else). The token is requested with the meeting
 * owner's access token, which is what lets Meet Hour make an app user a moderator. Also sends the kit's Conference UI
 * Settings (ui_config) and, when the kit uses its own, Config Settings (config). The silent observer is a moderator too:
 * its e-mail is the account's own, which Meet Hour hides when the meeting was scheduled with ghost_owner.
 * @param {{ meetingId: string, userId: string, name: string, email?: string, host: boolean, ui?: Record<string, unknown>, config?: Record<string, unknown> }} o
 * @returns {Promise<string>}
 */
async function joinToken(o) {
  const json = await post('api/v1.2/getjwt', {
    meeting_id: o.meetingId, app_user_id: o.userId, app_user_name: o.name, app_user_email: o.email ?? '', is_host: o.host ? 1 : 0,
    role: o.host ? 'moderator' : 'participant',
    ...(o.ui ? { ui_config: o.ui } : {}), ...(o.config ? { config: o.config } : {}),
  });
  return String(json.jwt);
}

/** @param {{ title: string, startsAt: Date, durationMin: number }} o */
async function scheduleWebinar(o) {
  const end = new Date(o.startsAt.getTime() + o.durationMin * 60_000);
  const json = await post('api/v1.2/webinar/schedule', {
    title: o.title, topic: o.title, startAt: localDateTime(o.startsAt, env.timezone), endAt: localDateTime(end, env.timezone), timezone: env.timezone,
  });
  return { meetingId: String(json.room ?? json.meeting?.meeting_id ?? ''), passcode: '' };
}

/** @param {{ meetingId: string, name: string, email: string }} o */
async function addRegistrant(o) {
  const [first, ...rest] = o.name.split(' ');
  await post('api/v1.2/webinar/registrants/create', { meeting_id: o.meetingId, first_name: first, last_name: rest.join(' '), email: o.email });
}

/**
 * @param {{ meetingId: string, host: boolean, name: string, email?: string, userId: string }} o
 * @returns {Promise<string>}
 */
async function webinarToken(o) {
  const json = await post('api/v1.2/webinar/token', { room: o.meetingId, role: o.host ? 'moderator' : 'visitor', name: o.name, email: o.email, user_id: o.userId });
  return String(json.jwt);
}

/** @returns {Promise<{ id: string, name: string, email: string }[]>} */
async function contacts() {
  const json = await post('api/v1.2/customer/contacts', { limit: 50, page: 1 });
  return (Array.isArray(json.contacts) ? json.contacts : []).map((/** @type {any} */ c) => ({
    id: String(c.id), name: [c.first_name, c.last_name].filter(Boolean).join(' '), email: c.email,
  }));
}

/** @returns {Promise<{ name: string, date: string, duration: string, meetingId: string }[]>} */
async function recordings() {
  const json = await post('api/v1.2/customer/videorecordinglist', { limit: 20, page: 1 });
  const lists = Object.entries(json).filter(([k, v]) => k.endsWith('recordings') && Array.isArray(v)).flatMap(([, v]) => /** @type {any[]} */ (v));
  return lists.map((r) => ({ name: r.recording_name ?? r.name ?? 'Recording', date: r.recording_date ?? '', duration: r.duration ?? '', meetingId: r.meeting_id ?? '' }));
}

const DEMO_OPTIONS = ['ALLOW_GUEST', 'ENABLE_LOBBY', 'WHITE_BOARD', 'LIVEPAD', 'ENABLE_BREAKOUT_ROOMS', 'DISABLE_SCREEN_SHARING_FOR_GUEST', 'MUTE_PARTICIPANTS', 'ENABLE_EMBEED_MEETING'];

/** @typedef {{ meeting_id: string, passcode: string, jwt: string, domain: string, api_key: string | null, expires_at: string, starts_at: string }} DemoToken */

/**
 * Demo mode: a token for a short test meeting from the Meet Hour portal (no keys needed).
 * @param {{ role: 'host' | 'guest', name: string, meetingId?: string, lobby?: boolean, options?: string[], ui?: Record<string, unknown>, config?: Record<string, unknown> }} o
 * @returns {Promise<DemoToken>}
 */
async function demoToken(o) {
  const res = await send(env.demoUrl, {
    role: o.role, name: o.name, meeting_id: o.meetingId, lobby: o.lobby ?? false, ui_config: o.ui, config: o.config,
    options: (o.options ?? []).filter((x) => DEMO_OPTIONS.includes(x)),
  }, { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': USER_AGENT });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    const reason = json?.reason ?? (res.status === 404 && !json ? 'unavailable' : 'failed');
    // The portal's own reason text when it gives one (demo off, meeting ended); otherwise a plain sentence, not "Not Found.".
    const message = json?.reason && json?.message ? json.message : 'Demo meetings are not available right now.';
    throw new MeetHourError(message, res.status === 404 && reason === 'unknown_meeting' ? 404 : 503, reason, json);
  }
  return json;
}

/** Webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret. */
function sign(/** @type {string} */ rawBody, /** @type {string} */ secret) {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

/** Compared in constant time; no secret or no signature never matches. */
function verifySignature(/** @type {string} */ rawBody, /** @type {string | null | undefined} */ signature, /** @type {string} */ secret) {
  if (!signature || !signature.trim() || !secret) return false;
  const expected = Buffer.from(sign(rawBody, secret), 'utf8');
  const given = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export {
  MeetHourError, setFetch, accessToken, scheduleParts, scheduleMeeting, joinToken, scheduleWebinar, addRegistrant, webinarToken,
  contacts, recordings, demoToken, sign, verifySignature,
};
