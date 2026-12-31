// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
import { Component, afterNextRender, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { fillWith, formatTime, type Vars } from '../../shared/fill';
import { api, rememberBooking } from '../api';
import { KIT } from '../kit-context';

interface Slot { startsAt: string; available: boolean }
interface Session { id: string; title: string; startsAt: string; durationMin: number; seatsLeft: number; status: string }

function nextDays(count: number) {
  const out: Date[] = [];
  const d = new Date();
  while (out.length < count) {
    if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

@Component({
  selector: 'kit-book',
  host: { style: 'display: contents' },
  template: `
    <div class="page"><div class="wrap">
      <div class="page-head"><div><h1>{{ f(u.flow === 'queue' ? u.copy.cta : copy['title']) }}</h1><p class="muted" style="margin: 8px 0 0">{{ f(copy['intro']) }}</p></div></div>
      <form [class.layout-2]="hasPicker" (submit)="submit($event)" novalidate>
        @if (flow === 'one_to_one') {
          <section class="card" aria-labelledby="slots-title">
            <h2 id="slots-title" style="font-size: 20px">{{ f(copy['slots']) }}</h2>
            <div class="days" role="group" aria-label="Day">
              @for (d of days; track ymd(d)) {
                <button type="button" class="day" [attr.aria-pressed]="day() === ymd(d)" (click)="pickDay(d)">
                  <small>{{ weekday(d) }}</small>{{ dayLabel(d) }}
                </button>
              }
            </div>
            @if (slots() === null) {
              <p class="muted">Loading…</p>
            } @else if (slots()!.length === 0) {
              <p class="muted">{{ f(copy['noSlots']) }}</p>
            } @else {
              <div class="slots" role="group" aria-label="Time">
                @for (s of slots(); track s.startsAt) {
                  <button type="button" class="slot" [disabled]="!s.available" [attr.aria-pressed]="pick() === s.startsAt" (click)="pick.set(s.startsAt)">{{ slotTime(s.startsAt) }}</button>
                }
              </div>
            }
            <p class="muted" style="margin-top: 12px; font-size: 14px">Times in {{ timezone }}.</p>
          </section>
        } @else if (flow === 'group' || flow === 'webinar') {
          <section class="card" aria-labelledby="sessions-title">
            <h2 id="sessions-title" style="font-size: 20px">{{ f('' + vars['nounPlural']) }}</h2>
            @if (sessions() === null) {
              <p class="muted">Loading…</p>
            } @else if (sessions()!.length === 0) {
              <p class="muted">Nothing scheduled yet.</p>
            } @else {
              <div class="list" role="group">
                @for (s of sessions(); track s.id) {
                  <button type="button" class="row session-pick" [style]="{ 'text-align': 'left', font: 'inherit', color: 'inherit', cursor: s.seatsLeft ? 'pointer' : 'not-allowed' }"
                    [attr.aria-pressed]="pick() === s.id" [disabled]="!s.seatsLeft" (click)="pick.set(s.id)">
                    <span class="who"><strong>{{ s.title }}</strong><span class="muted">{{ when(s.startsAt) }} · {{ s.durationMin }} min</span></span>
                    <span class="badge">{{ s.seatsLeft ? f(copy['seats'] ?? '{count} seats left', { count: s.seatsLeft }) : f(copy['full'] ?? 'Full') }}</span>
                  </button>
                }
              </div>
            }
          </section>
        }
        <section class="card" aria-label="Your details" [style.max-width]="hasPicker ? null : '560px'">
          @if (error()) {<div class="alert error" role="alert">{{ error() }}</div>}
          <div class="field"><label for="name">{{ f(copy['name']) }}</label><input class="input" id="name" name="name" autocomplete="name" required maxlength="60"></div>
          <div class="field"><label for="email">{{ f(copy['email']) }}</label><input class="input" id="email" name="email" type="email" autocomplete="email" [attr.required]="flow !== 'queue' ? '' : null"></div>
          @if (copy['notes']) {<div class="field"><label for="notes">{{ f(copy['notes']) }}</label><textarea class="input" id="notes" name="notes" maxlength="500"></textarea></div>}
          <button class="btn" type="submit" [disabled]="busy()" style="width: 100%">{{ busy() ? 'Please wait…' : f(copy['submit']) }}</button>
        </section>
      </form>
    </div></div>
  `,
})
export class BookPage {
  private readonly kit = inject(KIT);
  private readonly router = inject(Router);
  protected readonly u = this.kit.useCase;
  protected readonly flow = this.u.flow;
  protected readonly copy = this.u.copy.book;
  protected readonly vars = this.kit.vars;
  protected readonly timezone = this.kit.timezone;
  protected readonly hasPicker = this.flow === 'one_to_one' || this.flow === 'group' || this.flow === 'webinar';
  protected readonly days = nextDays(7);
  protected readonly ymd = ymd;
  protected readonly day = signal(ymd(this.days[0]));
  protected readonly slots = signal<Slot[] | null>(null);
  protected readonly sessions = signal<Session[] | null>(null);
  protected readonly pick = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  constructor() {
    afterNextRender(() => this.load());
  }

  protected f(text: string | undefined, extra: Vars = {}) { return fillWith(text, { ...this.vars, ...extra }); }
  protected weekday(d: Date) { return d.toLocaleDateString(undefined, { weekday: 'short' }); }
  protected dayLabel(d: Date) { return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
  protected when(iso: string) { return formatTime(iso, this.timezone); }
  protected slotTime(iso: string) { return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: this.timezone }).format(new Date(iso)); }

  protected pickDay(d: Date) {
    this.day.set(ymd(d));
    this.pick.set('');
    this.load();
  }

  private load() {
    if (this.flow === 'one_to_one') {
      this.slots.set(null);
      api<{ slots: Slot[] }>(`/api/kit/slots?date=${this.day()}`).then((r) => this.slots.set(r.slots)).catch((e) => this.error.set(e.message));
    } else if (this.flow === 'group' || this.flow === 'webinar') {
      api<{ sessions: Session[] }>('/api/kit/sessions').then((r) => {
        this.sessions.set(r.sessions);
        this.pick.set(r.sessions.find((s) => s.seatsLeft > 0)?.id ?? '');
      }).catch((e) => this.error.set(e.message));
    }
  }

  protected async submit(e: Event) {
    e.preventDefault();
    this.error.set('');
    const form = new FormData(e.target as HTMLFormElement);
    const body: Record<string, string> = { name: String(form.get('name') ?? ''), email: String(form.get('email') ?? ''), notes: String(form.get('notes') ?? '') };
    if (this.flow === 'one_to_one') body['startsAt'] = this.pick();
    if (this.flow === 'group' || this.flow === 'webinar') body['sessionId'] = this.pick();
    if (this.flow !== 'queue' && !this.pick()) return this.error.set(this.flow === 'one_to_one' ? 'Please pick a time.' : 'Please pick a session.');
    this.busy.set(true);
    try {
      const r = await api<{ booking: { id: string }; guestToken: string }>('/api/kit/bookings', { method: 'POST', body: JSON.stringify(body) });
      rememberBooking(r.booking.id, r.guestToken);
      await this.router.navigateByUrl(`/visit/${r.booking.id}/waiting?t=${encodeURIComponent(r.guestToken)}`);
    } catch (err) {
      this.error.set((err as Error).message);
      this.busy.set(false);
    }
  }
}
