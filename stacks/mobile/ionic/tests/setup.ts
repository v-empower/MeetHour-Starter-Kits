// Vitest set-up: Ionic React in jsdom (its components render as custom elements with their children in the page, so
// the tests read the texts and attributes the screens put there) and the browser APIs jsdom lacks.
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { setupIonicReact } from '@ionic/react';

setupIonicReact({ mode: 'ios' });

if (!window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

afterEach(() => cleanup());
