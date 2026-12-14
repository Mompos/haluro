import { useEffect } from 'react';
import { useSettings } from '../state/settings';

/**
 * Mantiene la pantalla encendida mientras `active` sea true (temporizador corriendo, medición).
 * Screen Wake Lock API; si el navegador no la tiene, no hace nada.
 */
export function useWakeLock(active: boolean) {
  const enabled = useSettings((s) => s.keepAwake);
  useEffect(() => {
    if (!active || !enabled || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        lock = await navigator.wakeLock.request('screen');
      } catch {
        /* denegado o pestaña oculta */
      }
      if (cancelled) void lock?.release();
    };
    const onVisible = () => document.visibilityState === 'visible' && void acquire();
    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release();
    };
  }, [active, enabled]);
}
