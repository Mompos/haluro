import { useSettings } from '../state/settings';

/** Avisos táctiles y sonoros comunes (temporizador, agitación, exposímetro). Respetan los Ajustes. */

let ctx: AudioContext | null = null;

export function vibrate(pattern: number | number[]) {
  if (!useSettings.getState().vibration) return false;
  return typeof navigator.vibrate === 'function' ? navigator.vibrate(pattern) : false;
}

/** Pitido senoidal corto, generado (no hay archivos de audio que descargar). */
export function beep({ freq = 880, ms = 180, gain = 0.25 } = {}) {
  if (!useSettings.getState().sound) return;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx ??= new AC();
  if (ctx.state === 'suspended') void ctx.resume();
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.frequency.value = freq;
  const t = ctx.currentTime;
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + ms / 1000 + 0.02);
}

export const canVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
