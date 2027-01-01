// Test helpers: every test starts in demo mode with the clinic theme and the telehealth use case, an empty store of its
// own and no real HTTP (Meet Hour and Stripe answers are faked per test).
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useKitFiles } from '../src/kit.js';
import * as mh from '../src/meethour.js';

export const API = 'https://api.meethour.test';
export const DEMO_URL = `${API}/api/v1.2/starter-kits/demo/token`;

const KEYS = ['MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD', 'MEETHOUR_API_KEY', 'MEETHOUR_WEBHOOK_SECRET',
  'MEETHOUR_API_BASE', 'MEETHOUR_CONFERENCE_DOMAIN', 'MEETHOUR_SDK_RELEASE', 'MEETHOUR_DEMO_TOKEN_URL', 'HOST_ACCESS_CODE', 'KIT_THEME', 'KIT_USE_CASE',
  'KIT_APP_NAME', 'KIT_BRAND_NAME', 'KIT_BRAND_PRIMARY', 'KIT_BRAND_ACCENT', 'KIT_BRAND_LOGO_URL', 'KIT_TIMEZONE', 'KIT_JOIN_EARLY_MINUTES',
  'KIT_PUBLIC_URL', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'KIT_PRICE', 'KIT_CURRENCY', 'KIT_STORE_PATH'];

/** @type {{ url: string, method: string, headers: Record<string, string>, body: any }[]} */
export const calls = [];
let dir = '';

/** A fresh kit for one test. */
export function setup() {
  dir = mkdtempSync(join(tmpdir(), 'kit-test-'));
  for (const k of KEYS) delete process.env[k];
  process.env.KIT_STORE_PATH = join(dir, 'kit-store.json');
  process.env.MEETHOUR_API_BASE = API;
  process.env.MEETHOUR_DEMO_TOKEN_URL = DEMO_URL;
  writeKitConfig({ theme: 'clinic', useCase: 'telehealth' });
  calls.length = 0;
  fakeFetch({});
}

export function cleanup() {
  rmSync(dir, { recursive: true, force: true });
}

/** Write this test's kit.config.json. */
export function writeKitConfig(/** @type {object} */ config) {
  const path = join(dir, 'kit.config.json');
  writeFileSync(path, JSON.stringify(config));
  useKitFiles({ config: path });
}

export function liveMode() {
  Object.assign(process.env, { MEETHOUR_CLIENT_ID: 'id', MEETHOUR_CLIENT_SECRET: 's', MEETHOUR_USERNAME: 'u', MEETHOUR_PASSWORD: 'p', MEETHOUR_API_KEY: 'live-api-key', HOST_ACCESS_CODE: 'live-code' });
}

/** A JSON (or text) answer with a status. */
export function respond(/** @type {unknown} */ body, status = 200) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': typeof body === 'string' ? 'text/html' : 'application/json' } });
}

/**
 * Fake Meet Hour / Stripe: answers by URL part (an object, a Response, or a function of the request body); every call
 * is recorded in calls. Anything not faked answers HTTP 500.
 * @param {Record<string, any>} answers
 */
export function fakeFetch(answers) {
  mh.setFetch(/** @type {typeof fetch} */ (async (url, init = {}) => {
    const text = init.body == null ? '' : String(init.body);
    let body = text;
    try { body = text ? JSON.parse(text) : null; } catch { /* a form body stays text */ }
    const method = init.method ?? 'GET';
    calls.push({ url: String(url), method, headers: /** @type {Record<string, string>} */ (init.headers ?? {}), body });
    const key = Object.keys(answers).find((k) => String(url).includes(k));
    let answer = key ? answers[key] : respond({ success: false, message: 'no fake' }, 500);
    if (typeof answer === 'function') answer = await answer(body, String(url), method);
    return answer instanceof Response ? answer : respond(answer);
  }));
}

/** The portal's demo token answer: the meeting asked for (or a new one), a 10-minute expiry. */
export const demoAnswer = (/** @type {any} */ body) => ({
  success: true, meeting_id: body.meeting_id ?? 'MH26123099', passcode: 'pass1234', jwt: `jwt-${body.role}`, domain: 'meethour.io', api_key: 'key',
  starts_at: new Date().toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
});

export function fakeDemo(/** @type {Record<string, any>} */ extra = {}) {
  fakeFetch({ 'starter-kits/demo/token': demoAnswer, ...extra });
}

const b64 = (/** @type {unknown} */ o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** A JWT shaped like Meet Hour's (context.user.moderator), as the demo token stand-in issues it. */
export function fakeJwt(/** @type {boolean} */ moderator, /** @type {string} */ room) {
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ context: { user: { name: 'x', moderator } }, room, moderator })}.sig`;
}

/** The moderator claim of a JWT (what scripts/smoke.mjs checks). */
export function isModerator(/** @type {string} */ jwt) {
  try { return JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8'))?.context?.user?.moderator; } catch { return undefined; }
}

/** Demo tokens by role, like the portal: host → moderator, everyone else → participant. */
export function fakeDemoRoles() {
  fakeFetch({ 'starter-kits/demo/token': (/** @type {any} */ body) => ({ ...demoAnswer(body), jwt: fakeJwt(body.role === 'host', body.meeting_id ?? 'MH26123099') }) });
}

export function fakeLive(/** @type {Record<string, any>} */ extra = {}) {
  fakeFetch({
    'oauth/token': { access_token: 'at', expires_in: 3600 },
    'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR1', passcode: 'pw' } },
    getjwt: { success: true, jwt: 'live-jwt' },
    ...extra,
  });
}

/** The body of the last call to a URL containing part. */
export function sent(/** @type {string} */ part) {
  return calls.filter((c) => c.url.includes(part)).at(-1)?.body;
}

/** The next weekday (tomorrow, or Monday after a Friday or weekend), as YYYY-MM-DD in UTC. */
export function nextWeekday() {
  const d = new Date(Date.now() + 86_400_000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function firstFreeSlot(/** @type {typeof import('../src/service.js')} */ kit) {
  return /** @type {{ startsAt: string }} */ (kit.slots(nextWeekday()).slots.find((s) => s.available)).startsAt;
}

/** The app on a random port. */
export async function startApp() {
  const { createApp } = await import('../src/app.js');
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
  /**
   * A request with node:http (in the same process fetch can stall on macOS loopback).
   * @param {string} method
   * @param {string} path
   * @param {{ body?: unknown, raw?: string, headers?: Record<string, string> }} [o]
   * @returns {Promise<{ status: number, headers: { get: (name: string) => string | null }, text: string, json: any }>}
   */
  const request = (method, path, o = {}) => new Promise((resolve, reject) => {
    const payload = o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined);
    const req = httpRequest(base + path, {
      method,
      headers: { Accept: 'application/json', ...(payload !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}), ...(o.headers ?? {}) },
    }, (res) => {
      const chunks = /** @type {Buffer[]} */ ([]);
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* a page */ }
        const get = (/** @type {string} */ name) => {
          const v = res.headers[name.toLowerCase()];
          return v == null ? null : Array.isArray(v) ? v.join(', ') : String(v);
        };
        resolve({ status: Number(res.statusCode), headers: { get }, text, json });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
  const close = () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); });
  return { base, request, close, port: /** @type {import('node:net').AddressInfo} */ (server.address()).port };
}
