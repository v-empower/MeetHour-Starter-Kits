// The app's windows, end to end: the real Electron app (main process, preload, window) against a stand-in kit server
// (kit-server.mjs, demo mode, test payments). The Meet Hour External API script is replaced by a recorder, so the tests
// check what the window hands to it (room, jwt, API key, toolbarButtons ...) without opening a meeting.
import { _electron as electron, expect, test } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startKitServer } from './kit-server.mjs';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = Number(process.env.KIT_E2E_PORT ?? 4736);
const SHOT = process.env.SHOT;

/** Stands in for external_api.min.js: records the constructor's arguments and draws a placeholder. */
const STUB = `window.MeetHourExternalAPI = class {
  constructor(domain, options) {
    const box = document.createElement('div');
    box.setAttribute('data-testid', 'stub-meeting');
    box.textContent = 'Meet Hour meeting ' + options.roomName;
    options.parentNode.appendChild(box);
    this.handlers = {};
    const { parentNode, ...rest } = options;
    window.__meetHour = { domain, options: JSON.parse(JSON.stringify(rest)), disposed: false, api: this };
  }
  on(name, fn) { this.handlers[name] = fn; }
  dispose() { window.__meetHour.disposed = true; }
};`;

let server;
test.beforeAll(async () => {
  server = await startKitServer({ port: PORT, appDir });
});
test.afterAll(async () => {
  await server?.close();
});

async function launch(useCase, { theme = 'clinic', scheme = 'light' } = {}) {
  await fetch(`${server.url}/__kit`, { method: 'POST', body: JSON.stringify({ theme, useCase }) });
  const userData = mkdtempSync(join(tmpdir(), 'kit-electron-e2e-'));
  writeFileSync(join(userData, 'kit-store.json'), JSON.stringify({ serverAddress: server.url, scheme }));
  const app = await electron.launch({ args: [appDir], env: { ...process.env, KIT_USER_DATA: userData, KIT_PLAIN_STORAGE: '1' } });
  const page = await app.firstWindow();
  await page.route('https://api.meethour.io/libs/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await expect(page.getByTestId('demo-ribbon')).toBeVisible();
  return {
    app, page,
    close: async () => {
      await app.close();
      rmSync(userData, { recursive: true, force: true });
    },
  };
}

async function shot(page, name) {
  if (!SHOT) return;
  mkdirSync(SHOT, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SHOT, `${name}.png`) });
}

const recorded = (page) => page.waitForFunction(() => window.__meetHour).then(() => page.evaluate(() => window.__meetHour));

test('home: the kit server theme and use case, the credit line, the window title', async () => {
  const { app, page, close } = await launch('telehealth');
  await expect(page.getByTestId('hero-title')).toHaveText('Care that fits your day');
  await expect(page.getByTestId('cta')).toHaveText(/Book a video visit/);
  await expect(page.getByTestId('credit')).toContainText('Meet Hour');
  await expect(page.getByTestId('app-name')).toHaveText('Clinic');
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())).toBe('Clinic');
  await shot(page, 'telehealth-home-light');
  await close();
});

test('the window has no Node.js and only the narrow kit API', async () => {
  const { page, close } = await launch('telehealth');
  const surface = await page.evaluate(() => ({
    require: typeof window.require, process: typeof window.process, kit: Object.keys(window.kit).sort(),
    ipc: typeof window.ipcRenderer,
  }));
  expect(surface).toEqual({ require: 'undefined', process: 'undefined', ipc: 'undefined', kit: ['boot', 'call', 'meetingClosed', 'onFocus', 'openExternal', 'setScheme', 'setTitle'] });
  const refused = await page.evaluate(() => window.kit.call('nope'));
  expect(refused).toMatchObject({ ok: false, error: { code: 'bad_call' } });
  // The page cannot leave the app.
  await page.evaluate(() => { location.href = 'https://example.com/'; });
  await page.waitForTimeout(500);
  expect(page.url()).toMatch(/^app:\/\/kit\//);
  await close();
});

test('telehealth (one_to_one): book a time, check in, admitted, the meeting opens in the window', async () => {
  const { page, close } = await launch('telehealth');
  await page.getByTestId('cta').click();
  await expect(page.getByTestId('demo-note')).toContainText('nothing is scheduled ahead');
  // A weekday with free times (the next one if today's are over).
  for (const day of await page.locator('.day').all()) {
    await day.click();
    if (await page.locator('.slot:not([disabled])').first().isVisible().catch(() => false)) break;
  }
  await page.locator('.slot:not([disabled])').first().click();
  await page.getByTestId('book-name').fill('Jordan Reyes');
  await page.getByTestId('book-email').fill('jordan@example.com');
  await shot(page, 'telehealth-book-light');
  await page.getByTestId('book-submit').click();
  await expect(page.getByTestId('waiting-checkin')).toBeVisible();
  await page.getByTestId('waiting-checkin').click();
  await expect(page.getByTestId('waiting-badge')).toBeVisible();
  await shot(page, 'telehealth-waiting-light');
  // The host lets them in: the waiting room opens the meeting by itself.
  await fetch(`${server.url}/__admit`, { method: 'POST', body: '{}' });
  await expect(page.getByTestId('stub-meeting')).toBeVisible({ timeout: 15_000 });
  const m = await recorded(page);
  expect(m.domain).toBe('meethour.io');
  expect(m.options.roomName).toMatch(/^KitTest/);
  expect(m.options.jwt).toBe('eyJ.guest.stand-in');
  expect(m.options.apiKey).toBe('test-api-key');
  expect(m.options.userInfo.displayName).toBe('Jordan Reyes');
  expect(m.options.configOverwrite.toolbarButtons.length).toBeGreaterThan(0);
  expect(m.options.configOverwrite).not.toHaveProperty('chat.enabled');
  await expect(page.getByTestId('meeting-sub')).toContainText('Demo meeting');
  await shot(page, 'telehealth-meeting-light');
  await page.getByTestId('meeting-leave').click();
  await expect(page.getByTestId('ended')).toBeVisible();
  expect(await page.evaluate(() => window.__meetHour.disposed)).toBe(true);
  await close();
});

test('support (queue): join the queue and wait to be let in', async () => {
  const { page, close } = await launch('support', { theme: 'tech' });
  await page.getByTestId('cta').click();
  await expect(page.getByTestId('picker')).toHaveCount(0);
  await page.getByTestId('book-name').fill('Sam Lee');
  await shot(page, 'support-book-light');
  await page.getByTestId('book-submit').click();
  await expect(page.getByTestId('waiting-badge')).toBeVisible();
  await expect(page.locator('.pulse')).toBeVisible();
  await shot(page, 'support-waiting-light');
  await close();
});

test('classroom (group): pick a class, join from the waiting room', async () => {
  const { page, close } = await launch('classroom', { theme: 'education' });
  await page.getByTestId('cta').click();
  await expect(page.getByTestId('sessions').locator('.session-pick')).toHaveCount(2);
  await page.getByTestId('book-name').fill('Ana Silva');
  await page.getByTestId('book-email').fill('ana@example.com');
  await shot(page, 'classroom-book-light');
  await page.getByTestId('book-submit').click();
  await page.getByTestId('waiting-open').click();
  await expect(page.getByTestId('stub-meeting')).toBeVisible();
  await close();
});

test('webinar: register; the host sees the Webinar plan badge', async () => {
  const { page, close } = await launch('webinar', { theme: 'corporate', scheme: 'dark' });
  await page.getByTestId('cta').click();
  await page.getByTestId('book-name').fill('Lee Chen');
  await page.getByTestId('book-email').fill('lee@example.com');
  await shot(page, 'webinar-book-dark');
  await page.getByTestId('book-submit').click();
  await expect(page.getByTestId('waiting-open')).toBeVisible();
  await page.getByTestId('nav-host').click();
  await page.getByTestId('host-signin').click();
  await expect(page.getByTestId('plan-badge')).toContainText('Webinar plan');
  await expect(page.getByTestId('host-new-session')).toBeVisible();
  await shot(page, 'webinar-host-dark');
  await close();
});

test('paid sessions: unpaid, pay (test payment), then Join opens the meeting', async () => {
  const { page, close } = await launch('paid-sessions', { theme: 'fitness' });
  await page.getByTestId('cta').click();
  await page.getByTestId('book-name').fill('Jordan Reyes');
  await page.getByTestId('book-email').fill('jordan@example.com');
  await page.getByTestId('book-submit').click();
  await expect(page.getByTestId('pay-status')).toHaveText('Not paid yet');
  await expect(page.getByTestId('test-notice')).toContainText('no money is taken');
  await expect(page.getByTestId('pay-button')).toHaveText(/Pay \$25\.00/);
  await shot(page, 'paid-sessions-unpaid-light');
  await page.getByTestId('pay-button').click();
  await expect(page.getByTestId('pay-status')).toHaveText('Paid');
  await shot(page, 'paid-sessions-paid-light');
  await page.getByTestId('pay-continue').click();
  await page.getByTestId('waiting-open').click();
  await expect(page.getByTestId('stub-meeting')).toBeVisible();
  await close();
});

test('live shopping: buy from the shop (test payment); the host sees the order', async () => {
  const { page, close } = await launch('live-shopping', { theme: 'salon' });
  await expect(page.getByTestId('shop')).toBeVisible();
  const first = page.locator('[data-testid^="buy-open-"]').first();
  await first.click();
  await page.getByTestId('order-name').fill('Jordan Reyes');
  await page.getByTestId('order-email').fill('jordan@example.com');
  await page.getByTestId('order-quantity').selectOption('2');
  await page.locator('[data-testid^="buy-p"]').first().click();
  await expect(page.getByTestId('shop-note')).toContainText('Thank you');
  await expect(page.getByTestId('device-orders')).toContainText('Paid');
  await page.getByTestId('shop').scrollIntoViewIfNeeded();
  await shot(page, 'live-shopping-bought-light');
  await page.getByTestId('nav-host').click();
  await page.getByTestId('host-signin').click();
  await expect(page.getByTestId('host-orders')).toContainText('Jordan Reyes');
  await close();
});

test('quality review: the host observes silently, the meeting bar says the observer is visible (demo)', async () => {
  const { page, close } = await launch('quality-review', { theme: 'corporate' });
  await page.getByTestId('cta').click();
  await page.locator('.day').first().click();
  for (const day of await page.locator('.day').all()) {
    await day.click();
    if (await page.locator('.slot:not([disabled])').first().isVisible().catch(() => false)) break;
  }
  await page.locator('.slot:not([disabled])').first().click();
  await page.getByTestId('book-name').fill('Riley Park');
  await page.getByTestId('book-email').fill('riley@example.com');
  await page.getByTestId('book-submit').click();
  await expect(page.getByTestId('waiting-open')).toBeVisible();
  await page.getByTestId('nav-host').click();
  await expect(page.getByTestId('host-code')).toHaveValue('demo');
  await page.getByTestId('host-signin').click();
  await page.locator('[data-testid^="observe-"]').first().click();
  await expect(page.getByTestId('meeting-notice')).toHaveText('Demo: the observer is visible to others.');
  const m = await recorded(page);
  expect(m.options.configOverwrite.toolbarButtons).toContain('hangup');
  expect(m.options.configOverwrite.toolbarButtons).not.toContain('microphone');
  expect(m.options.configOverwrite.startWithAudioMuted).toBe(true);
  expect(m.options.configOverwrite.startWithVideoMuted).toBe(true);
  expect(m.options.configOverwrite.disableInviteFunctions).toBe(true);
  await shot(page, 'quality-review-observe-light');
  await close();
});

test('white-label: no Meet Hour credit line', async () => {
  const { page, close } = await launch('white-label', { theme: 'corporate', scheme: 'dark' });
  await expect(page.getByTestId('credit')).toHaveText('Photo: Unsplash');
  await expect(page.getByTestId('credit')).not.toContainText('Meet Hour');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).not.toBe('rgb(255, 255, 255)');
  await page.getByTestId('credit').scrollIntoViewIfNeeded();
  await shot(page, 'white-label-footer-dark');
  await close();
});

test('settings: the server address is checked, a wrong one is refused, light / dark switch', async () => {
  const { page, close } = await launch('telehealth');
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('server-address')).toHaveValue(server.url);
  await page.getByTestId('settings-save').click();
  await expect(page.getByTestId('server-check')).toContainText('demo mode, theme clinic, use case telehealth');
  await page.getByTestId('server-address').fill('ftp://nope');
  await page.getByTestId('settings-save').click();
  await expect(page.getByTestId('server-check')).toContainText('Enter the kit server address');
  await page.getByTestId('scheme-dark').check();
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark');
  await shot(page, 'settings-dark');
  await close();
});

test('host extras: contacts, the webhook test, a wrong code, sign out', async () => {
  const { page, close } = await launch('classroom', { theme: 'education' });
  await page.getByTestId('nav-host').click();
  await page.getByTestId('host-code').fill('wrong');
  await page.getByTestId('host-signin').click();
  await expect(page.getByTestId('host-error')).toHaveText('That host code is not right.');
  await page.getByTestId('host-code').fill('demo');
  await page.getByTestId('host-signin').click();
  await page.getByTestId('host-contacts').click();
  await expect(page.getByTestId('host-more')).toContainText('sam@example.com');
  await page.getByTestId('host-webhooks').click();
  await expect(page.getByTestId('host-more')).toContainText('Test event test received and verified.');
  await page.getByTestId('host-signout').click();
  await expect(page.getByTestId('host-signin-card')).toBeVisible();
  await close();
});

test('a booking that is not saved on this computer says so', async () => {
  const { page, close } = await launch('telehealth');
  await page.evaluate(() => { location.hash = '#/waiting/b_elsewhere'; });
  await expect(page.locator('#app')).toContainText('is not saved on this computer');
  await close();
});
