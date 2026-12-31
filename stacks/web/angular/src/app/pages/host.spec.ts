import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { HostPage } from './host';
import { answers, settle, provideKit, provideRoute } from '../../testing/kit-context';

const overview = (extra: Record<string, unknown> = {}) => ({
  waiting: [{ booking: { id: 'b_1', name: 'Jordan Reyes', email: 'j@example.com', status: 'waiting', notes: '' }, session: { id: 's_1', title: 'Telehealth', startsAt: '2027-01-04T09:00:00.000Z', durationMin: 30, seatsLeft: 0, capacity: 1, status: 'scheduled' } }],
  upcoming: [{ session: { id: 's_1', title: 'Telehealth', startsAt: '2027-01-04T09:00:00.000Z', durationMin: 30, seatsLeft: 0, capacity: 1, status: 'live' }, bookings: [{ id: 'b_1', name: 'Jordan Reyes', email: 'j@example.com', status: 'waiting', notes: '', paymentStatus: 'none' }] }],
  events: [], orders: [], mode: 'demo', ...extra,
});

async function render(useCase: string, fake: ReturnType<typeof answers>, query: Record<string, string> = {}) {
  vi.stubGlobal('fetch', fake.fn);
  TestBed.configureTestingModule({ imports: [HostPage], providers: [provideRouter([]), provideKit({ useCase }), provideRoute({}, query)] });
  const fixture = TestBed.createComponent(HostPage);
  await settle(fixture);
  return fixture;
}

describe('host dashboard', () => {
  afterEach(() => { vi.unstubAllGlobals(); TestBed.resetTestingModule(); });

  it('asks for the host code (with the demo hint) and signs in', async () => {
    let signedIn = false;
    const fake = answers({ '/host/login': () => { signedIn = true; return { ok: true }; }, '/host/overview': () => (signedIn ? overview() : { status: 401, error: 'host_auth', message: 'Sign in with the host code.' }) });
    const fixture = await render('telehealth', fake);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Clinician dashboard');
    expect(el.textContent).toContain('In demo mode it is demo.');
    expect((el.querySelector('#code') as HTMLInputElement).value).toBe('demo');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(JSON.parse(String(fake.calls.find((c) => c.url.endsWith('/login'))!.init?.body))).toEqual({ code: 'demo' });
    expect([...el.querySelectorAll('.tabs button')].map((b) => b.textContent)).toEqual(["Today's visits", 'Meeting settings', 'Webhooks', 'Contacts', 'Recordings']);
    expect(el.querySelector('.page-head .badge.plan')).toBeNull(); // developer plan use cases show no badge
    expect(el.querySelector('#waiting-title')?.textContent).toContain('Patients waiting');
    expect(el.querySelector('.badge.live')?.textContent).toBe('Live');
    expect(el.textContent).not.toContain('Observe silently');
    fixture.destroy();
  });

  it('admits from the waiting list and starts a session', async () => {
    const fake = answers({ '/admit': { booking: { id: 'b_1', status: 'admitted' } }, '/host/overview': overview() });
    const fixture = await render('telehealth', fake);
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const el = fixture.nativeElement as HTMLElement;
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Admit')!.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(fake.calls.some((c) => c.url === '/api/kit/host/bookings/b_1/admit' && c.init?.method === 'POST')).toBe(true);
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Start visit')!.click();
    expect(go).toHaveBeenCalledWith('/host/session/s_1');
    fixture.destroy();
  });

  it('quality review: Observe silently opens the session as observer', async () => {
    const fixture = await render('quality-review', answers({ '/host/overview': overview() }));
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const el = fixture.nativeElement as HTMLElement;
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Observe silently')!.click();
    expect(go).toHaveBeenCalledWith('/host/session/s_1?observe=1');
    fixture.destroy();
  });

  it('use cases that sell products get an Orders tab with the orders and the Webinar plan badge', async () => {
    const orders = [{ id: 'o_1', productName: 'Linen apron', quantity: 2, amount: 6400, currency: 'USD', buyerName: 'Jo', buyerEmail: 'jo@example.com', status: 'paid', createdAt: '2027-01-04T09:00:00.000Z' }];
    const fixture = await render('live-shopping', answers({ '/host/overview': overview({ orders }) }), { tab: 'orders' });
    const el = fixture.nativeElement as HTMLElement;
    expect([...el.querySelectorAll('.tabs button')].map((b) => b.textContent)).toEqual(['Your shows', 'Orders', 'Meeting settings', 'Webhooks', 'Contacts', 'Recordings']);
    expect(el.querySelector('.tabs button[aria-selected="true"]')?.textContent).toBe('Orders');
    expect(el.querySelector('.page-head .badge.plan')?.textContent).toBe('Needs the Meet Hour Webinar plan in live mode');
    expect(el.querySelector('.row strong')?.textContent).toBe('Linen apron × 2 · $64.00');
    expect(el.querySelector('.row .muted')?.textContent).toContain('Jo · jo@example.com');
    expect(el.querySelector('.row .badge.live')?.textContent).toBe('Paid');
    fixture.destroy();
  });

  it('live mode: sessions scheduled on Meet Hour say so', async () => {
    const live = overview({ mode: 'live' });
    (live.upcoming[0].session as Record<string, unknown>)['hasMeeting'] = true;
    vi.stubGlobal('fetch', answers({ '/host/overview': live }).fn);
    TestBed.configureTestingModule({ imports: [HostPage], providers: [provideRouter([]), provideKit({ mode: 'live' }), provideRoute({})] });
    const fixture = TestBed.createComponent(HostPage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect([...el.querySelectorAll('.row .badge')].map((b) => b.textContent)).toContain('Scheduled on Meet Hour');
    fixture.destroy();
  });

  it('opens the tab from ?tab= and shows contacts', async () => {
    const fixture = await render('telehealth', answers({ '/host/overview': overview(), '/host/contacts': { contacts: [{ id: 'd1', name: 'Priya Nair', email: 'priya@example.com' }] } }), { tab: 'contacts' });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.tabs button[aria-selected="true"]')?.textContent).toBe('Contacts');
    expect(el.querySelector('.row strong')?.textContent).toBe('Priya Nair');
    fixture.destroy();
  });
});
