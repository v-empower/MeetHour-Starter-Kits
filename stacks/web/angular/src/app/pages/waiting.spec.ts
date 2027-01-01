import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { WaitingPage } from './waiting';
import { answers, settle, provideKit, provideRoute } from '../../testing/kit-context';

const session = { title: 'Telehealth', startsAt: '2027-01-04T09:00:00.000Z', durationMin: 30, status: 'scheduled' };

describe('waiting room', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('admit flow: checks the guest in, then opens the meeting once admitted', async () => {
    let status = 'booked';
    const fake = answers({
      '/checkin': () => { status = 'waiting'; return { booking: { id: 'b_1', status } }; },
      '/api/kit/bookings/b_1': () => ({ booking: { id: 'b_1', name: 'Jordan Reyes', status, paymentStatus: 'none' }, session }),
    });
    vi.stubGlobal('fetch', fake.fn);
    TestBed.configureTestingModule({ imports: [WaitingPage], providers: [provideRouter([]), provideKit(), provideRoute({ id: 'b_1' }, { t: 'tok' })] });
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(WaitingPage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Patient waiting room');
    expect(el.querySelector('.kv')?.textContent).toContain('Jordan Reyes');
    expect(el.querySelector('section.card .pay-test')?.textContent).toContain('Demo mode: no Meet Hour account is connected'); // copy.demo.booked
    expect(fake.calls[0].init?.headers).toMatchObject({ 'X-Booking-Token': 'tok' });
    el.querySelector<HTMLButtonElement>('section.card .btn')!.click();
    await settle(fixture);
    expect(el.querySelector('.pulse')).toBeTruthy();
    expect(el.querySelector('.badge.wait')?.textContent).toBe('Patient waiting room');
    status = 'admitted';
    await (fixture.componentInstance as any).refresh();
    expect(go).toHaveBeenCalledWith('/visit/b_1?t=tok');
    fixture.destroy();
  });

  it('paid bookings: shows the payment step with the test payment note and pays', async () => {
    let paymentStatus = 'unpaid';
    const fake = answers({
      '/pay': () => { paymentStatus = 'paid'; return { booking: { id: 'b_2', paymentStatus } }; },
      '/api/kit/bookings/b_2': () => ({ booking: { id: 'b_2', name: 'Lena', status: 'booked', paymentStatus, amount: 2500, currency: 'USD' }, session: { ...session, title: 'Yoga' } }),
    });
    vi.stubGlobal('fetch', fake.fn);
    TestBed.configureTestingModule({ imports: [WaitingPage], providers: [provideRouter([]), provideKit({ useCase: 'paid-sessions' }), provideRoute({ id: 'b_2' }, { t: 'tok2' })] });
    const fixture = TestBed.createComponent(WaitingPage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('section.card h1')?.textContent).toBe('Your seat is saved');
    expect(el.querySelector('.pay .pay-amount')?.textContent).toBe('Payment$25.00');
    expect(el.querySelector('.pay .pay-test')?.textContent).toBe('Test payment: no money is taken.');
    const button = el.querySelector<HTMLButtonElement>('.pay .btn')!;
    expect(button.textContent?.trim()).toBe('Pay $25.00');
    expect(el.querySelector('.kv .badge.wait')?.textContent).toBe('Not paid yet');
    button.click();
    await settle(fixture);
    expect(fake.calls.some((c) => c.url === '/api/kit/bookings/b_2/pay' && c.init?.method === 'POST')).toBe(true);
    expect(el.querySelector('.pay')).toBeNull();
    expect(el.querySelector('section.card .btn')?.textContent).toBe('Join now');
    expect(el.querySelector('.kv .badge.live')?.textContent).toBe('Paid');
    fixture.destroy();
  });
});
