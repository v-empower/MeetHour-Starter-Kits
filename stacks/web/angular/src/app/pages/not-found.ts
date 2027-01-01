// Unknown page (answered with HTTP 404, see app.routes.server.ts).
import { Component } from '@angular/core';

@Component({
  selector: 'kit-not-found',
  host: { style: 'display: contents' },
  template: `
    <div class="page"><div class="wrap">
      <div class="card" style="max-width: 560px">
        <h1 style="font-size: 28px">This page could not be found</h1>
        <p class="muted">The link may be old or mistyped.</p>
        <a class="btn" href="/">Back to home</a>
      </div>
    </div></div>
  `,
})
export class NotFoundPage {}
