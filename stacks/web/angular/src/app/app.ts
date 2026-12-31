// Page frame: header with the brand and links, footer with credits; the pages render in <main>.
import { Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { fillWith } from '../shared/fill';
import { Icon } from './components/icon';
import { ThemeToggle } from './components/theme-toggle';
import { KIT } from './kit-context';

@Component({
  selector: 'kit-root',
  imports: [RouterOutlet, RouterLink, Icon, ThemeToggle],
  host: { style: 'display: contents' },
  template: `
    <a class="skip" href="#main">Skip to content</a>
    <header class="header">
      <div class="wrap">
        <a routerLink="/" class="brand" [attr.aria-label]="kit.appName + ', home'">
          <span class="brand-mark">@if (kit.theme.logo) {<img [src]="kit.theme.logo" alt="">} @else {<span kit-icon [name]="kit.theme.icon" [size]="20"></span>}</span>
          <span class="brand-name">{{ kit.appName }}</span>
        </a>
        <nav class="nav" aria-label="Main">
          <a routerLink="/" fragment="how" class="hide-sm">How it works</a>
          @if (bookLink) {<a routerLink="/book">{{ bookLabel }}</a>}
          <a routerLink="/host">{{ kit.useCase.hostLabel }}</a>
          <button kit-theme-toggle></button>
        </nav>
      </div>
    </header>
    <main id="main"><router-outlet /></main>
    <footer class="footer">
      <div class="wrap">
        <span>© {{ kit.year }} {{ kit.appName }}{{ kit.mode === 'demo' ? ' · Demo mode' : '' }}</span>
        @if (kit.useCase.whiteLabel) {
          <span>Photo: Unsplash</span>
        } @else {
          <span>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>
        }
      </div>
    </footer>
  `,
})
export class App {
  protected readonly kit = inject(KIT);
  private readonly u = this.kit.useCase;
  protected readonly bookLink = this.u.pages.includes('book') || this.u.flow === 'queue';
  protected readonly bookLabel = fillWith(this.u.flow === 'queue' ? this.u.copy.cta : this.u.copy.book['title'], this.kit.vars);
}
