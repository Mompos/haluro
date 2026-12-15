// Recordatorios de luz (hora dorada, hora azul, amanecer, atardecer) para Sol.
// Mientras Haluro está abierto (en cualquier módulo) programa el próximo aviso y lo da con
// notificación, sonido y vibración. Con la app cerrada el navegador no puede despertar a una PWA
// sin servidor: para eso se exportan los eventos a un calendario (.ics con alarma).
import { beep, vibrate } from './feedback.js';
import { addDays, clock, dayInfo, dayStart, H, isoDate } from './lib/sol.js';

export const AVISOS_KEY = 'haluro.sol.avisos';
const UI_KEY = 'haluro.sol.ui';

/** Tipos de aviso: qué cruce de altura los dispara y cuándo termina la fase (para el calendario). */
export const KINDS = {
  blueAM: { label: 'Hora azul de la mañana', h: H.civil, up: true, endH: H.blue },
  goldenAM: { label: 'Hora dorada de la mañana', h: H.blue, up: true, endH: H.golden },
  rise: { label: 'Amanecer', h: H.horizon, up: true },
  goldenPM: { label: 'Hora dorada de la tarde', h: H.golden, up: false, endH: H.blue },
  set: { label: 'Atardecer', h: H.horizon, up: false },
  bluePM: { label: 'Hora azul de la tarde', h: H.blue, up: false, endH: H.civil },
};

export const DEFAULT_AVISOS = {
  on: false,
  before: 20, // minutos de antelación
  kinds: { blueAM: false, goldenAM: true, rise: false, goldenPM: true, set: false, bluePM: true },
};

const read = (key, def) => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v ? { ...def, ...v, ...(def.kinds ? { kinds: { ...def.kinds, ...v.kinds } } : {}) } : { ...def };
  } catch {
    return { ...def };
  }
};

export const readAvisos = () => read(AVISOS_KEY, DEFAULT_AVISOS);
export function writeAvisos(cfg) {
  try {
    localStorage.setItem(AVISOS_KEY, JSON.stringify(cfg));
  } catch {
    /* sin almacenamiento */
  }
  schedule();
}

/** Eventos activados entre [from, from + n días), en orden. */
export function upcoming(cfg, loc, tz, from, nDays = 2) {
  const out = [];
  let iso = isoDate(from, tz);
  for (let i = 0; i < nDays + 1; i++, iso = addDays(iso, 1)) {
    const start = dayStart(iso, tz);
    const d = dayInfo(start, dayStart(addDays(iso, 1), tz), loc.lat, loc.lon);
    for (const [k, def] of Object.entries(KINDS)) {
      if (!cfg.kinds[k]) continue;
      const e = d.events.find((x) => x.h === def.h && x.up === def.up);
      if (!e) continue;
      const end = def.endH != null ? d.events.find((x) => x.h === def.endH && x.up === def.up && x.ms > e.ms) : null;
      out.push({ kind: k, label: def.label, ms: e.ms, end: end?.ms ?? null });
    }
  }
  return out.filter((e) => e.ms >= from).sort((a, b) => a.ms - b.ms);
}

let timer = 0;
let next = null;
const listeners = new Set();
export const onNext = (fn) => (listeners.add(fn), fn(next), () => listeners.delete(fn));

/** Programa el próximo aviso. Se llama al arrancar y cada vez que cambian los ajustes. */
export function schedule() {
  clearTimeout(timer);
  next = null;
  const cfg = readAvisos();
  const ui = read(UI_KEY, { loc: null, tz: 'auto' });
  if (cfg.on && ui.loc) {
    const now = Date.now();
    const list = upcoming(cfg, ui.loc, ui.tz, now - 60000).filter((e) => e.ms - cfg.before * 60000 > now - 30000);
    next = list[0] ? { ...list[0], at: list[0].ms - cfg.before * 60000, tz: ui.tz } : null;
    if (next) {
      // Los temporizadores largos se recalculan por tramos (el reloj del sistema puede saltar).
      const wait = Math.max(0, Math.min(next.at - now, 30 * 60000));
      timer = setTimeout(() => (Date.now() >= next.at - 1000 ? fire(next) : schedule()), wait);
    }
  }
  listeners.forEach((fn) => fn(next));
}

async function fire(ev) {
  const cfg = readAvisos();
  const mins = Math.max(0, Math.round((ev.ms - Date.now()) / 60000));
  const title = mins > 0 ? `${ev.label} en ${mins} min` : ev.label;
  const body = `${clock(ev.ms, ev.tz)}${ev.end ? ` a ${clock(ev.end, ev.tz)}` : ''} · Haluro`;
  vibrate([200, 100, 200, 100, 400]);
  beep({ freq: 660, ms: 250 });
  if (cfg.on && 'Notification' in window && Notification.permission === 'granted') {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) await reg.showNotification(title, { body, tag: `haluro-${ev.kind}`, icon: './icons/icon-192.png' });
      else new Notification(title, { body });
    } catch {
      /* sin notificaciones */
    }
  }
  window.dispatchEvent(new CustomEvent('haluro:aviso', { detail: { title, body } }));
  setTimeout(schedule, 90000);
}

/** Calendario .ics (RFC 5545) con una alarma por evento: suena aunque Haluro esté cerrado. */
export function buildICS(events, before, place) {
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Haluro//Sol//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of events) {
    const end = e.end ?? e.ms + 10 * 60000;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.kind}-${Math.round(e.ms / 60000)}@haluro`,
      `DTSTAMP:${stamp(Date.now())}`,
      `DTSTART:${stamp(e.ms)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${e.label}`,
      `LOCATION:${place}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${e.label}`,
      `TRIGGER:-PT${before}M`,
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/** Arranque desde app.js. */
export function startAvisos() {
  schedule();
  window.addEventListener('storage', (e) => (e.key === AVISOS_KEY || e.key === UI_KEY) && schedule());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && schedule());
}
