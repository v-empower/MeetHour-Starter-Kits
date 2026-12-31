// The pages (ported from the Laravel Blade views): what each renders, the page data for public/js/*.js, the use case
// features (payment step, shop, observer, plan badge, demo note), static files and the themed 404.
import { escapeXML } from 'ejs';
import { book, createKit, type Kit } from './helpers';

let kit: Kit;
beforeAll(async () => { kit = await createKit(); });
afterAll(async () => { await kit.close(); });
beforeEach(() => kit.reset());

/** The #kit-data JSON of a page. */
const pageData = (html: string) => JSON.parse(html.match(/<script type="application\/json" id="kit-data">([\s\S]*?)<\/script>/)![1]);
const scripts = (html: string) => [...html.matchAll(/<script src="\/(js\/[\w.-]+)\?v=\d+"><\/script>/g)].map((m) => m[1]);

it('home: the theme banner, texts and photo, the use case call to action, steps, the demo ribbon and theme CSS', async () => {
  const r = await kit.api().get('/').expect(200).expect('Content-Type', /text\/html/);
  const c = (await kit.api().get('/api/kit/config')).body;
  expect(r.text).toContain(escapeXML(c.theme.texts.text1));
  expect(r.text).toContain(escapeXML(c.theme.texts.features_title));
  expect(r.text).toContain('style="background-image: url(/themes/clinic.jpg)"');
  expect(r.text).toContain('href="/book">Book a video visit →');
  expect(r.text).toContain('Demo mode: sample data and a 10-minute test meeting');
  expect(r.text).toContain('<style>:root{--primary:');
  expect(r.text).toContain('class="feather feather-');
  expect(r.text).toContain('Video meetings by <a href="https://meethour.io"');
  expect(scripts(r.text)).toEqual(['js/kit.js']);
  expect(r.text).not.toContain('data-shop');
});

it('book: the slot picker (one_to_one), the timetable (group / webinar) and the queue form', async () => {
  let r = await kit.api().get('/book').expect(200);
  expect(r.text).toContain('data-days');
  expect(pageData(r.text)).toMatchObject({ flow: 'one_to_one', timezone: 'UTC', vars: { noun: 'visit' } });
  expect(scripts(r.text)).toEqual(['js/kit.js', 'js/book.js']);
  process.env.KIT_USE_CASE = 'webinar';
  r = await kit.api().get('/book').expect(200);
  expect(r.text).toContain('data-sessions');
  expect(r.text).toContain('class="layout-2"');
  process.env.KIT_USE_CASE = 'support';
  r = await kit.api().get('/book').expect(200);
  expect(r.text).not.toContain('data-days');
  expect(r.text).not.toContain('data-sessions');
  expect(r.text).toContain('style="max-width: 560px"');
  expect(r.text).not.toMatch(/id="email"[^>]*required/);
});

it('waiting room: the page data, with the demo note in demo mode and the payment step for paid bookings', async () => {
  const { booking, guestToken } = await book(kit);
  let r = await kit.api().get(`/visit/${booking.id}/waiting?t=${guestToken}`).expect(200);
  let d = pageData(r.text);
  expect(d).toMatchObject({ id: booking.id, admit: true, flow: 'one_to_one', pay: null, payments: null });
  expect(d.demoNote).toMatch(/^Demo mode: no Meet Hour account is connected/);
  expect(d.copy).toMatchObject({ done: expect.any(String), doneText: expect.any(String) });
  expect(r.headers['cache-control']).toBe('no-store');
  process.env.KIT_USE_CASE = 'paid-sessions';
  r = await kit.api().get(`/visit/${booking.id}/waiting`).expect(200);
  d = pageData(r.text);
  expect(d.pay).toMatchObject({ button: 'Pay {amount}', test: 'Test payment: no money is taken.' });
  expect(d.payments).toMatchObject({ provider: 'test', mode: 'booking', price: 2500 });
  expect(d.icons.pay).toContain('feather-credit-card');
});

it('visit: the meeting page, with the shop under it for use cases that sell', async () => {
  let r = await kit.api().get('/visit/b_123').expect(200);
  expect(pageData(r.text)).toMatchObject({ id: 'b_123', role: 'guest' });
  expect(r.text).toContain('Getting your visit ready');
  expect(scripts(r.text)).toEqual(['js/kit.js', 'js/visit.js']);
  process.env.KIT_USE_CASE = 'live-shopping';
  r = await kit.api().get('/visit/b_123').expect(200);
  expect(r.text).toContain('class="shop-panel card"');
  expect(r.text).toContain('Test payment: no money is taken.');
  expect(scripts(r.text)).toEqual(['js/kit.js', 'js/shop.js', 'js/visit.js']);
  const products = (await kit.api().get('/api/kit/products')).body.products;
  for (const p of products) expect(r.text).toContain(`data-product="${escapeXML(p.id)}"`);
  const home = await kit.api().get('/').expect(200);
  expect(home.text).toContain('class="section shop-section"');
  expect(home.text).toMatch(/<strong class="price">\$\d+\.\d\d<\/strong>/);
});

it('host dashboard: the page data with the plan badge, payments, orders and observer copy where they apply', async () => {
  let d = pageData((await kit.api().get('/host').expect(200)).text);
  expect(d).toMatchObject({ title: 'Clinician dashboard', flow: 'one_to_one', admit: true, hint: 'demo', live: false, planBadge: null, paidBookings: false, shop: null, observer: null, scheduledLabel: 'Scheduled on Meet Hour' });
  expect(d.colors).toEqual({ primary: expect.any(String), dark: expect.any(String), accent: expect.any(String) });
  process.env.KIT_USE_CASE = 'live-shopping';
  d = pageData((await kit.api().get('/host').expect(200)).text);
  expect(d.planBadge).toBe('Needs the Meet Hour Webinar plan in live mode');
  expect(d.shop).toMatchObject({ orders: 'Orders' });
  expect(d.payProvider).toBe('test');
  process.env.KIT_USE_CASE = 'paid-sessions';
  expect(pageData((await kit.api().get('/host')).text)).toMatchObject({ paidBookings: true, planBadge: null, pay: { paid: 'Paid' } });
  process.env.KIT_USE_CASE = 'quality-review';
  expect(pageData((await kit.api().get('/host')).text).observer).toMatchObject({ button: 'Observe silently' });
});

it('host session and silent observer pages', async () => {
  let r = await kit.api().get('/host/session/s_1').expect(200);
  expect(pageData(r.text)).toMatchObject({ id: 's_1', role: 'host', hostLabel: 'Clinician' });
  await kit.api().get('/host/session/s_1/observe').expect(404);
  process.env.KIT_USE_CASE = 'quality-review';
  r = await kit.api().get('/host/session/s_1/observe').expect(200);
  const d = pageData(r.text);
  expect(d).toMatchObject({ role: 'observer', observer: { title: 'Observing', visible: 'Demo: the observer is visible to others.' } });
  expect(d.icons.observer).toContain('feather-eye-off');
  expect(r.text).toContain('<title>Observing · ');
});

it('page data is safe inside the script element', async () => {
  kit.kitConfig({ theme: 'clinic', useCase: 'telehealth', appName: 'A </script><b>x</b> & Co' });
  const r = await kit.api().get('/host').expect(200);
  expect(r.text).not.toContain('</script><b>');
  expect(r.text).toContain('<title>Host dashboard · A &lt;/script&gt;&lt;b&gt;x&lt;/b&gt; &amp; Co</title>');
});

it('white-label pages drop the "Video meetings by Meet Hour" line', async () => {
  process.env.KIT_USE_CASE = 'white-label';
  const r = await kit.api().get('/').expect(200);
  expect(r.text).not.toContain('Video meetings by');
  expect(r.text).toContain('Photo: Unsplash');
});

it('serves kit.css, the page scripts and the theme photos; unknown pages get the themed 404', async () => {
  await kit.api().get('/css/kit.css').expect(200).expect('Content-Type', /css/);
  await kit.api().get('/js/host.js').expect(200).expect('Content-Type', /javascript/);
  await kit.api().get('/themes/clinic.jpg').expect(200).expect('Content-Type', /image\/jpeg/);
  const r = await kit.api().get('/nope').expect(404).expect('Content-Type', /text\/html/);
  expect(r.text).toContain('This page could not be found');
  expect(r.text).toContain('<style>:root{--primary:');
});
