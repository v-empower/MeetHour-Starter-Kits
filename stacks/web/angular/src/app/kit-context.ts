// The kit context every page reads (theme, use case, texts, mode ...). The server works it out per request
// (src/server/page.ts) and hands it over in the page (TransferState), so the browser renders exactly what the server did.
import { InjectionToken, makeStateKey } from '@angular/core';
import type { KitContext } from '../shared/types';

export const KIT = new InjectionToken<KitContext>('KIT');
export const KIT_STATE = makeStateKey<KitContext>('kit');
