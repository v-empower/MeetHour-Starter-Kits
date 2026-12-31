// The Meet Hour client (API v1.2, server only): access token (kept until it expires), schedule meeting (ghost_owner for
// the silent observer), Generate JWT for app users (never contacts) with the kit's Conference UI / Config Settings,
// webinars, contacts, recordings, the demo token, and the webhook signature (X-Signature). Plain HTTPS with fetch.
// API reference: https://portal.meethour.io/docs/api  ·  SDKs: https://github.com/v-empower/MeetHour-Web-MobileSDKs
import { createHmac, timingSafeEqual } from 'node:crypto';
import { http } from './http';
import { env } from './kit';

const USER_AGENT = 'meethour-starter-kit-astro/1.1';

export class MeetHourError extends Error {
  constructor(message: string, public status = 502, public code?: number | string, public body?: unknown) {
    super(message);
  }

  /** Meet Hour's "your plan does not include this feature" (HTTP 403, code 1181). */
  get planMissing(): boolean {
    return this.status === 403 && String(this.code) === '1181';
  }
}

let token: { key: string; value: string; expiresAt: number } | null = null;

/** Forget the access token (tests, or after the account in .env changed). */
export function forgetToken(): void {
  token = null;
}

async function post(path: string, body: unknown, auth = true): Promise<any> {
  const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': USER_AGENT };
  if (auth) headers.Authorization = `Bearer ${await accessToken()}`;
  const res = await http(`${env.apiBase}/${path.replace(/^\//, '')}`, { method: 'POST', headers, body: JSON.stringify(body) });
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
  const key = `${env.clientId}:${env.username}`;
  if (token && token.key === key && token.expiresAt > Date.now() + 60_000) return token.value;
  const json = await post('oauth/token', {
    grant_type: 'password', client_id: env.clientId, client_secret: env.clientSecret, username: env.username, password: env.password, scope: '',
  }, false);
  if (!json.access_token) throw new MeetHourError('No access token in the Meet Hour answer', 502);
  token = { key, value: String(json.access_token), expiresAt: Date.now() + Number(json.expires_in || 3600) * 1000 };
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
 * Settings (ui_config, with applyMeetingSettings "true") and, when the kit uses its own, Config Settings (config).
 */
export async function joinToken(o: { meetingId: string; userId: string; name: string; email?: string; host: boolean } & Look): Promise<string> {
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
  const json = await post('api/v1.2/webinar/token', { room: o.meetingId, role: o.host ? 'moderator' : 'visitor', name: o.name, email: o.email ?? '', user_id: o.userId });
  return String(json.jwt);
}

export async function contacts(): Promise<{ id: string; name: string; email: string }[]> {
  const json = await post('api/v1.2/customer/contacts', { limit: 50, page: 1 });
  return (json.contacts ?? []).map((c: any) => ({ id: String(c.id), name: [c.first_name, c.last_name].filter(Boolean).join(' '), email: String(c.email ?? '') }));
}

export async function recordings(): Promise<{ name: string; date: string; duration: string; meetingId: string }[]> {
  const json = await post('api/v1.2/customer/videorecordinglist', { limit: 20, page: 1 });
  const lists = Object.entries(json).filter(([k, v]) => k.endsWith('recordings') && Array.isArray(v)).flatMap(([, v]) => v as any[]);
  return lists.map((r) => ({ name: r.recording_name ?? r.name ?? 'Recording', date: r.recording_date ?? '', duration: r.duration ?? '', meetingId: r.meeting_id ?? '' }));
}

/** Schedule options the demo service accepts. */
const DEMO_OPTIONS = ['ALLOW_GUEST', 'ENABLE_LOBBY', 'WHITE_BOARD', 'LIVEPAD', 'ENABLE_BREAKOUT_ROOMS', 'DISABLE_SCREEN_SHARING_FOR_GUEST', 'MUTE_PARTICIPANTS', 'ENABLE_EMBEED_MEETING'];

export interface DemoToken { meeting_id: string; passcode: string; jwt: string; domain: string; api_key: string | null; expires_at: string; starts_at?: string }

/** Demo mode: a token for a short test meeting from the live demo service (MEETHOUR_DEMO_TOKEN_URL, no keys needed). */
export async function demoToken(o: { role: 'host' | 'guest'; name: string; meetingId?: string; lobby?: boolean; options?: string[] } & Look): Promise<DemoToken> {
  let res: Response;
  try {
    res = await http(env.demoUrl, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
      body: JSON.stringify({ role: o.role, name: o.name, meeting_id: o.meetingId, lobby: o.lobby ?? false, ui_config: o.ui, config: o.config,
        options: (o.options ?? []).filter((x) => DEMO_OPTIONS.includes(x)) }),
    });
  } catch {
    throw new MeetHourError('Demo meetings are not available right now.', 503, 'unavailable');
  }
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    const reason = json?.reason ?? (res.status === 404 && !json ? 'unavailable' : 'failed');
    // The service's own reason text when it gives one (demo off, meeting ended); otherwise a plain sentence.
    const message = json?.reason && json?.message ? json.message : 'Demo meetings are not available right now.';
    throw new MeetHourError(message, res.status === 404 && reason === 'unknown_meeting' ? 404 : 503, reason, json);
  }
  return json as DemoToken;
}

/** Webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret. */
export function sign(rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

/** X-Signature check, in constant time. */
export function verifySignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = Buffer.from(sign(rawBody, secret), 'utf8');
  const given = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  return expected.length === given.length && timingSafeEqual(expected, given);
}
