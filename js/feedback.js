// Avisos táctiles y sonoros comunes (temporizador, agitación, exposímetro). Respetan los Ajustes.
import { settings } from './store.js';

let ctx = null;

export const canVibrate = () => typeof navigator.vibrate === 'function';

export function vibrate(pattern) {
  if (!settings.get().vibration || !canVibrate()) return false;
  return navigator.vibrate(pattern);
}

/** Pitido senoidal corto, generado con Web Audio (no hay archivos de sonido). */
export function beep({ freq = 880, ms = 180, gain = 0.25 } = {}) {
  if (!settings.get().sound) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx ??= new AC();
  if (ctx.state === 'suspended') ctx.resume();
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  const t = ctx.currentTime;
  osc.frequency.value = freq;
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + ms / 1000 + 0.02);
}
