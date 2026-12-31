// Test helpers: a fresh store per test, no Meet Hour account or Stripe key, and fake HTTP clients for Meet Hour and
// Stripe that record what the kit sent.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as mh from '../../server/utils/meethour';
import * as stripe from '../../server/utils/stripe';

const ENV = ['MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD', 'MEETHOUR_WEBHOOK_SECRET', 'HOST_ACCESS_CODE',
  'KIT_THEME', 'KIT_USE_CASE', 'KIT_BRAND_NAME', 'KIT_BRAND_PRIMARY', 'KIT_BRAND_ACCENT', 'KIT_BRAND_LOGO_URL', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
  'KIT_PRICE', 'KIT_CURRENCY', 'KIT_PUBLIC_URL'];

export const calls: { url: string; body: any; form?: URLSearchParams; method?: string }[] = [];
let dir = '';

export function fresh() {
  dir = mkdtempSync(join(tmpdir(), 'kit-nuxt-'));
  process.env.KIT_STORE_PATH = join(dir, 'store.json');
  for (const k of ENV) delete process.env[k];
  calls.length = 0;
}

export function cleanup() {
  rmSync(dir, { recursive: true, force: true });
}

export function live() {
  Object.assign(process.env, { MEETHOUR_CLIENT_ID: 'id', MEETHOUR_CLIENT_SECRET: 's', MEETHOUR_USERNAME: 'owner@example.com', MEETHOUR_PASSWORD: 'p' });
}

/** Meet Hour answers by URL part ('oauth/token', 'getjwt', 'demo/token' ...); an answer may be a function of the body. */
export function fakeMeetHour(answers: Record<string, any>) {
  mh.setFetch((async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), body });
    const key = Object.keys(answers).find((k) => String(url).includes(k));
    const answer = key ? answers[key] : { success: false, message: 'no fake' };
    const value = typeof answer === 'function' ? answer(body) : answer;
    return new Response(JSON.stringify(value), { status: value?.httpStatus ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch);
}

export function fakeStripe(paid = false) {
  stripe.setStripeFetch((async (url: string, init?: RequestInit) => {
    const form = init?.body ? new URLSearchParams(String(init.body)) : undefined;
    calls.push({ url: String(url), body: null, form, method: init?.method });
    if (String(url).endsWith('/v1/checkout/sessions')) return new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), { status: 200 });
    return new Response(JSON.stringify({ id: 'cs_test_1', payment_status: paid ? 'paid' : 'unpaid' }), { status: 200 });
  }) as typeof fetch);
}

/** The portal's demo token answer (role host → moderator, guest → participant, one meeting per session). */
export const demoAnswer = (body: any) => ({
  success: true, meeting_id: body.meeting_id ?? 'MH26123099', passcode: 'pass1234', jwt: jwtFor(body.role === 'host'), domain: 'meethour.io', api_key: 'key',
  starts_at: new Date().toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
});

/** A token shaped like Meet Hour's (unsigned): context.user.moderator. */
export function jwtFor(moderator: boolean): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ context: { user: { moderator } }, moderator })}.sig`;
}

export const moderatorOf = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString('utf8')).context.user.moderator;

/** The first weekday (in UTC, the kit's default time zone) at least a day ahead: it has free slots. */
export function nextWeekday(): string {
  for (let d = 1; ; d++) {
    const day = new Date(Date.now() + d * 86_400_000);
    if (day.getUTCDay() % 6 !== 0) return day.toISOString().slice(0, 10);
  }
}
