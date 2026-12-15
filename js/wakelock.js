// Mantiene la pantalla encendida (Screen Wake Lock API) mientras corre un temporizador o se mide.
import { settings } from './store.js';

let lock = null;
let wanted = false;

async function acquire() {
  if (!wanted || !settings.get().keepAwake || !('wakeLock' in navigator)) return;
  try {
    lock = await navigator.wakeLock.request('screen');
  } catch {
    /* denegado o pestaña oculta */
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') acquire();
});

export function keepAwake(on) {
  wanted = on;
  if (on) acquire();
  else {
    lock?.release();
    lock = null;
  }
}
