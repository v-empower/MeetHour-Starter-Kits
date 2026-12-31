// Moving between screens with Ionic's router (page transitions, the Android back button, the iOS swipe back).
import { useMemo } from 'react';
import { useIonRouter } from '@ionic/react';

export interface Nav {
  /** A new screen on top. */
  push: (path: string) => void;
  /** This screen replaced by another (no way back to it). */
  replace: (path: string) => void;
  /** Back to home or the dashboard: a fresh stack with that screen at its root. */
  backTo: (path: '/' | '/host') => void;
}

export function useNav(): Nav {
  const router = useIonRouter();
  return useMemo(() => ({
    push: (path: string) => router.push(path, 'forward', 'push'),
    replace: (path: string) => router.push(path, 'forward', 'replace'),
    backTo: (path: '/' | '/host') => router.push(path, 'root', 'replace'),
  }), [router]);
}
