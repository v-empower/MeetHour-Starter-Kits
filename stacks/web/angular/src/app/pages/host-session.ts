// The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone), or, with
// ?observe=1 on quality review kits, watches silently (Meet Hour Ghost mode; in demo mode the observer is visible).
import { Component, afterNextRender, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import type { Join } from '../../shared/types';
import { api, type ApiError } from '../api';
import { JoinProblem } from '../components/join-problem';
import { Meeting } from '../components/meeting';
import { KIT } from '../kit-context';

@Component({
  selector: 'kit-host-session',
  imports: [Meeting, JoinProblem],
  host: { style: 'display: contents' },
  template: `
    <div class="page"><div class="wrap">
      @if (problem(); as p) {
        <kit-join-problem [code]="p.code" [message]="p.message" />
      } @else if (!join()) {
        <p class="muted">Starting…</p>
      } @else {
        <div class="meeting-bar">
          <h1 style="font-size: 24px; margin: 0">{{ observing ? observer['title'] ?? 'Observing' : hostLabel + ' view' }}</h1>
          <span>@if (join()!.demo) {<span class="badge wait">Demo meeting</span>}{{ " " }}<button class="btn ghost small" (click)="back()">Back to dashboard</button></span>
        </div>
        @if (observing) {<div class="alert" role="status">{{ join()!.observerVisible ? observer['visible'] : observer['hint'] }}</div>}
        <div kit-meeting [join]="join()!" (leave)="back()"></div>
      }
    </div></div>
  `,
})
export class HostSessionPage {
  private readonly kit = inject(KIT);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly hostLabel = this.kit.useCase.hostLabel;
  protected readonly observer = this.kit.useCase.copy.observer ?? {};
  protected readonly observing = this.route.snapshot.queryParamMap.get('observe') === '1';
  private readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly join = signal<Join | null>(null);
  protected readonly problem = signal<{ code?: string; message: string } | null>(null);

  constructor() {
    afterNextRender(() => {
      const path = `/api/kit/host/sessions/${this.id}/${this.observing ? 'observe' : 'join'}`;
      api<{ join: Join }>(path, { method: 'POST', body: JSON.stringify(this.observing ? {} : { name: this.hostLabel }) })
        .then((r) => this.join.set(r.join))
        .catch((e: ApiError) => {
          if (e.status === 401) this.router.navigateByUrl('/host', { replaceUrl: true });
          else this.problem.set({ code: e.code, message: e.message });
        });
    });
  }

  protected back() { this.router.navigateByUrl('/host'); }
}
