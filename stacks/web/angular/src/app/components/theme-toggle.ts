// Light / dark switch. The choice is kept on this device; with none, the system setting decides.
import { Component, afterNextRender, computed, signal } from '@angular/core';

@Component({
  selector: 'button[kit-theme-toggle]',
  template: '<span aria-hidden="true">{{ scheme() === "dark" ? "☀" : "☾" }}</span>',
  host: { type: 'button', class: 'icon-btn', '(click)': 'toggle()', '[attr.aria-label]': 'label()', '[attr.title]': 'label()' },
})
export class ThemeToggle {
  protected readonly scheme = signal<'light' | 'dark' | null>(null);
  protected readonly label = computed(() => (this.scheme() === 'dark' ? 'Use light mode' : 'Use dark mode'));

  constructor() {
    afterNextRender(() => {
      let saved: string | null = null;
      try { saved = localStorage.getItem('kit-scheme'); } catch { /* private mode */ }
      this.scheme.set(saved === 'light' || saved === 'dark' ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    });
  }

  protected toggle() {
    const next = this.scheme() === 'dark' ? 'light' : 'dark';
    this.scheme.set(next);
    try { localStorage.setItem('kit-scheme', next); } catch { /* private mode */ }
    document.documentElement.dataset['scheme'] = next;
  }
}
