// Test helpers: every test starts in demo mode with the clinic theme and the telehealth use case, an empty store of its
// own and no real HTTP: the live Meet Hour addresses are used, but Meet Hour and Stripe answers are faked per test. HTTP tests lift the Sails app once per file
// on a free port and call it with supertest.
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const supertest = require('supertest');
const { root, useKitFiles } = require('../api/lib/kit');
const mh = require('../api/lib/meethour');

const API = 'https://api.meethour.io';
const DEMO_URL = `${API}/api/v1.2/starter-kits/demo/token`;

const KEYS = ['MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD', 'MEETHOUR_API_KEY', 'MEETHOUR_WEBHOOK_SECRET',
  'MEETHOUR_API_BASE', 'MEETHOUR_CONFERENCE_DOMAIN', 'MEETHOUR_SDK_RELEASE', 'MEETHOUR_DEMO_TOKEN_URL', 'HOST_ACCESS_CODE', 'KIT_THEME', 'KIT_USE_CASE',
  'KIT_APP_NAME', 'KIT_BRAND_NAME', 'KIT_BRAND_PRIMARY', 'KIT_BRAND_ACCENT', 'KIT_BRAND_LOGO_URL', 'KIT_TIMEZONE', 'KIT_JOIN_EARLY_MINUTES',
  'KIT_PUBLIC_URL', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'KIT_PRICE', 'KIT_CURRENCY', 'KIT_STORE_PATH'];

/** @type {{ url: string, method: string, headers: Record<string, string>, body: any }[]} */
const calls = [];
let dir = '';

/** A fresh kit for one test. */
function setup() {
  dir = mkdtempSync(join(tmpdir(), 'kit-test-'));
  for (const k of KEYS) delete process.env[k];
  process.env.KIT_STORE_PATH = join(dir, 'kit-store.json');
  process.env.MEETHOUR_API_BASE = API;
  process.env.MEETHOUR_DEMO_TOKEN_URL = DEMO_URL;
  writeKitConfig({ theme: 'clinic', useCase: 'telehealth' });
  calls.length = 0;
  fakeFetch({});
}

function cleanup() {
  rmSync(dir, { recursive: true, force: true });
}

/** Write this test's kit.config.json. */
function writeKitConfig(/** @type {object} */ config) {
  const path = join(dir, 'kit.config.json');
  writeFileSync(path, JSON.stringify(config));
  useKitFiles({ config: path });
}

function liveMode() {
  Object.assign(process.env, { MEETHOUR_CLIENT_ID: 'id', MEETHOUR_CLIENT_SECRET: 's', MEETHOUR_USERNAME: 'u', MEETHOUR_PASSWORD: 'p', MEETHOUR_API_KEY: 'live-api-key', HOST_ACCESS_CODE: 'live-code' });
}

/** A JSON (or text) answer with a status. */
function respond(/** @type {unknown} */ body, status = 200) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': typeof body === 'string' ? 'text/html' : 'application/json' } });
}

/**
 * Fake Meet Hour / Stripe: answers by URL part (an object, a Response, or a function of the request body); every call
 * is recorded in calls. Anything not faked answers HTTP 500.
 * @param {Record<string, any>} answers
 */
function fakeFetch(answers) {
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

const b64 = (/** @type {unknown} */ o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** A JWT shaped like Meet Hour's (context.user.moderator) for a role; not signed with a real key. */
function fakeJwt(/** @type {boolean} */ moderator, /** @type {string} */ room) {
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ context: { user: { name: 'x', moderator } }, room, moderator })}.sig`;
}

/** The moderator claim of a JWT (what scripts/smoke.mjs checks). */
function isModerator(/** @type {string} */ jwt) {
  try { return JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8'))?.context?.user?.moderator; } catch { return undefined; }
}

/** The portal's demo token answer: the meeting asked for (or a new one), a 10-minute expiry, a token for the role. */
const demoAnswer = (/** @type {any} */ body) => ({
  success: true, meeting_id: body.meeting_id ?? 'MH26123099', passcode: 'pass1234', jwt: `jwt-${body.role}`, domain: 'meethour.io', api_key: 'key',
  starts_at: new Date().toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
});

function fakeDemo(/** @type {Record<string, any>} */ extra = {}) {
  fakeFetch({ 'starter-kits/demo/token': demoAnswer, ...extra });
}

/** Demo tokens with the role's moderator claim (host: true, guest: false), like the portal's. */
function fakeDemoRoles() {
  fakeFetch({ 'starter-kits/demo/token': (/** @type {any} */ body) => ({ ...demoAnswer(body), jwt: fakeJwt(body.role === 'host', body.meeting_id ?? 'MH26123099') }) });
}

function fakeLive(/** @type {Record<string, any>} */ extra = {}) {
  fakeFetch({
    'oauth/token': { access_token: 'at', expires_in: 3600 },
    'meeting/schedulemeeting': { success: true, data: { meeting_id: 'MHR1', passcode: 'pw' } },
    getjwt: { success: true, jwt: 'live-jwt' },
    ...extra,
  });
}

/** The body of the last call to a URL containing part. */
function sent(/** @type {string} */ part) {
  return calls.filter((c) => c.url.includes(part)).at(-1)?.body;
}

/** The next weekday (tomorrow, or Monday after a Friday or weekend), as YYYY-MM-DD in UTC. */
function nextWeekday() {
  const d = new Date(Date.now() + 86_400_000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function firstFreeSlot(/** @type {{ slots: (date: string) => { slots: { startsAt: string, available: boolean }[] } }} */ kit) {
  return /** @type {{ startsAt: string }} */ (kit.slots(nextWeekday()).slots.find((s) => s.available)).startsAt;
}

/**
 * Lift the Sails app (the hooks of .sailsrc) on a free port; request(method, path, { body, raw, headers }) calls it.
 * @returns {Promise<{ base: string, port: number, request: (method: string, path: string, o?: { body?: unknown, raw?: string, headers?: Record<string, string> }) => Promise<{ status: number, headers: { get: (name: string) => string | null }, text: string, json: any }>, close: () => Promise<void> }>}
 */
async function startApp() {
  const sails = require('sails');
  const sailsrc = JSON.parse(readFileSync(join(root, '.sailsrc'), 'utf8'));
  await new Promise((resolve, reject) => {
    sails.lift({ ...sailsrc, appPath: root, port: 0, explicitHost: '127.0.0.1', log: { level: 'error' } }, (err) => (err ? reject(err) : resolve(undefined)));
  });
  const port = sails.hooks.http.server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const agent = supertest(base);
  const request = async (/** @type {string} */ method, /** @type {string} */ path, /** @type {{ body?: unknown, raw?: string, headers?: Record<string, string> }} */ o = {}) => {
    const payload = o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined);
    let req = /** @type {any} */ (agent)[method.toLowerCase()](path).set('Accept', 'application/json');
    if (payload !== undefined) req = req.set('Content-Type', 'application/json');
    for (const [k, v] of Object.entries(o.headers ?? {})) req = req.set(k, v);
    const res = payload !== undefined ? await req.send(payload) : await req;
    let json = null;
    try { json = JSON.parse(res.text); } catch { /* a page */ }
    const get = (/** @type {string} */ name) => {
      const v = res.headers[name.toLowerCase()];
      return v == null ? null : Array.isArray(v) ? v.join(', ') : String(v);
    };
    return { status: res.status, headers: { get }, text: res.text ?? '', json };
  };
  const close = () => new Promise((resolve) => sails.lower(() => resolve(undefined)));
  return { base, port, request, close };
}

module.exports = {
  API, DEMO_URL, calls, setup, cleanup, writeKitConfig, liveMode, respond, fakeFetch, fakeJwt, isModerator, demoAnswer, fakeDemo, fakeDemoRoles,
  fakeLive, sent, nextWeekday, firstFreeSlot, startApp,
};
