// Meet Hour API v1.2 client for the kit backend (server only): access token, schedule meeting, join token (getjwt),
// webinars, contacts, recordings, the demo token, and the webhook signature check. API reference:
// https://portal.meethour.io/docs/api  ·  SDK catalogue: https://github.com/v-empower/MeetHour-Web-MobileSDKs
// REST, not an SDK: meet-hour-react-web-sdk is browser-only (it does not load in Node) and has no app-user getjwt fields.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from './kit';

export class MeetHourError extends Error {
  constructor(message: string, public status = 502, public code?: number | string, public body?: unknown) {
    super(message);
  }

  /** Meet Hour's "your plan does not include this feature" (HTTP 403, code 1181). */
  get planMissing(): boolean {
    return this.status === 403 && String(this.code) === '1181';
  }
}

let token: { value: string; expiresAt: number } | null = null;

type Fetch = typeof fetch;
let fetcher: Fetch = (...args) => fetch(...args);
/** Tests replace the HTTP client. */
export function setFetch(f: Fetch) {
  fetcher = f;
  token = null;
}

async function post(path: string, body: unknown, auth = true): Promise<any> {
  const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'meethour-starter-kit-react-node/1.1' };
  if (auth) headers.Authorization = `Bearer ${await accessToken()}`;
  const res = await fetcher(`${env.apiBase}/${path.replace(/^\//, '')}`, { method: 'POST', headers, body: JSON.stringify(body) });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    throw new MeetHourError(`Meet Hour answered HTTP ${res.status} without JSON`, 502);
  }
  if (!res.ok || json?.success === false) {
    throw new MeetHourError(json?.message || `Meet Hour answered HTTP ${res.status}`, res.status >= 400 ? res.status : 502, json?.code, json);
  }
  return json;
}

/** OAuth password grant with the account in .env; kept until a minute before it expires. */
export async function accessToken(): Promise<string> {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const json = await post('oauth/token', {
    grant_type: 'password', client_id: env.clientId, client_secret: env.clientSecret, username: env.username, password: env.password, scope: '',
  }, false);
  if (!json.access_token) throw new MeetHourError('No access token in the Meet Hour answer', 502);
  token = { value: json.access_token, expiresAt: Date.now() + Number(json.expires_in || 3600) * 1000 };
  return token.value;
}

/** Date parts Meet Hour's schedule API takes, in the kit's time zone. */
export function scheduleParts(startsAt: Date, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true,
  }).formatToParts(startsAt).map((p) => [p.type, p.value]));
  const hour = parts.hour === '00' ? '12' : parts.hour;
  return { meeting_date: `${parts.day}-${parts.month}-${parts.year}`, meeting_time: `${hour}:${parts.minute}`, meeting_meridiem: String(parts.dayPeriod).toUpperCase() };
}

function localDateTime(d: Date, timeZone: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** Schedule a meeting with no attendees (people join as app users). ghostOwner: the silent observer use case. */
export async function scheduleMeeting(o: { title: string; startsAt: Date; durationMin: number; passcode: string; options?: string[]; ghostOwner?: boolean }) {
  const json = await post('api/v1.2/meeting/schedulemeeting', {
    meeting_name: o.title, agenda: o.title, passcode: o.passcode, ...scheduleParts(o.startsAt, env.timezone), timezone: env.timezone,
    duration_hr: Math.floor(o.durationMin / 60), duration_min: o.durationMin % 60,
    options: o.options?.length ? o.options : ['ALLOW_GUEST'], is_show_portal: 0, send_calendar_invite: 0,
    ...(o.ghostOwner ? { ghost_owner: 1 } : {}),
  });
  return { meetingId: String(json.data?.meeting_id ?? ''), passcode: String(json.data?.passcode ?? o.passcode) };
}

type Look = { ui?: Record<string, unknown>; config?: Record<string, unknown> };

/**
 * Generate JWT for an app user (no Meet Hour contact needed): the kit's own person id, name and e-mail, and the role the
 * kit server decides (moderator for the host, participant for everyone else). The token is requested with the meeting
 * owner's access token, which is what lets Meet Hour make an app user a moderator. Also sends the kit's Conference UI
 * Settings (ui_config) and, when the kit uses its own, Config Settings (config).
 */
export async function joinToken(o: { meetingId: string; userId: string; name: string; email?: string; host: boolean } & Look): Promise<string> {
  // The silent observer is a moderator too: its e-mail is the account's own, which Meet Hour hides when the meeting has
  // ghost_owner (see service.observe).
  const json = await post('api/v1.2/getjwt', {
    meeting_id: o.meetingId, app_user_id: o.userId, app_user_name: o.name, app_user_email: o.email ?? '', is_host: o.host ? 1 : 0,
    role: o.host ? 'moderator' : 'participant',
    ...(o.ui ? { ui_config: o.ui } : {}), ...(o.config ? { config: o.config } : {}),
  });
  return String(json.jwt);
}

export async function scheduleWebinar(o: { title: string; startsAt: Date; durationMin: number }) {
  const end = new Date(o.startsAt.getTime() + o.durationMin * 60_000);
  const json = await post('api/v1.2/webinar/schedule', {
    title: o.title, topic: o.title, startAt: localDateTime(o.startsAt, env.timezone), endAt: localDateTime(end, env.timezone), timezone: env.timezone,
  });
  return { meetingId: String(json.room ?? json.meeting?.meeting_id ?? ''), passcode: '' };
}

export async function addRegistrant(o: { meetingId: string; name: string; email: string }) {
  const [first, ...rest] = o.name.split(' ');
  await post('api/v1.2/webinar/registrants/create', { meeting_id: o.meetingId, first_name: first, last_name: rest.join(' '), email: o.email });
}

export async function webinarToken(o: { meetingId: string; host: boolean; name: string; email?: string; userId: string }): Promise<string> {
  const json = await post('api/v1.2/webinar/token', { room: o.meetingId, role: o.host ? 'moderator' : 'visitor', name: o.name, email: o.email, user_id: o.userId });
  return String(json.jwt);
}

export async function contacts(): Promise<{ id: string; name: string; email: string }[]> {
  const json = await post('api/v1.2/customer/contacts', { limit: 50, page: 1 });
  return (json.contacts ?? []).map((c: any) => ({ id: String(c.id), name: [c.first_name, c.last_name].filter(Boolean).join(' '), email: c.email }));
}

export async function recordings(): Promise<{ name: string; date: string; duration: string; meetingId: string }[]> {
  const json = await post('api/v1.2/customer/videorecordinglist', { limit: 20, page: 1 });
  const lists = Object.entries(json).filter(([k, v]) => k.endsWith('recordings') && Array.isArray(v)).flatMap(([, v]) => v as any[]);
  return lists.map((r) => ({ name: r.recording_name ?? r.name ?? 'Recording', date: r.recording_date ?? '', duration: r.duration ?? '', meetingId: r.meeting_id ?? '' }));
}

const DEMO_OPTIONS = ['ALLOW_GUEST', 'ENABLE_LOBBY', 'WHITE_BOARD', 'LIVEPAD', 'ENABLE_BREAKOUT_ROOMS', 'DISABLE_SCREEN_SHARING_FOR_GUEST', 'MUTE_PARTICIPANTS', 'ENABLE_EMBEED_MEETING'];

export interface DemoToken { meeting_id: string; passcode: string; jwt: string; domain: string; api_key: string | null; expires_at: string; starts_at: string }

/** Demo mode: a token for a short test meeting from the Meet Hour portal (no keys needed). */
export async function demoToken(o: { role: 'host' | 'guest'; name: string; meetingId?: string; lobby?: boolean; options?: string[] } & Look): Promise<DemoToken> {
  const res = await fetcher(env.demoUrl, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'meethour-starter-kit-react-node/1.1' },
    body: JSON.stringify({ role: o.role, name: o.name, meeting_id: o.meetingId, lobby: o.lobby ?? false, ui_config: o.ui, config: o.config,
      options: (o.options ?? []).filter((x) => DEMO_OPTIONS.includes(x)) }),
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    const reason = json?.reason ?? (res.status === 404 && !json ? 'unavailable' : 'failed');
    // The portal's own reason text when it gives one (demo off, meeting ended); otherwise a plain sentence, not "Not Found.".
    const message = json?.reason && json?.message ? json.message : 'Demo meetings are not available right now.';
    throw new MeetHourError(message, res.status === 404 && reason === 'unknown_meeting' ? 404 : 503, reason, json);
  }
  return json as DemoToken;
}

/** Webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret, compared in constant time. */
export function sign(rawBody: string | Buffer, secret: string): string {
  return createHmac('sha256', secret).update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody).digest('hex');
}

export function verifySignature(rawBody: string | Buffer, signature: string | null | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = Buffer.from(sign(rawBody, secret), 'utf8');
  const given = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  return expected.length === given.length && timingSafeEqual(expected, given);
}
