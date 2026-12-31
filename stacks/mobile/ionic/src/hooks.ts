// Screen helpers.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useIonViewDidLeave, useIonViewWillEnter } from '@ionic/react';
import { onAppState } from './lib/native';

/**
 * True while this screen is the one in front. Ionic keeps the screens below in the stack mounted (for the back
 * transition), so polling and refreshing follow this instead of mounting.
 */
export function useInFront(): boolean {
  const [inStack, setInStack] = useState(true);
  const [appActive, setAppActive] = useState(true);
  useIonViewWillEnter(() => setInStack(true));
  useIonViewDidLeave(() => setInStack(false));
  useEffect(() => onAppState(() => setAppActive(true), () => setAppActive(false)), []);
  return inStack && appActive;
}

/** Run `task` now and then every `ms` while the screen is in front (a slow answer never overlaps the next round). */
export function usePolling(task: () => Promise<unknown> | void, ms: number, enabled = true) {
  const latest = useRef(task);
  latest.current = task;
  const running = useRef(false);
  const inFront = useInFront();

  const tick = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      await latest.current();
    } finally {
      running.current = false;
    }
  }, []);

  useEffect(() => {
    if (!enabled || !inFront) return undefined;
    tick();
    const timer = setInterval(tick, ms);
    return () => clearInterval(timer);
  }, [enabled, inFront, ms, tick]);
}

/** False once the component has unmounted: guards state updates after an await. */
export function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
