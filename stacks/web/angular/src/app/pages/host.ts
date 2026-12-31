// Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host (moderator),
// observe silently (quality review), add sessions (classes, webinars), and see Meeting settings, webhooks, contacts,
// recordings and orders (use cases that sell products).
import { Component, DestroyRef, afterNextRender, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { fillWith, formatMoney, formatTime, type Vars } from '../../shared/fill';
import { api, type ApiError } from '../api';
import { KIT } from '../kit-context';
import { MeetingSettings } from './meeting-settings';

interface Booking { id: string; name: string; email: string; status: string; notes: string; paymentStatus?: string }
interface Session { id: string; title: string; startsAt: string; durationMin: number; seatsLeft: number; capacity: number; status: string; hasMeeting?: boolean }
interface Order { id: string; productName: string; quantity: number; amount: number; currency: string; buyerName: string; buyerEmail: string; status: string; createdAt: string }
interface Overview {
  waiting: { booking: Booking; session: Session }[]; upcoming: { session: Session; bookings: Booking[] }[];
  events: { id: string; type: string; meetingId: string; receivedAt: string }[]; orders?: Order[]; mode: string;
}

type Tab = 'today' | 'orders' | 'settings' | 'webhooks' | 'contacts' | 'recordings';
const TAB_NAMES: Record<Tab, string> = { today: '', orders: 'Orders', settings: 'Meeting settings', webhooks: 'Webhooks', contacts: 'Contacts', recordings: 'Recordings' };

@Component({
  selector: 'kit-host',
  imports: [MeetingSettings],
  host: { style: 'display: contents' },
  template: `
    <div class="page"><div class="wrap">
      @if (signedIn() === null) {
        <p class="muted">Loading…</p>
      } @else if (!signedIn()) {
        <form class="card" (submit)="login($event)" style="max-width: 440px">
          <h1 style="font-size: 28px">{{ title }}</h1>
          <p class="muted">Enter the host code (<code>HOST_ACCESS_CODE</code> in <code>.env</code>).@if (hint) { In demo mode it is <code>{{ hint }}</code>.}</p>
          @if (error()) {<div class="alert error" role="alert">{{ error() }}</div>}
          <div class="field"><label for="code">Host code</label><input class="input" id="code" name="code" type="password" autocomplete="current-password" [value]="hint ?? ''" required></div>
          <button class="btn" type="submit">Sign in</button>
        </form>
      } @else if (!data()) {
        <p class="muted">Loading…</p>
      } @else {
        <div class="page-head">
          <div><h1>{{ title }}</h1>@if (planBadge) {<span class="badge plan">{{ planBadge }}</span>}<p class="muted" style="margin: 6px 0 0">{{ data()!.mode === 'demo' ? 'Demo mode: sample data and 10-minute test meetings.' : 'Live: meetings on your Meet Hour account.' }}</p></div>
          <button class="btn ghost small" (click)="logout()">Sign out</button>
        </div>
        @if (error()) {<div class="alert error" role="alert">{{ error() }}</div>}
        @if (note()) {<div class="alert" role="status">{{ note() }}</div>}
        <div class="tabs" role="tablist">
          @for (t of tabs; track t) {
            <button role="tab" [attr.aria-selected]="tab() === t" (click)="setTab(t)">{{ t === 'today' ? f(copy['upcoming']) : t === 'orders' ? f(shop['orders'] ?? tabNames.orders) : tabNames[t] }}</button>
          }
        </div>

        @if (tab() === 'today') {
          <div class="layout-2">
            <div class="list">
              @if (admit || data()!.waiting.length) {
                <section class="card" aria-labelledby="waiting-title">
                  <h2 id="waiting-title" style="font-size: 20px">{{ f(copy['waiting']) }} <span class="badge wait">{{ data()!.waiting.length }}</span></h2>
                  @if (data()!.waiting.length === 0) {
                    <p class="muted">Nobody is waiting.</p>
                  } @else {
                    <div class="list">
                      @for (w of data()!.waiting; track w.booking.id) {
                        <div class="row">
                          <span class="who"><strong>{{ w.booking.name }}</strong><span class="muted">{{ w.session.title }} · {{ when(w.session.startsAt) }}</span></span>
                          <span style="display: flex; gap: 8px; flex-wrap: wrap">
                            <button class="btn small" (click)="act(admitPath(w.booking.id))">{{ f(copy['admit']) }}</button>
                            <button class="btn ghost small" (click)="open(w.session.id)">{{ f(copy['join']) }}</button>
                          </span>
                        </div>
                      }
                    </div>
                  }
                </section>
              }
              <section class="card" aria-labelledby="upcoming-title">
                <h2 id="upcoming-title" style="font-size: 20px">{{ f(copy['upcoming']) }}</h2>
                @if (data()!.upcoming.length === 0) {
                  <p class="muted">{{ f(copy['empty']) }}</p>
                } @else {
                  <div class="list">
                    @for (item of data()!.upcoming; track item.session.id) {
                      <div class="row">
                        <span class="who"><strong>{{ item.session.title }}</strong>
                          <span class="muted">{{ when(item.session.startsAt) }} · {{ item.session.durationMin }} min · {{ people(item.bookings) }}</span></span>
                        <span style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">
                          @if (item.session.status === 'live') {<span class="badge live">Live</span>}
                          @if (data()!.mode === 'live' && item.session.hasMeeting) {<span class="badge">{{ f(scheduledLabel) }}</span>}
                          <button class="btn small" (click)="open(item.session.id)">{{ f(copy['join']) }}</button>
                          @if (observer) {<button class="btn ghost small" (click)="observe(item.session.id)">{{ f(observerCopy['button'] ?? 'Observe silently') }}</button>}
                        </span>
                      </div>
                    }
                  </div>
                }
              </section>
            </div>
            @if (canAdd) {
              <form class="card" (submit)="addSession($event)" aria-labelledby="add-title">
                <h2 id="add-title" style="font-size: 20px">New {{ vars['noun'] }}</h2>
                <div class="field"><label for="title">Title</label><input class="input" id="title" name="title" required maxlength="120"></div>
                <div class="field"><label for="startsAt">Starts</label><input class="input" id="startsAt" name="startsAt" type="datetime-local" required></div>
                <div class="field"><label for="durationMin">Length (minutes)</label><input class="input" id="durationMin" name="durationMin" type="number" min="5" max="480" [value]="session.durationMin"></div>
                <div class="field"><label for="capacity">Seats</label><input class="input" id="capacity" name="capacity" type="number" min="1" [value]="session.capacity"></div>
                <button class="btn" type="submit">Add {{ vars['noun'] }}</button>
              </form>
            } @else {
              <aside class="card"><h2 style="font-size: 20px">Share your booking page</h2><p class="muted">{{ guestLabel }}s book on <a href="/book">/book</a>. You see them here as soon as they book{{ admit ? ' or check in' : '' }}.</p></aside>
            }
          </div>
        }

        @if (tab() === 'orders') {
          <section class="card">
            <h2 style="font-size: 20px">{{ f(shop['orders'] ?? 'Orders') }}</h2>
            @if (!data()!.orders?.length) {
              <p class="muted">{{ f(shop['empty'] ?? 'No orders yet.') }}</p>
            } @else {
              <div class="list">
                @for (o of data()!.orders; track o.id) {
                  <div class="row">
                    <span class="who"><strong>{{ o.productName }}{{ o.quantity > 1 ? ' × ' + o.quantity : '' }} · {{ money(o.amount, o.currency) }}</strong><span class="muted">{{ o.buyerName }} · {{ o.buyerEmail }} · {{ when(o.createdAt) }}</span></span>
                    <span [class]="o.status === 'paid' ? 'badge live' : 'badge wait'">{{ o.status === 'paid' ? f(pay['paid'] ?? 'Paid') : f(pay['unpaid'] ?? 'Not paid yet') }}</span>
                  </div>
                }
              </div>
            }
          </section>
        }

        @if (tab() === 'settings') {<kit-meeting-settings [colors]="colors" />}

        @if (tab() === 'webhooks') {
          <section class="card">
            <div class="cta-row"><h2 style="font-size: 20px; margin: 0">Webhook events</h2>
              <button class="btn small" (click)="webhookTest()">Send a test webhook</button></div>
            <p class="muted" style="margin-top: 10px">Point Meet Hour (Developers › Webhooks) at <code>/api/webhooks/meethour</code> on your public URL. Each event's signature is checked with <code>MEETHOUR_WEBHOOK_SECRET</code>.</p>
            @if (data()!.events.length === 0) {
              <p class="muted">No events yet.</p>
            } @else {
              <div class="list">
                @for (ev of data()!.events; track ev.id) {
                  <div class="row"><span class="who"><strong class="mono">{{ ev.type }}</strong><span class="muted">{{ ev.meetingId || '—' }}</span></span><span class="muted">{{ when(ev.receivedAt) }}</span></div>
                }
              </div>
            }
          </section>
        }

        @if (tab() === 'contacts' || tab() === 'recordings') {
          <section class="card">
            <h2 style="font-size: 20px">{{ tab() === 'contacts' ? 'Contacts' : 'Recordings' }}</h2>
            @if (list() === null) {
              <p class="muted">Loading…</p>
            } @else if (list()!.length === 0) {
              <p class="muted">{{ tab() === 'recordings' ? (live ? 'No recordings yet.' : 'Recordings of your meetings show here when you use your own account (recording is on Pro plans and up).') : 'No contacts yet.' }}</p>
            } @else {
              <div class="list">
                @for (item of list(); track $index) {
                  <div class="row"><span class="who"><strong>{{ item.name }}</strong><span class="muted">{{ item.email ?? item.date ?? '' }}</span></span>@if (item.duration) {<span class="muted">{{ item.duration }}</span>}</div>
                }
              </div>
            }
          </section>
        }

      }
    </div></div>
  `,
})
export class HostPage {
  private readonly kit = inject(KIT);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly u = this.kit.useCase;
  protected readonly copy = this.u.copy.host;
  protected readonly shop = this.u.copy.shop ?? {};
  protected readonly pay = this.u.copy.pay ?? {};
  protected readonly observerCopy = this.u.copy.observer ?? {};
  protected readonly vars = this.kit.vars;
  protected readonly title = fillWith(this.u.copy.host['title'], this.kit.vars);
  protected readonly flow = this.u.flow;
  protected readonly admit = this.u.admit;
  protected readonly hint = this.kit.hostCodeHint;
  protected readonly guestLabel = this.u.guestLabel;
  protected readonly session = this.u.session;
  protected readonly live = this.kit.mode === 'live';
  protected readonly observer = Boolean(this.u.observer);
  protected readonly colors = { primary: this.kit.theme.colors.primary, dark: this.kit.theme.colors.dark, accent: this.kit.theme.colors.accent };
  protected readonly canAdd = this.flow === 'group' || this.flow === 'webinar';
  protected readonly tabs: Tab[] = ['today', ...(this.kit.payments?.mode === 'products' ? ['orders' as Tab] : []), 'settings', 'webhooks', 'contacts', 'recordings'];
  protected readonly tabNames = TAB_NAMES;
  /** Use cases that need the Meet Hour Webinar plan in live mode say so. */
  protected readonly planBadge = this.u.plan === 'webinar' ? this.u.copy.plan?.['webinar'] ?? null : null;
  /** Live mode schedules on Meet Hour at once: sessions with a meeting say so. */
  protected readonly scheduledLabel = this.u.copy.demo?.['scheduled'] ?? 'Scheduled on Meet Hour';
  protected readonly money = formatMoney;

  protected readonly signedIn = signal<boolean | null>(null);
  protected readonly data = signal<Overview | null>(null);
  protected readonly tab = signal<Tab>(this.initialTab());
  protected readonly list = signal<any[] | null>(null);
  protected readonly error = signal('');
  protected readonly note = signal('');
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    afterNextRender(() => this.load());
    this.destroyRef.onDestroy(() => this.stopPolling());
  }

  private initialTab(): Tab {
    const t = this.route.snapshot.queryParamMap.get('tab') as Tab | null;
    return t && t in TAB_NAMES && (t !== 'orders' || this.kit.payments?.mode === 'products') ? t : 'today';
  }

  protected f(text: string | undefined, extra: Vars = {}) { return fillWith(text, { ...this.vars, ...extra }); }
  protected when(iso: string) { return formatTime(iso, this.kit.timezone); }
  protected admitPath(id: string) { return `/api/kit/host/bookings/${id}/admit`; }
  protected people(bookings: Booking[]) {
    if (!bookings.length) return `No ${this.guestLabel.toLowerCase()}s yet`;
    return bookings.map((b) => b.name + (b.paymentStatus === 'unpaid' ? ` (${this.f(this.pay['unpaid'] ?? 'not paid')})` : '')).join(', ');
  }

  private async load() {
    try {
      this.data.set(await api<Overview>('/api/kit/host/overview'));
      if (!this.signedIn()) {
        this.signedIn.set(true);
        this.startPolling();
        this.loadList();
      }
    } catch (e) {
      if ((e as ApiError).status === 401) {
        this.signedIn.set(false);
        this.stopPolling();
      } else this.error.set((e as Error).message);
    }
  }

  private startPolling() {
    this.stopPolling();
    this.timer = setInterval(() => this.load(), 5000);
  }

  private stopPolling() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  protected setTab(t: Tab) {
    this.tab.set(t);
    this.loadList();
  }

  private loadList() {
    this.list.set(null);
    const t = this.tab();
    if (this.signedIn() && (t === 'contacts' || t === 'recordings')) {
      api<any>(`/api/kit/host/${t}`).then((r) => { if (this.tab() === t) this.list.set(r[t]); }).catch((e) => this.error.set(e.message));
    }
  }

  protected async login(e: Event) {
    e.preventDefault();
    this.error.set('');
    try {
      await api('/api/kit/host/login', { method: 'POST', body: JSON.stringify({ code: new FormData(e.target as HTMLFormElement).get('code') }) });
      await this.load();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async act(path: string) {
    this.error.set('');
    try {
      await api(path, { method: 'POST' });
      await this.load();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  protected async logout() {
    this.error.set('');
    try {
      await api('/api/kit/host/logout', { method: 'POST' });
      this.signedIn.set(false);
      this.data.set(null);
      this.stopPolling();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  protected async webhookTest() {
    this.error.set('');
    try {
      await api('/api/kit/host/webhook-test', { method: 'POST' });
      this.note.set('Test webhook received and its signature checked.');
      await this.load();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  protected open(sessionId: string) { this.router.navigateByUrl(`/host/session/${sessionId}`); }
  protected observe(sessionId: string) { this.router.navigateByUrl(`/host/session/${sessionId}?observe=1`); }

  protected async addSession(e: Event) {
    e.preventDefault();
    const formEl = e.target as HTMLFormElement;
    const form = new FormData(formEl);
    const local = String(form.get('startsAt') ?? '');
    this.error.set('');
    try {
      await api('/api/kit/host/sessions', { method: 'POST', body: JSON.stringify({
        title: form.get('title'), startsAt: local ? new Date(local).toISOString() : '', durationMin: Number(form.get('durationMin')), capacity: Number(form.get('capacity')),
      }) });
      await this.load();
    } catch (err) {
      this.error.set((err as Error).message);
    }
    formEl.reset();
  }
}
