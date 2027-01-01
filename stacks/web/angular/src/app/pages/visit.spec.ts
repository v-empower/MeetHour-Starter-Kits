import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { VisitPage } from './visit';
import { HostSessionPage } from './host-session';
import { answers, provideKit, provideRoute, settle } from '../../testing/kit-context';

const join = (extra: Record<string, unknown> = {}) => ({
  join: { domain: 'meethour.io', meetingId: 'MHR1', jwt: 'jwt', passcode: '', apiKey: '', displayName: 'Jordan Reyes', role: 'guest', demo: true,
    expiresAt: '2027-01-04T09:10:00.000Z', apiBase: 'https://api.meethour.io', scriptUrl: 'https://api.meethour.io/libs/v2.4.6/external_api.min.js',
    conference: { toolbar: ['microphone', 'hangup'], config: {}, featureFlags: {} }, ...extra },
});

describe('video visit', () => {
  afterEach(() => { vi.unstubAllGlobals(); TestBed.resetTestingModule(); });

  it('embeds the meeting with the demo badge and the leave button, then says goodbye', async () => {
    const fake = answers({ '/join': join() });
    vi.stubGlobal('fetch', fake.fn);
    TestBed.configureTestingModule({ imports: [VisitPage], providers: [provideRouter([]), provideKit(), provideRoute({ id: 'b_1' }, { t: 'tok' })] });
    const fixture = TestBed.createComponent(VisitPage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(fake.calls[0].init?.headers).toMatchObject({ 'X-Booking-Token': 'tok' });
    expect(el.querySelector('.meeting-bar h1')?.textContent).toBe('Video visit');
    expect(el.querySelector('.meeting-bar > span')?.textContent).toMatch(/^Demo meeting · ends .+ Leave$/);
    expect(el.querySelector('[kit-meeting].meeting')).toBeTruthy();
    expect(el.querySelector('#shop-title')).toBeNull();
    el.querySelector<HTMLButtonElement>('.meeting-bar button')!.click();
    await settle(fixture, 1);
    expect(el.querySelector('h1')?.textContent).toBe('Your visit has ended. Take care.');
  });

  it('goes back to the waiting room until admitted or paid', async () => {
    vi.stubGlobal('fetch', answers({ '/join': { status: 402, error: 'payment_required', message: 'Please pay to join.' } }).fn);
    TestBed.configureTestingModule({ imports: [VisitPage], providers: [provideRouter([]), provideKit({ useCase: 'paid-sessions' }), provideRoute({ id: 'b_2' }, { t: 'tok' })] });
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(VisitPage);
    await settle(fixture);
    expect(go).toHaveBeenCalledWith('/visit/b_2/waiting?t=tok', { replaceUrl: true });
  });

  it('explains why the meeting could not open', async () => {
    vi.stubGlobal('fetch', answers({ '/join': { status: 503, error: 'demo_unavailable', message: 'Demo meetings are not available right now.' } }).fn);
    TestBed.configureTestingModule({ imports: [VisitPage], providers: [provideRouter([]), provideKit(), provideRoute({ id: 'b_3' }, { t: 'tok' })] });
    const fixture = TestBed.createComponent(VisitPage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"] h1')?.textContent).toBe('Demo meetings are not available right now');
  });

  it('shows the shop under the meeting for use cases that sell, and buys with a test payment', async () => {
    localStorage.removeItem('kit-orders');
    const fake = answers({
      '/join': join(),
      '/api/kit/products': { products: [{ id: 'g_1', name: 'Give $25', description: '', price: 2500, currency: 'USD', imageUrl: '' }] },
      '/api/kit/orders/o_1': { order: { id: 'o_1', productName: 'Give $25', quantity: 2, amount: 5000, currency: 'USD', status: 'paid' } },
      '/api/kit/orders': { status: 201, order: { id: 'o_1', productName: 'Give $25', quantity: 2, amount: 5000, currency: 'USD', status: 'paid' }, orderToken: 'otok' },
    });
    vi.stubGlobal('fetch', fake.fn);
    TestBed.configureTestingModule({ imports: [VisitPage], providers: [provideRouter([]), provideKit({ useCase: 'fundraising' }), provideRoute({ id: 'b_4' }, { t: 'tok' })] });
    const fixture = TestBed.createComponent(VisitPage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('section.shop.compact #shop-title')?.textContent).toBe('Give');
    expect(el.querySelector('.product svg.feather-heart')).toBeTruthy();
    el.querySelector<HTMLButtonElement>('.product-foot button')!.click();
    await settle(fixture);
    expect((el.querySelector('#o-name') as HTMLInputElement).value).toBe('Jordan Reyes');
    expect(el.querySelector('.order-form h3')?.textContent).toBe('Give $25 · $25.00');
    (el.querySelector('#o-email') as HTMLInputElement).value = 'jordan@example.com';
    (el.querySelector('#o-qty') as HTMLInputElement).value = '2';
    el.querySelector<HTMLFormElement>('.order-form')!.dispatchEvent(new Event('submit'));
    await settle(fixture, 5);
    const post = fake.calls.find((c) => c.url === '/api/kit/orders' && c.init?.method === 'POST')!;
    expect(JSON.parse(String(post.init?.body))).toMatchObject({ productId: 'g_1', quantity: 2, name: 'Jordan Reyes', email: 'jordan@example.com' });
    expect(JSON.parse(localStorage.getItem('kit-orders')!)).toEqual([{ id: 'o_1', token: 'otok' }]);
    expect(el.querySelector('.order-form')).toBeNull();
    expect(el.querySelector('.shop .row strong')?.textContent).toBe('Give $25 × 2');
    expect(el.querySelector('.shop .row .badge.live')?.textContent).toBe('Paid');
    expect(el.textContent).toContain('Thank you for your gift!');
    localStorage.removeItem('kit-orders');
  });
});

describe('host session', () => {
  afterEach(() => { vi.unstubAllGlobals(); TestBed.resetTestingModule(); });

  it('observes silently on quality review kits and says the demo observer is visible', async () => {
    const fake = answers({ '/observe': join({ role: 'observer', observerVisible: true, displayName: 'Quality reviewer' }) });
    vi.stubGlobal('fetch', fake.fn);
    TestBed.configureTestingModule({ imports: [HostSessionPage], providers: [provideRouter([]), provideKit({ useCase: 'quality-review' }), provideRoute({ id: 's_1' }, { observe: '1' })] });
    const fixture = TestBed.createComponent(HostSessionPage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(fake.calls[0].url).toBe('/api/kit/host/sessions/s_1/observe');
    expect(JSON.parse(String(fake.calls[0].init?.body))).toEqual({});
    expect(el.querySelector('.meeting-bar h1')?.textContent).toBe('Observing');
    expect(el.querySelector('.alert[role="status"]')?.textContent).toBe('Demo: the observer is visible to others.');
  });

  it('joins as host otherwise, and sends a signed-out host to the dashboard', async () => {
    const fake = answers({ '/join': { status: 401, error: 'host_auth', message: 'Sign in with the host code.' } });
    vi.stubGlobal('fetch', fake.fn);
    TestBed.configureTestingModule({ imports: [HostSessionPage], providers: [provideRouter([]), provideKit(), provideRoute({ id: 's_1' })] });
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(HostSessionPage);
    await settle(fixture);
    expect(fake.calls[0].url).toBe('/api/kit/host/sessions/s_1/join');
    expect(JSON.parse(String(fake.calls[0].init?.body))).toEqual({ name: 'Clinician' });
    expect(go).toHaveBeenCalledWith('/host', { replaceUrl: true });
  });
});
