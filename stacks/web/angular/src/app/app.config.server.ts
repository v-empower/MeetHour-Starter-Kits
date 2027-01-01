import { DOCUMENT } from '@angular/common';
import { ApplicationConfig, REQUEST_CONTEXT, TransferState, inject, mergeApplicationConfig, provideAppInitializer } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { pageRequestContext, type PageRequestContext } from '../server/page';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';
import { KIT, KIT_STATE } from './kit-context';

/** What src/server.ts passes for this request (worked out here when Angular renders without one, as at build time). */
function context(): PageRequestContext {
  return (inject(REQUEST_CONTEXT, { optional: true }) as PageRequestContext | null) ?? pageRequestContext();
}

const serverConfig: ApplicationConfig = {
  providers: [
    provideServerRendering(withRoutes(serverRoutes)),
    { provide: KIT, useFactory: () => context().kit },
    // The page head: theme colours (light, dark with the system setting, the switch's data-scheme over both) and the
    // meta description; the kit context goes into the page for the browser.
    provideAppInitializer(() => {
      const { kit, head } = context();
      inject(TransferState).set(KIT_STATE, kit);
      const doc = inject(DOCUMENT);
      const style = doc.createElement('style');
      style.textContent = head.css;
      doc.head.appendChild(style);
      inject(Meta).updateTag({ name: 'description', content: head.description });
    }),
  ],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
