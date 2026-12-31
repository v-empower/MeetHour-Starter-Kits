// Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons). The server
// puts the icons the theme uses in the kit context (src/server/page.ts), so the browser needs no icon library.
import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { KIT } from '../kit-context';

@Component({
  selector: 'span[kit-icon]',
  template: '',
  host: { style: 'display:inline-flex;line-height:0', '[innerHTML]': 'svg()' },
})
export class Icon {
  readonly name = input.required<string>();
  readonly size = input(22);
  private readonly icons = inject(KIT).icons;
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly svg = computed(() => {
    const key = this.icons[this.name()] ? this.name() : 'circle';
    const s = this.size();
    // The SVG bodies come from the feather-icons package on the server (trusted, never user input).
    return this.sanitizer.bypassSecurityTrustHtml(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-${key}" aria-hidden="true" focusable="false">${this.icons[key] ?? ''}</svg>`);
  });
}
