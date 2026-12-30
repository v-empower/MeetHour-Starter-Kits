// Screen helpers.
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';

/**
 * Run `task` now and then every `ms` while the screen is in front and the app is active (no polling in the
 * background or from screens further down the stack). A slow answer never overlaps the next round.
 */
export function usePolling(task: () => Promise<unknown> | void, ms: number, enabled = true) {
  const latest = useRef(task);
  latest.current = task;
  const running = useRef(false);

  const tick = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      await latest.current();
    } finally {
      running.current = false;
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (!enabled) return undefined;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer) return;
      tick();
      timer = setInterval(tick, ms);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    if (AppState.currentState === 'active' || AppState.currentState === 'unknown') start();
    const sub = AppState.addEventListener('change', (state) => (state === 'active' ? start() : stop()));
    return () => {
      stop();
      sub.remove();
    };
  }, [enabled, ms, tick]));
}

/** False once the component has unmounted: guards state updates after an await. */
export function useMounted() {
  const mounted = useRef(true);
  useEffect(() => () => {
    mounted.current = false;
  }, []);
  return mounted;
}
