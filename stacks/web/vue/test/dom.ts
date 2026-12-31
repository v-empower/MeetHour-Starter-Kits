// A browser-like DOM (happy-dom) for the component tests, set up inside the test run (import this module first) rather
// than as a separate vitest environment, whose worker can take too long to start on a slow CI machine. Node's own fetch,
// Request and Response stay in place.
import { Window } from 'happy-dom';

const win = new Window({ url: 'http://localhost:5173/' });
const fromDom = new Set(['window', 'document', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage', 'matchMedia', 'getComputedStyle',
  'requestAnimationFrame', 'cancelAnimationFrame', 'Event', 'EventTarget', 'CustomEvent', 'UIEvent', 'MouseEvent', 'KeyboardEvent', 'FocusEvent', 'InputEvent',
  'SubmitEvent', 'FormData', 'DOMParser', 'MutationObserver']);
const g = globalThis as Record<string, unknown>;
for (const key of Object.getOwnPropertyNames(win)) {
  if (!fromDom.has(key) && key in g) continue;
  const value = (win as unknown as Record<string, unknown>)[key];
  Object.defineProperty(g, key, { value: key === 'window' ? win : value, configurable: true, writable: true });
}
