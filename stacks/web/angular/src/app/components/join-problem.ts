// Why the meeting could not open, and what to do about it.
import { Component, input } from '@angular/core';

@Component({
  selector: 'kit-join-problem',
  host: { style: 'display: contents' },
  template: `
    <div class="card" role="alert" style="max-width: 680px">
      <h1 style="font-size: 26px">{{ demo() ? 'Demo meetings are not available right now' : code() === 'too_early' ? 'It is a little early' : code() === 'plan_required' ? 'This needs another Meet Hour plan' : 'The meeting could not open' }}</h1>
      <p class="muted">{{ message() }}</p>
      @if (demo()) {
        <p class="muted">Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in <code>.env</code> (Meet Hour dashboard › Developers) and restart the app. Everything else in this kit works the same.</p>
      }
      <a class="btn ghost" href="/">Back to home</a>
    </div>
  `,
})
export class JoinProblem {
  readonly code = input<string | undefined>();
  readonly message = input.required<string>();
  protected demo() { return this.code() === 'demo_unavailable'; }
}
