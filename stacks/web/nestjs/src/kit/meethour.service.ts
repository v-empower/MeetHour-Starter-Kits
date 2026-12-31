// Meet Hour API v1.2 client for the kit backend: access token (kept until it expires), schedule meeting (ghost_owner for
// the silent observer), Generate JWT for app users (never contacts), webinars, contacts, recordings, the demo token, and
// the webhook signature (X-Signature). API reference: https://portal.meethour.io/docs/api
// SDK catalogue: https://github.com/v-empower/MeetHour-Web-MobileSDKs
import { Inject, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { FETCH, type Fetch, USER_AGENT } from './http';
import { KitConfigService } from './kit-config.service';

export class MeetHourError extends Error {
  constructor(message: string, public readonly status = 502, public readonly code?: number | string, public readonly body?: unknown) {
    super(message);
  }

  /** Meet Hour's "your plan does not include this feature" (HTTP 403, code 1181). */
  get planMissing(): boolean {
    return this.status === 403 && String(this.code) === '1181';
  }
}

type Look = { ui?: Record<string, unknown>; config?: Record<string, unknown> };

/** What the demo token service answers. */
export interface DemoToken { meeting_id: string; passcode: string; jwt: string; domain: string; api_key: string | null; expires_at: string; starts_at?: string }

/** The meeting options the demo token service takes. */
const DEMO_OPTIONS = ['ALLOW_GUEST', 'ENABLE_LOBBY', 'WHITE_BOARD', 'LIVEPAD', 'ENABLE_BREAKOUT_ROOMS', 'DISABLE_SCREEN_SHARING_FOR_GUEST', 'MUTE_PARTICIPANTS', 'ENABLE_EMBEED_MEETING'];

@Injectable()
export class MeetHourService {
  private token: { value: string; expiresAt: number; account: string } | null = null;

  constructor(@Inject(FETCH) private readonly fetch: Fetch, private readonly kit: KitConfigService) {}

  private async post(path: string, body: unknown, auth = true): Promise<any> {
    const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': USER_AGENT };
    if (auth) headers.Authorization = `Bearer ${await this.accessToken()}`;
    const res = await this.fetch(`${this.kit.env.apiBase}/${path.replace(/^\//, '')}`, { method: 'POST', headers, body: JSON.stringify(body) });
    const json: any = await res.json().catch(() => null);
    if (!json) throw new MeetHourError(`Meet Hour answered HTTP ${res.status} without JSON`, 502);
    if (!res.ok || json.success === false) {
      throw new MeetHourError(json.message || `Meet Hour answered HTTP ${res.status}`, res.status >= 400 ? res.status : 502, json.code, json);
    }
    return json;
  }

  /** OAuth password grant with the account in .env; kept until a minute before it expires. */
  async accessToken(): Promise<string> {
    const e = this.kit.env;
    const account = `${e.clientId}:${e.username}`;
    if (this.token && this.token.account === account && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const json = await this.post('oauth/token', {
      grant_type: 'password', client_id: e.clientId, client_secret: e.clientSecret, username: e.username, password: e.password, scope: '',
    }, false);
    if (!json.access_token) throw new MeetHourError('No access token in the Meet Hour answer', 502);
    this.token = { value: String(json.access_token), expiresAt: Date.now() + Number(json.expires_in || 3600) * 1000, account };
    return this.token.value;
  }

  /** Schedule a meeting with no attendees (people join as app users). ghostOwner: the silent observer use case. */
  async scheduleMeeting(o: { title: string; startsAt: Date; durationMin: number; passcode: string; options?: string[]; ghostOwner?: boolean }) {
    const tz = this.kit.env.timezone;
    const json = await this.post('api/v1.2/meeting/schedulemeeting', {
      meeting_name: o.title, agenda: o.title, passcode: o.passcode, ...scheduleParts(o.startsAt, tz), timezone: tz,
      duration_hr: Math.floor(o.durationMin / 60), duration_min: o.durationMin % 60,
      options: o.options?.length ? o.options : ['ALLOW_GUEST'], is_show_portal: 0, send_calendar_invite: 0,
      ...(o.ghostOwner ? { ghost_owner: 1 } : {}),
    });
    return { meetingId: String(json.data?.meeting_id ?? ''), passcode: String(json.data?.passcode ?? o.passcode) };
  }

  /**
   * Generate JWT for an app user (no Meet Hour contact): the kit's own id, name and e-mail for the person, and the role
   * the kit server decides (moderator for the host, participant for everyone else). Requested with the meeting owner's
   * access token, which is what lets Meet Hour make an app user a moderator. Carries the kit's Conference UI Settings
   * (ui_config) and, when the kit uses its own, Config Settings (config).
   */
  async joinToken(o: { meetingId: string; userId: string; name: string; email?: string; host: boolean } & Look): Promise<string> {
    const json = await this.post('api/v1.2/getjwt', {
      meeting_id: o.meetingId, app_user_id: o.userId, app_user_name: o.name, app_user_email: o.email ?? '', is_host: o.host ? 1 : 0,
      role: o.host ? 'moderator' : 'participant',
      ...(o.ui ? { ui_config: o.ui } : {}), ...(o.config ? { config: o.config } : {}),
    });
    return String(json.jwt ?? '');
  }

  /**
   * The silent observer's token: app user "observer" with the meeting owner's own e-mail (MEETHOUR_USERNAME) as
   * moderator. On a meeting scheduled with ghost_owner, Meet Hour marks this token GHOST_MODE (the observer is not
   * shown); ui_config carries the read-only ghost toolbar.
   */
  observerToken(o: { meetingId: string; name: string } & Look): Promise<string> {
    return this.joinToken({ meetingId: o.meetingId, userId: 'observer', name: o.name, email: this.kit.env.username, host: true, ui: o.ui ?? {}, config: o.config });
  }

  async scheduleWebinar(o: { title: string; startsAt: Date; durationMin: number }) {
    const tz = this.kit.env.timezone;
    const end = new Date(o.startsAt.getTime() + o.durationMin * 60_000);
    const json = await this.post('api/v1.2/webinar/schedule', { title: o.title, topic: o.title, startAt: localDateTime(o.startsAt, tz), endAt: localDateTime(end, tz), timezone: tz });
    return { meetingId: String(json.room ?? json.data?.room ?? json.meeting?.meeting_id ?? ''), passcode: '' };
  }

  async addRegistrant(o: { meetingId: string; name: string; email: string }): Promise<void> {
    const [first, ...rest] = o.name.split(' ');
    await this.post('api/v1.2/webinar/registrants/create', { meeting_id: o.meetingId, first_name: first, last_name: rest.join(' '), email: o.email });
  }

  async webinarToken(o: { meetingId: string; host: boolean; name: string; email?: string; userId: string }): Promise<string> {
    const json = await this.post('api/v1.2/webinar/token', { room: o.meetingId, role: o.host ? 'moderator' : 'visitor', name: o.name, email: o.email ?? '', user_id: o.userId });
    return String(json.jwt ?? '');
  }

  async contacts(): Promise<{ id: string; name: string; email: string }[]> {
    const json = await this.post('api/v1.2/customer/contacts', { limit: 50, page: 1 });
    const list: any[] = Array.isArray(json.contacts) ? json.contacts : Array.isArray(json.data) ? json.data : [];
    return list.map((c) => ({ id: String(c.id), name: [c.first_name, c.last_name].filter(Boolean).join(' ') || String(c.name ?? ''), email: String(c.email ?? '') }));
  }

  async recordings(): Promise<{ name: string; date: string; duration: string; meetingId: string }[]> {
    const json = await this.post('api/v1.2/customer/videorecordinglist', { limit: 20, page: 1 });
    const lists = Object.entries(json).filter(([k, v]) => k.endsWith('recordings') && Array.isArray(v)).flatMap(([, v]) => v as any[]);
    return lists.map((r) => ({ name: String(r.recording_name ?? r.name ?? 'Recording'), date: String(r.recording_date ?? ''), duration: String(r.duration ?? ''), meetingId: String(r.meeting_id ?? '') }));
  }

  /** Demo mode: a token for a 10-minute test meeting from the live demo service (no keys needed). */
  async demoToken(o: { role: 'host' | 'guest'; name: string; meetingId?: string; lobby?: boolean; options?: string[] } & Look): Promise<DemoToken> {
    let res: Response;
    try {
      res = await this.fetch(this.kit.env.demoUrl, {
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
      const message = json?.reason && json?.message ? String(json.message) : 'Demo meetings are not available right now.';
      throw new MeetHourError(message, res.status === 404 && reason === 'unknown_meeting' ? 404 : 503, reason, json);
    }
    return json as DemoToken;
  }
}

/** Date parts Meet Hour's schedule API takes, in the kit's time zone: dd-mm-yyyy, hh:mm, AM|PM. */
export function scheduleParts(startsAt: Date, timeZone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true,
  }).formatToParts(startsAt).map((x) => [x.type, x.value]));
  const hour = p.hour === '00' ? '12' : p.hour;
  return { meeting_date: `${p.day}-${p.month}-${p.year}`, meeting_time: `${hour}:${p.minute}`, meeting_meridiem: String(p.dayPeriod).toUpperCase() };
}

/** "YYYY-MM-DD HH:mm" in a time zone (webinar schedule). */
export function localDateTime(d: Date, timeZone: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** Webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret. */
export function sign(rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

/** X-Signature check, in constant time. */
export function verifySignature(rawBody: string, signature: string | null | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = Buffer.from(sign(rawBody, secret), 'utf8');
  const given = Buffer.from(signature.trim().toLowerCase(), 'utf8');
  return expected.length === given.length && timingSafeEqual(expected, given);
}
