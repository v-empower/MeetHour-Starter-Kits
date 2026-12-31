// What a screen gets from the window (src/app.ts): the address's parameters, navigation, and timers and listeners that
// stop by themselves when the screen goes away.
export interface ScreenContext {
  params: Record<string, string>;
  query: Record<string, string>;
  go(path: string): void;
  replace(path: string): void;
  /** False once the screen has gone (guards drawing after an await). */
  alive(): boolean;
  onDispose(fn: () => void): void;
  /** Run now and every `ms` while the screen is shown and the window is not hidden; a slow answer never overlaps. Returns stop(). */
  poll(fn: () => Promise<void> | void, ms: number): () => void;
  /** The window came back to the front (after Stripe Checkout in the browser, for example). */
  onFocus(fn: () => void): void;
  /** Meeting screens use the whole window (no header and footer). */
  meeting(on: boolean): void;
}

export type Screen = (view: HTMLElement, ctx: ScreenContext) => void;
