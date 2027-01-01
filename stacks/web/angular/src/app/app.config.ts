import { APP_BASE_HREF } from '@angular/common';
import { ApplicationConfig, TransferState, inject, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { TitleStrategy, provideRouter, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { KIT, KIT_STATE } from './kit-context';
import { KitTitleStrategy } from './title';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' })),
    provideClientHydration(withEventReplay()),
    // No <base> tag (fragment links like "#main" stay on the page); the app lives at the site root.
    { provide: APP_BASE_HREF, useValue: '/' },
    // In the browser the kit context comes with the page; the server provides it in app.config.server.ts.
    { provide: KIT, useFactory: () => inject(TransferState).get(KIT_STATE, null) },
    { provide: TitleStrategy, useClass: KitTitleStrategy },
  ],
};
