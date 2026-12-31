import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { BookPage } from './book';
import { answers, settle, provideKit } from '../../testing/kit-context';

describe('booking page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('one-to-one: shows the days and free times, and asks for a time before booking', async () => {
    const fake = answers({ '/api/kit/slots': { date: '2027-01-04', timezone: 'UTC', slots: [{ startsAt: '2027-01-04T09:00:00.000Z', available: true }, { startsAt: '2027-01-04T09:30:00.000Z', available: false }] } });
    vi.stubGlobal('fetch', fake.fn);
    TestBed.configureTestingModule({ imports: [BookPage], providers: [provideRouter([]), provideKit()] });
    const fixture = TestBed.createComponent(BookPage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Book a video visit');
    expect(el.querySelectorAll('.day')).toHaveLength(7);
    expect(el.querySelector('.day')?.getAttribute('aria-pressed')).toBe('true');
    const slots = el.querySelectorAll<HTMLButtonElement>('.slot');
    expect(slots).toHaveLength(2);
    expect(slots[1].disabled).toBe(true);
    expect(el.querySelector('form')?.classList.contains('layout-2')).toBe(true);
    expect(el.textContent).toContain('Times in UTC.');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(el.querySelector('.alert.error')?.textContent).toBe('Please pick a time.');
    slots[0].click();
    await settle(fixture);
    expect(slots[0].getAttribute('aria-pressed')).toBe('true');
  });

  it('group: lists the timetable with seats and books the picked session', async () => {
    const fake = answers({
      '/api/kit/sessions': { sessions: [{ id: 's_1', title: 'Algebra', startsAt: '2027-01-04T09:00:00.000Z', durationMin: 45, seatsLeft: 3, status: 'scheduled' }, { id: 's_2', title: 'Full class', startsAt: '2027-01-05T09:00:00.000Z', durationMin: 45, seatsLeft: 0, status: 'scheduled' }] },
      '/api/kit/bookings': { status: 201, booking: { id: 'b_9' }, guestToken: 'tok' },
    });
    vi.stubGlobal('fetch', fake.fn);
    TestBed.configureTestingModule({ imports: [BookPage], providers: [provideRouter([]), provideKit({ useCase: 'classroom', theme: 'education' })] });
    const router = TestBed.inject(Router);
    const go = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(BookPage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const rows = el.querySelectorAll<HTMLButtonElement>('.session-pick');
    expect(rows).toHaveLength(2);
    expect(rows[0].getAttribute('aria-pressed')).toBe('true');
    expect(rows[0].querySelector('.badge')?.textContent).toBe('3 seats left');
    expect(rows[1].disabled).toBe(true);
    (el.querySelector('#name') as HTMLInputElement).value = 'Lena Fischer';
    (el.querySelector('#email') as HTMLInputElement).value = 'lena@example.com';
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    const post = fake.calls.find((c) => c.url === '/api/kit/bookings')!;
    expect(JSON.parse(String(post.init?.body))).toEqual({ name: 'Lena Fischer', email: 'lena@example.com', notes: '', sessionId: 's_1' });
    expect(go).toHaveBeenCalledWith('/visit/b_9/waiting?t=tok');
    expect(localStorage.getItem('kit-booking-b_9')).toBe('tok');
  });

  it('queue: only the details, e-mail optional', async () => {
    vi.stubGlobal('fetch', answers({}).fn);
    TestBed.configureTestingModule({ imports: [BookPage], providers: [provideRouter([]), provideKit({ useCase: 'support' })] });
    const fixture = TestBed.createComponent(BookPage);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Talk to us now');
    expect(el.querySelector('.slots, .session-pick')).toBeNull();
    expect(el.querySelector('#email')?.hasAttribute('required')).toBe(false);
    expect((el.querySelector('section.card') as HTMLElement).style.maxWidth).toBe('560px');
  });
});
