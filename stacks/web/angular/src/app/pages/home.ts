// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action,
// the theme's two feature sections and "How it works".
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { fillWith } from '../../shared/fill';
import { Icon } from '../components/icon';
import { Shop } from '../components/shop';
import { KIT } from '../kit-context';

@Component({
  selector: 'kit-home',
  imports: [RouterLink, Icon, Shop],
  host: { style: 'display: contents' },
  template: `
    <section class="hero" [style.background-image]="'url(/' + t.photo + ')'">
      <div class="wrap">
        @if (kit.mode === 'demo') {<span class="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span>}
        <div class="kicker">{{ t.texts.title }}</div>
        <h1>{{ t.texts.text1 }}</h1>
        <p>{{ t.texts.text2 }}</p>
        <div class="actions">
          <a class="btn" [routerLink]="cta">{{ f(u.copy.cta) }} →</a>
          <a class="btn secondary" href="#how">How it works</a>
        </div>
      </div>
    </section>

    @if (shop) {
      <section class="section" id="shop"><div class="wrap"><kit-shop [icon]="u.key === 'fundraising' ? 'heart' : 'shopping-bag'" /></div></section>
    }

    <section class="section surface">
      <div class="wrap">
        <h2>{{ t.texts.features_title }}</h2>
        <p class="lead">{{ t.texts.features_text }}</p>
        <div class="grid3">
          @for (item of t.texts.features; track item[0]; let i = $index) {
            <article class="card">
              <span class="ico"><span kit-icon [name]="t.featureIcons[i] ?? 'check'"></span></span>
              <h3>{{ item[0] }}</h3>
              <p class="muted">{{ item[1] }}</p>
            </article>
          }
        </div>
      </div>
    </section>

    <section class="section" id="how">
      <div class="wrap">
        <h2>How it works</h2>
        <p class="lead">{{ u.summary }}</p>
        <div class="grid3">
          @for (step of u.copy.steps; track step[0]; let i = $index) {
            <article class="card">
              <span class="step-no">{{ i + 1 }}</span>
              <h3>{{ f(step[0]) }}</h3>
              <p class="muted">{{ f(step[1]) }}</p>
            </article>
          }
        </div>
      </div>
    </section>

    <section class="section band">
      <div class="wrap">
        <h2>{{ t.texts.video_title }}</h2>
        <p class="lead">{{ t.texts.video_text }}</p>
        <div class="grid3">
          @for (item of t.texts.videofeatures; track item[0]; let i = $index) {
            <article class="card">
              <span class="ico"><span kit-icon [name]="t.videoFeatureIcons[i] ?? 'video'"></span></span>
              <h3>{{ item[0] }}</h3>
              <p>{{ item[1] }}</p>
            </article>
          }
        </div>
        <div class="cta-row" style="margin-top: 32px">
          <p style="margin: 0">{{ t.summary }}</p>
          <a class="btn" [routerLink]="cta">{{ f(u.copy.cta) }}</a>
        </div>
      </div>
    </section>
  `,
})
export class HomePage {
  protected readonly kit = inject(KIT);
  protected readonly t = this.kit.theme;
  protected readonly u = this.kit.useCase;
  /** Use cases that sell products (live shopping, fundraising) show the shop under the banner. */
  protected readonly shop = this.kit.payments?.mode === 'products';
  protected readonly cta = this.u.flow === 'queue' || this.u.pages.includes('book') ? '/book' : '/host';
  protected f(text: string | undefined) { return fillWith(text, this.kit.vars); }
}
