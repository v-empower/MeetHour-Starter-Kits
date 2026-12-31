// The payment step of a paid booking (paid sessions, marketplace): test payments mark it paid at once; with Stripe the
// guest goes to Stripe Checkout and comes back to the waiting room, which shows it paid.
import { Component, computed, input, output, signal } from '@angular/core';
import { fillWith, formatMoney } from '../../shared/fill';
import { api } from '../api';

@Component({
  selector: 'kit-payment',
  host: { style: 'display: contents' },
  template: `
    <div class="pay" aria-live="polite">
      <div class="pay-amount"><span class="muted">{{ f(copy()['title']) }}</span><strong>{{ money() }}</strong></div>
      <p class="muted" style="margin: 0 0 14px">{{ f(copy()['required']) }}</p>
      <button class="btn" (click)="pay()" [disabled]="busy()">{{ busy() && provider() === 'stripe' ? f(copy()['redirect']) : f(copy()['button'], { amount: money() }) }}</button>
      @if (provider() === 'test') {<p class="pay-test">{{ f(copy()['test']) }}</p>}
      @if (error()) {<div class="alert error" role="alert" style="margin-top: 12px">{{ error() }}</div>}
    </div>
  `,
})
export class Payment {
  readonly bookingId = input.required<string>();
  readonly token = input.required<string>();
  readonly amount = input.required<number>();
  readonly currency = input.required<string>();
  readonly provider = input.required<'stripe' | 'test'>();
  readonly copy = input.required<Record<string, string>>();
  readonly paid = output<void>();
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly money = computed(() => formatMoney(this.amount(), this.currency()));

  protected f(text: string | undefined, vars: Record<string, string> = {}) { return fillWith(text, vars); }

  protected async pay() {
    this.busy.set(true);
    this.error.set('');
    try {
      const r = await api<{ checkoutUrl?: string }>(`/api/kit/bookings/${this.bookingId()}/pay`, {
        method: 'POST', headers: { 'X-Booking-Token': this.token() }, body: JSON.stringify({ returnUrl: window.location.href }),
      });
      if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
      else this.paid.emit();
    } catch (e) {
      this.error.set((e as Error).message);
      this.busy.set(false);
    }
  }
}
