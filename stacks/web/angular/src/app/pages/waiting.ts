// Waiting room: shows the booking, takes the payment (paid bookings), checks the guest in, and opens the meeting when
// the host admits them (use cases with admit) or when it is time to join (the rest).
import { Component, DestroyRef, afterNextRender, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { fillWith, formatTime } from '../../shared/fill';
import { api, bookingToken } from '../api';
import { Payment } from '../components/payment';
import { KIT } from '../kit-context';

interface Data {
  booking: { id: string; name: string; status: string; paymentStatus?: string; amount?: number; currency?: string };
  session: { title: string; startsAt: string; durationMin: number; status: string };
}

@Component({
  selector: 'kit-waiting',
  imports: [Payment],
  host: { style: 'display: contents' },
  template: `
    <div class="page"><div class="wrap">
      @if (error() && !data()) {
        <div class="alert error" role="alert">{{ error() }}</div>
      } @else if (!data()) {
        <p class="muted">Loading…</p>
      } @else {
        <div class="layout-2">
          <section class="card" aria-live="polite">
            @if (unpaid() && payments) {
              <h1 style="font-size: 30px">{{ f(copy['done']) }}</h1>
              <kit-payment [bookingId]="id" [token]="token" [amount]="data()!.booking.amount ?? payments.price ?? 0" [currency]="data()!.booking.currency ?? payments.currency"
                [provider]="payments.provider" [copy]="payCopy" (paid)="refresh()" />
            } @else if (admit) {
              <h1 style="font-size: 30px">{{ f(copy['title']) }}</h1>
              @if (waiting()) {<div class="pulse" aria-hidden="true"></div>}
              <p class="muted">{{ waiting() ? f(copy['text']) : f(copy['doneText']) }}</p>
              @if (!waiting()) {
                <button class="btn" (click)="checkin()">{{ f(copy['checkin']) }}</button>
              } @else {
                <span class="badge wait">{{ f(copy['title']) }}</span>
              }
            } @else {
              <h1 style="font-size: 30px">{{ f(copy['done']) }}</h1>
              <p class="muted">{{ f(copy['doneText']) }}</p>
              <button class="btn" (click)="go()">{{ f(copy['checkin']) }}</button>
            }
            @if (demoNote) {<p class="pay-test" style="margin-top: 16px">{{ demoNote }}</p>}
            @if (error()) {<div class="alert error" role="alert" style="margin-top: 14px">{{ error() }}</div>}
          </section>
          <aside class="card">
            <h2 style="font-size: 20px">{{ data()!.session.title }}</h2>
            <div class="kv">
              <span class="muted">When</span><span>{{ when(data()!.session.startsAt) }}</span>
              <span class="muted">Length</span><span>{{ data()!.session.durationMin }} min</span>
              <span class="muted">Name</span><span>{{ data()!.booking.name }}</span>
              @if (data()!.booking.paymentStatus && data()!.booking.paymentStatus !== 'none') {
                <span class="muted">{{ f(payCopy['title']) }}</span><span><span [class]="unpaid() ? 'badge wait' : 'badge live'">{{ unpaid() ? f(payCopy['unpaid']) : f(payCopy['paid']) }}</span></span>
              }
            </div>
            @if (tips.length) {<ul class="tips" style="margin-top: 16px">@for (t of tips; track t) {<li>{{ t }}</li>}</ul>}
            <p class="muted" style="font-size: 14px">Keep this link to come back: it is your private {{ vars['noun'] }} link.</p>
          </aside>
        </div>
      }
    </div></div>
  `,
})
export class WaitingPage {
  private readonly kit = inject(KIT);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly u = this.kit.useCase;
  protected readonly admit = this.u.admit;
  protected readonly copy: Record<string, any> = { ...this.u.copy.waiting, done: this.u.copy.book['done'], doneText: this.u.copy.book['doneText'] };
  protected readonly payments = this.kit.payments;
  protected readonly payCopy = this.u.copy.pay ?? {};
  /** Demo mode schedules nothing ahead: the room is made at the first join (copy.demo.booked says so). */
  protected readonly demoNote = this.kit.mode === 'demo' ? this.u.copy.demo?.['booked'] ?? null : null;
  protected readonly vars = this.kit.vars;
  protected readonly tips: string[] = this.u.copy.waiting.tips ?? [];
  protected readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  protected token = '';
  protected readonly data = signal<Data | null>(null);
  protected readonly error = signal('');

  constructor() {
    afterNextRender(() => {
      this.token = bookingToken(this.id, this.route.snapshot.queryParamMap.get('t'));
      this.refresh();
      const timer = setInterval(() => this.refresh(), 4000);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    });
  }

  protected waiting() { return this.data()?.booking.status === 'waiting'; }
  protected unpaid() { return this.data()?.booking.paymentStatus === 'unpaid'; }
  protected when(iso: string) { return formatTime(iso, this.kit.timezone); }
  protected f(text: string | undefined) {
    const d = this.data();
    return fillWith(text, { ...this.vars, time: d ? formatTime(d.session.startsAt, this.kit.timezone) : '', title: d?.session.title ?? '' });
  }

  private headers() { return { 'X-Booking-Token': this.token }; }

  protected go() {
    this.router.navigateByUrl(`/visit/${this.id}?t=${encodeURIComponent(this.token)}`);
  }

  protected async refresh() {
    try {
      const d = await api<Data>(`/api/kit/bookings/${this.id}`, { headers: this.headers() });
      this.data.set(d);
      if (this.admit && d.booking.paymentStatus !== 'unpaid' && ['admitted', 'joined'].includes(d.booking.status)) this.go();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  protected async checkin() {
    await api(`/api/kit/bookings/${this.id}/checkin`, { method: 'POST', headers: this.headers() }).catch((e) => this.error.set(e.message));
    this.refresh();
  }
}
