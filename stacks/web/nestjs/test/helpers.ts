// Test helpers: the whole Nest app (AppModule, the same setup as main.ts) on a free port, a fresh JSON store per test,
// the kit's settings per test, and a fake HTTP client standing in for Meet Hour, the demo token service and Stripe.
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { FETCH } from '../src/kit/http';
import { configureApp } from '../src/setup';

export interface Call { url: string; method: string; body: any; headers: Record<string, string> }
type Answer = { status?: number; json: unknown } | ((call: Call) => { status?: number; json: unknown });

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** A JWT shaped like Meet Hour's (context.user.moderator), signed with a test key. */
export function fakeJwt(moderator: boolean, extra: Record<string, unknown> = {}): string {
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ context: { user: { id: randomBytes(3).toString('hex'), moderator } }, moderator, ...extra });
  return `${head}.${body}.${createHmac('sha256', 'test').update(`${head}.${body}`).digest('base64url')}`;
}
export const claims = (jwt: string) => JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8'));

/** The fake HTTP client: records every call and answers like Meet Hour, the demo token service and Stripe. */
export class FakeHttp {
  calls: Call[] = [];
  private overrides: [RegExp, Answer][] = [];
  private meetings = new Map<string, number>();

  /** Answer calls whose URL matches with this instead (latest first). */
  on(pattern: RegExp, answer: Answer): this {
    this.overrides.unshift([pattern, answer]);
    return this;
  }

  reset(): void {
    this.calls = [];
    this.overrides = [];
    this.meetings.clear();
  }

  /** Calls whose URL contains the text. */
  to(part: string): Call[] {
    return this.calls.filter((c) => c.url.includes(part));
  }

  fetch = async (input: any, init: any = {}): Promise<Response> => {
    const url = String(input);
    const raw = typeof init.body === 'string' ? init.body : '';
    let body: any = raw;
    try { body = JSON.parse(raw); } catch { body = Object.fromEntries(new URLSearchParams(raw)); }
    const call: Call = { url, method: init.method ?? 'GET', body, headers: init.headers ?? {} };
    this.calls.push(call);
    const own = this.overrides.find(([re]) => re.test(url));
    const a = own ? (typeof own[1] === 'function' ? own[1](call) : own[1]) : this.answer(call);
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  };

  private answer(c: Call): { status?: number; json: unknown } {
    const u = c.url;
    if (u.includes('/starter-kits/demo/token')) {
      if (c.body.meeting_id && !(this.meetings.get(c.body.meeting_id)! > Date.now())) return { status: 404, json: { success: false, reason: 'unknown_meeting', message: 'This demo meeting has ended.' } };
      const room = c.body.meeting_id || `Demo${randomBytes(3).toString('hex')}`;
      const expires = this.meetings.get(room) ?? Date.now() + 10 * 60_000;
      this.meetings.set(room, expires);
      return { json: { success: true, meeting_id: room, passcode: '', jwt: fakeJwt(c.body.role === 'host', { room }), domain: 'meethour.io', api_key: null, expires_at: new Date(expires).toISOString() } };
    }
    if (u.endsWith('/oauth/token')) return { json: { access_token: 'access-1', expires_in: 3600 } };
    if (u.endsWith('/meeting/schedulemeeting')) return { json: { success: true, data: { meeting_id: `MHR${randomBytes(3).toString('hex')}`, passcode: c.body.passcode } } };
    if (u.endsWith('/getjwt')) return { json: { success: true, jwt: fakeJwt(c.body.is_host === 1) } };
    if (u.endsWith('/webinar/schedule')) return { json: { success: true, room: `WEB${randomBytes(3).toString('hex')}` } };
    if (u.endsWith('/webinar/registrants/create')) return { json: { success: true } };
    if (u.endsWith('/webinar/token')) return { json: { success: true, jwt: fakeJwt(c.body.role === 'moderator') } };
    if (u.endsWith('/customer/contacts')) return { json: { success: true, contacts: [{ id: 7, first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.com' }] } };
    if (u.endsWith('/customer/videorecordinglist')) return { json: { success: true, meeting_recordings: [{ recording_name: 'Visit', recording_date: '2026-12-30', duration: '00:20:00', meeting_id: 'MHR1' }] } };
    if (u.includes('api.stripe.com/v1/checkout/sessions') && c.method === 'POST') {
      const id = `cs_test_${randomBytes(4).toString('hex')}`;
      return { json: { id, url: `https://checkout.stripe.com/c/pay/${id}` } };
    }
    if (u.includes('api.stripe.com/v1/checkout/sessions/')) return { json: { id: u.split('/').pop(), payment_status: 'unpaid' } };
    return { status: 404, json: { success: false, message: `No fake answer for ${u}` } };
  }
}

/** The settings each test starts from: demo mode, the clinic theme with the telehealth use case. */
const KEYS = /^(MEETHOUR_|KIT_|STRIPE_|HOST_ACCESS_CODE$)/;
export function resetEnv(store: string, extra: Record<string, string> = {}): void {
  for (const k of Object.keys(process.env)) if (KEYS.test(k)) delete process.env[k];
  Object.assign(process.env, { KIT_STORE_PATH: store, KIT_THEME: 'clinic', KIT_USE_CASE: 'telehealth', ...extra });
}

export function setEnv(vars: Record<string, string | undefined>): void {
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

/** Live mode: a Meet Hour account in .env. */
export const LIVE = { MEETHOUR_CLIENT_ID: 'client', MEETHOUR_CLIENT_SECRET: 'secret', MEETHOUR_USERNAME: 'owner@example.com', MEETHOUR_PASSWORD: 'pw', MEETHOUR_API_KEY: 'key-1', HOST_ACCESS_CODE: 'host-code' };

export interface Kit {
  app: INestApplication;
  http: FakeHttp;
  dir: string;
  store: string;
  api: () => ReturnType<typeof request>;
  /** A request agent signed in as host (cookie). */
  host: (code?: string) => Promise<ReturnType<typeof request.agent>>;
  /** Fresh store and settings (call in beforeEach). */
  reset: (extra?: Record<string, string>) => void;
  /** Write a kit.config.json for this test and use it. */
  kitConfig: (config: unknown) => void;
  close: () => Promise<void>;
}

export async function createKit(): Promise<Kit> {
  const dir = mkdtempSync(join(tmpdir(), 'nest-kit-'));
  const store = join(dir, 'kit-store.json');
  resetEnv(store);
  const http = new FakeHttp();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(FETCH).useValue(http.fetch).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: false });
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  const server = app.getHttpServer();
  const kit: Kit = {
    app, http, dir, store,
    api: () => request(server),
    host: async (code = 'demo') => {
      const agent = request.agent(server);
      await agent.post('/api/kit/host/login').send({ code }).expect(200);
      return agent;
    },
    reset: (extra = {}) => {
      rmSync(store, { force: true });
      resetEnv(store, extra);
      http.reset();
    },
    kitConfig: (config) => {
      const path = join(dir, `kit.config.${randomBytes(3).toString('hex')}.json`);
      writeFileSync(path, JSON.stringify(config));
      process.env.KIT_CONFIG_PATH = path;
    },
    close: async () => {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
  return kit;
}

/** A weekday date (YYYY-MM-DD, UTC) from tomorrow on that has free slots. */
export function nextWeekday(from = Date.now()): string {
  for (let d = 1; d <= 7; d++) {
    const day = new Date(from + d * 86_400_000);
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) return day.toISOString().slice(0, 10);
  }
  throw new Error('no weekday');
}

/** Book the use case's way: a free slot, the first session with seats, or the queue. */
export async function book(kit: Kit, who: Record<string, string> = {}) {
  const config = (await kit.api().get('/api/kit/config').expect(200)).body;
  const u = config.useCase;
  const person = { name: 'Jordan Reyes', email: 'jordan@example.com', ...who };
  let payload: Record<string, unknown> = person;
  if (u.flow === 'one_to_one') {
    const slots = (await kit.api().get(`/api/kit/slots?date=${nextWeekday()}`).expect(200)).body.slots;
    payload = { ...person, startsAt: slots.find((s: any) => s.available).startsAt };
  } else if (u.flow === 'group' || u.flow === 'webinar') {
    const sessions = (await kit.api().get('/api/kit/sessions').expect(200)).body.sessions;
    payload = { ...person, sessionId: sessions.find((s: any) => s.seatsLeft > 0).id };
  }
  const res = await kit.api().post('/api/kit/bookings').send(payload);
  if (res.status !== 201) throw new Error(`booking failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { booking: any; session: any; guestToken: string };
}
