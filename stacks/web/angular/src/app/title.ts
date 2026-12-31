// Page titles: "<page> · <app name>", and the app name alone on the home page.
import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { KIT } from './kit-context';

@Injectable({ providedIn: 'root' })
export class KitTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly kit = inject(KIT);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const page = this.buildTitle(snapshot);
    this.title.setTitle(page ? `${page} · ${this.kit.appName}` : this.kit.appName);
  }
}
