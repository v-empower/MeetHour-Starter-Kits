// The guest's video visit: asks the kit API for the join (the booking token proves who they are) and embeds the
// meeting. Not admitted or not paid yet: back to the waiting room. Use cases that sell show the shop under the meeting.
import { Component, afterNextRender, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { fillWith } from '../../shared/fill';
import type { Join } from '../../shared/types';
import { api, bookingToken, type ApiError } from '../api';
import { JoinProblem } from '../components/join-problem';
import { Meeting } from '../components/meeting';
import { Shop } from '../components/shop';
import { KIT } from '../kit-context';

@Component({
  selector: 'kit-visit',
  imports: [Meeting, JoinProblem, Shop],
  host: { style: 'display: contents' },
  template: `
    <div class="page"><div class="wrap">
      @if (ended()) {
        <div class="card" style="max-width: 560px"><h1 style="font-size: 28px">{{ f(copy['ended']) }}</h1><a class="btn" href="/">Back to home</a></div>
      } @else if (problem(); as p) {
        <kit-join-problem [code]="p.code" [message]="p.message" />
      } @else if (!join()) {
        <p class="muted">Getting your {{ vars['noun'] }} ready…</p>
      } @else {
        <div class="meeting-bar">
          <h1 style="font-size: 24px; margin: 0">{{ f(copy['title']) }}</h1>
          <span>@if (join()!.demo) {<span class="badge wait">Demo meeting · ends {{ endsAt() }}</span>}{{ " " }}<button class="btn ghost small" (click)="ended.set(true)">{{ f(copy['leave']) }}</button></span>
        </div>
        <div kit-meeting [join]="join()!" (leave)="ended.set(true)"></div>
        @if (shop) {<div style="margin-top: 24px"><kit-shop compact [name]="join()!.displayName" [icon]="shopIcon" /></div>}
      }
    </div></div>
  `,
})
export class VisitPage {
  private readonly kit = inject(KIT);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly copy = this.kit.useCase.copy.visit;
  protected readonly vars = this.kit.vars;
  protected readonly shop = this.kit.payments?.mode === 'products';
  protected readonly shopIcon = this.kit.useCase.key === 'fundraising' ? 'heart' : 'shopping-bag';
  private readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly join = signal<Join | null>(null);
  protected readonly problem = signal<{ code?: string; message: string } | null>(null);
  protected readonly ended = signal(false);

  constructor() {
    afterNextRender(() => {
      const token = bookingToken(this.id, this.route.snapshot.queryParamMap.get('t'));
      api<{ join: Join }>(`/api/kit/bookings/${this.id}/join`, { method: 'POST', headers: { 'X-Booking-Token': token } })
        .then((r) => this.join.set(r.join))
        .catch((e: ApiError) => {
          if (e.code === 'not_admitted' || e.code === 'payment_required') this.router.navigateByUrl(`/visit/${this.id}/waiting?t=${encodeURIComponent(token)}`, { replaceUrl: true });
          else this.problem.set({ code: e.code, message: e.message });
        });
    });
  }

  protected f(text: string | undefined) { return fillWith(text, this.vars); }
  protected endsAt() { return new Date(this.join()?.expiresAt ?? '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
}
