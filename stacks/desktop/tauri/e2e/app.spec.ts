// The real app window (WKWebView) against the test kit server: booking by flow, the waiting room, paying, buying, the
// meeting opening in the window with the Meet Hour External API, the host dashboard, Observe silently, white-label, and
// the window's security (the core calls the kit server only, the CSP blocks other scripts and frames).
// Snapshots go to SHOT (default test-results/shots).
import { expect, test, type AppWindow } from './app';

const scheme = (process.env.KIT_SCHEME === 'dark' ? 'dark' : 'light') as 'light' | 'dark';

async function book(app: AppWindow, flow: 'one_to_one' | 'group' | 'queue' | 'webinar'): Promise<void> {
  if (!(await app.exists('[data-testid="book-form"]'))) await app.click('[data-testid="cta"]');
  await app.text('[data-testid="book-form"]');
  if (flow === 'one_to_one') await app.click('[data-testid="slots"] .slot:not([disabled])');
  if (flow === 'group' || flow === 'webinar') await app.text('[data-testid="sessions"]');
  await app.fill('[data-testid="book-name"]', 'Jordan Reyes');
  await app.fill('[data-testid="book-email"]', 'jordan@example.com');
  await app.click('[data-testid="book-submit"]');
}

async function hostSignIn(app: AppWindow): Promise<void> {
  await app.go('/host');
  if (await app.exists('[data-testid="host-signout"]')) return;
  await app.fill('[data-testid="host-code"]', 'demo');
  await app.click('[data-testid="host-signin"]');
  await app.text('[data-testid="host-upcoming"]');
}

/** The meeting stage with the External API's frame on https://meethour.io, nothing blocked by the CSP. */
async function expectMeeting(app: AppWindow): Promise<void> {
  await app.text('[data-testid="stage"]');
  const src = await app.waitFor<string>("const f = document.querySelector('[data-testid=\"meeting\"] iframe'); return f ? f.src : null;", 'the meeting frame', 30_000);
  expect(src).toMatch(/^https:\/\/meethour\.io\//);
  expect(await app.cspViolations()).toEqual([]);
}

test('telehealth: book a time, wait to be let in, the host admits, the meeting opens', async ({ app }) => {
  await app.kit('telehealth', 'clinic', scheme);
  expect(await app.text('[data-testid="credit"]')).toContain('Meet Hour');
  await app.snapshot(`telehealth-home-${scheme}`);
  await book(app, 'one_to_one');
  expect(await app.text('[data-testid="waiting-title"]')).toBeTruthy();
  expect(await app.text('[data-testid="demo-note"]')).toContain('Demo mode');
  await app.snapshot(`telehealth-waiting-${scheme}`);
  await app.click('[data-testid="waiting-checkin"]');
  await app.text('[data-testid="waiting-badge"]');
  const waitingRoom = await app.hash();
  await hostSignIn(app);
  await app.click('[data-testid^="admit-"]');
  await app.text('[data-testid="host-note"]');
  await app.snapshot(`telehealth-host-${scheme}`);
  // Back in the waiting room, the admitted guest goes straight in.
  await app.go(waitingRoom.slice(1));
  await expectMeeting(app);
  await app.snapshot(`telehealth-meeting-${scheme}`);
  await app.click('[data-testid="meeting-leave"]');
  await app.text('[data-testid="ended"]');
});

test('support: join the queue (no time to pick)', async ({ app }) => {
  await app.kit('support', 'tech', scheme);
  await app.click('[data-testid="cta"]');
  expect(await app.exists('[data-testid="picker"]')).toBe(false);
  await app.snapshot(`support-book-${scheme}`);
  await book(app, 'queue');
  await app.text('[data-testid="waiting-badge"]');
  await app.snapshot(`support-waiting-${scheme}`);
});

test('classroom: pick a class from the timetable, join', async ({ app }) => {
  await app.kit('classroom', 'education', scheme);
  await app.click('[data-testid="cta"]');
  expect(await app.text('[data-testid="sessions"]')).toContain('seats left');
  await app.snapshot(`classroom-book-${scheme}`);
  await book(app, 'group');
  await app.click('[data-testid="waiting-open"]');
  await expectMeeting(app);
});

test('webinar: register, the host sees the plan badge', async ({ app }) => {
  await app.kit('webinar', 'events', scheme);
  await book(app, 'webinar');
  await app.text('[data-testid="waiting-open"]');
  await hostSignIn(app);
  expect(await app.text('[data-testid="plan-badge"]')).toContain('Webinar plan');
  await app.snapshot(`webinar-host-${scheme}`);
});

test('paid sessions: unpaid, pay (test payment), then Join opens the meeting', async ({ app }) => {
  await app.kit('paid-sessions', 'yoga', scheme);
  await book(app, 'group');
  expect(await app.hash()).toMatch(/^#\/pay\//);
  expect(await app.text('[data-testid="pay-status"]')).toBe('Not paid yet');
  expect(await app.text('[data-testid="test-notice"]')).toContain('Test payment');
  await app.snapshot(`paid-sessions-unpaid-${scheme}`);
  await app.click('[data-testid="pay-button"]');
  expect(await app.waitFor("const s = document.querySelector('[data-testid=\"pay-status\"]'); return s && s.textContent === 'Paid' ? s.textContent : null;", 'paid')).toBe('Paid');
  await app.snapshot(`paid-sessions-paid-${scheme}`);
  await app.click('[data-testid="pay-continue"]');
  await app.click('[data-testid="waiting-open"]');
  await expectMeeting(app);
  await app.snapshot(`paid-sessions-meeting-${scheme}`);
});

test('live shopping: buy a product (test payment), the host sees the order', async ({ app }) => {
  await app.kit('live-shopping', 'salon', scheme);
  await app.text('[data-testid="shop"] .product');
  await app.click('[data-testid^="buy-open-"]');
  await app.fill('[data-testid="order-name"]', 'Jordan Reyes');
  await app.fill('[data-testid="order-email"]', 'jordan@example.com');
  await app.click('[data-testid="order-form"] .btn:not(.ghost)');
  expect(await app.text('[data-testid="shop-note"]')).toContain('Thank you');
  expect(await app.text('[data-testid="device-orders"]')).toContain('Paid');
  await app.snapshot(`live-shopping-bought-${scheme}`);
  await hostSignIn(app);
  expect(await app.text('[data-testid="host-orders"]')).toContain('Jordan Reyes');
});

test('quality review: Observe silently opens the meeting read-only, with the demo notice', async ({ app }) => {
  await app.kit('quality-review', 'corporate', scheme);
  await book(app, 'one_to_one');
  await app.text('[data-testid="waiting-open"]');
  await hostSignIn(app);
  await app.click('[data-testid^="observe-"]');
  expect(await app.text('[data-testid="meeting-notice"]')).toBe('Demo: the observer is visible to others.');
  await expectMeeting(app);
  await app.snapshot(`quality-review-observe-${scheme}`);
});

test('white label: no Meet Hour credit line', async ({ app }) => {
  await app.kit('white-label', 'realestate', scheme);
  expect(await app.text('[data-testid="credit"]')).toBe('Photo: Unsplash');
  expect(await app.eval<boolean>("return document.body.textContent.includes('by Meet Hour');")).toBe(false);
  await app.snapshot(`white-label-home-${scheme}`);
});

test('security: the core calls the kit server only, the CSP blocks other scripts and frames', async ({ app }) => {
  await app.kit('telehealth', 'clinic', scheme);
  const refused = await app.eval<string[]>(`
    const out = [];
    const tryIt = async (cmd, args) => { try { await window.__TAURI_INTERNALS__.invoke(cmd, args); out.push('allowed ' + cmd); } catch (e) { out.push('refused'); } };
    await tryIt('kit_request', { method: 'GET', url: 'https://example.com/api/kit/config', headers: {}, body: null });
    await tryIt('kit_request', { method: 'GET', url: location.origin + '/x', headers: {}, body: null });
    await tryIt('kit_image', { url: 'https://example.com/x.jpg' });
    await tryIt('open_external', { url: 'file:///etc/hosts' });
    return out;`);
  expect(refused).toEqual(['refused', 'refused', 'refused', 'refused']);
  const blocked = await app.eval<string[]>(`
    const s = document.createElement('script'); s.src = 'https://example.com/x.js'; document.head.append(s);
    const f = document.createElement('iframe'); f.src = 'https://example.com/'; document.body.append(f);
    await new Promise((r) => setTimeout(r, 1500));
    s.remove(); f.remove();
    return (window.__kitCspViolations || []).map((v) => v.directive.split(' ')[0].replace(/-elem$/, ''));`);
  expect(blocked).toEqual(expect.arrayContaining(['script-src', 'frame-src']));
});
