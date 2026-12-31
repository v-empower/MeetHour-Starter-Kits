// The native parts the app uses, through Capacitor's official plugins:
//  - the meeting: the person's meeting link in the in-app browser (@capacitor/browser: SFSafariViewController on iOS,
//    Chrome Custom Tabs on Android), where the Meet Hour web conference runs and asks for the camera and microphone;
//  - Stripe Checkout: the system browser (@capacitor/app-launcher), then the app asks again when it is back in front;
//  - back in front (@capacitor/app), the status bar colour (@capacitor/status-bar).
// In a desktop browser (npm run dev) the same calls fall back to window.open and the page's visibility.
import { App } from '@capacitor/app';
import { AppLauncher } from '@capacitor/app-launcher';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

export type Platform = 'ios' | 'android' | 'web';
export const platform = (): Platform => {
  const p = Capacitor.getPlatform();
  return p === 'ios' || p === 'android' ? p : 'web';
};
export const isNative = () => Capacitor.isNativePlatform();

/** Open the meeting link in the in-app browser (full screen, the theme's colour in the toolbar on Android). */
export async function openMeeting(link: string, toolbarColor?: string): Promise<void> {
  await Browser.open({ url: link, presentationStyle: 'fullscreen', ...(toolbarColor ? { toolbarColor } : {}) });
}

/** Close the in-app browser (Leave). */
export async function closeMeeting(): Promise<void> {
  try {
    await Browser.close();
  } catch {
    /* already closed (Android closes Custom Tabs itself) */
  }
}

/** Call `fn` when the person closes the in-app browser (Done on iOS, back or ✕ on Android). */
export function onMeetingClosed(fn: () => void): () => void {
  if (!isNative()) return () => undefined;
  const handle = Browser.addListener('browserFinished', fn);
  return () => {
    handle.then((h) => h.remove()).catch(() => undefined);
  };
}

/** Stripe Checkout and other outside pages: the system browser (Safari, Chrome). */
export async function openSystemBrowser(url: string): Promise<void> {
  if (isNative()) {
    await AppLauncher.openUrl({ url });
    return;
  }
  window.open(url, '_blank', 'noopener');
}

/** Call `fn` whenever the app comes back to the front, and `onAway` when it leaves it. */
export function onAppState(fn: () => void, onAway?: () => void): () => void {
  if (!isNative()) {
    const handler = () => (document.visibilityState === 'visible' ? fn() : onAway?.());
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }
  const handle = App.addListener('appStateChange', (state) => (state.isActive ? fn() : onAway?.()));
  return () => {
    handle.then((h) => h.remove()).catch(() => undefined);
  };
}

/** Light status bar text on dark screens, dark text on light ones. */
export async function statusBarFor(scheme: 'light' | 'dark', background: string): Promise<void> {
  if (!isNative()) return;
  try {
    await StatusBar.setStyle({ style: scheme === 'dark' ? Style.Dark : Style.Light });
    if (platform() === 'android') await StatusBar.setBackgroundColor({ color: background });
  } catch {
    /* not every Android version lets apps colour the status bar */
  }
}
