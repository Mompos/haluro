// Motor del temporizador de revelado. Vive fuera de la vista: sigue contando y avisando
// aunque cambies de módulo, y se guarda en localStorage para sobrevivir a una recarga.
//
// El tiempo se calcula siempre con el reloj del sistema (Date.now), nunca contando ticks:
// si el navegador frena los temporizadores en segundo plano, al volver la cuenta es exacta.
import { getRoll, kvGet, kvSet, updateRoll } from './db.js';
import { beep, vibrate } from './feedback.js';
import { stageCues } from './lib/revelado.js';
import { keepAwake } from './wakelock.js';

const KEY = 'haluro.revelar.sesion';
export const BATHS_KEY = 'revelar.banos';
const TICK_MS = 200;
/** Un aviso que llega más tarde que esto (pestaña dormida) se marca sin sonar. */
const STALE_S = 3;

let session = load();
let timer = null;
const listeners = new Set();

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

function save() {
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento: seguimos en memoria */
  }
}

function emit() {
  save();
  listeners.forEach((fn) => fn(session));
}

export const getSession = () => session;

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Segundos transcurridos en la etapa actual. */
export function elapsed(s = session, now = Date.now()) {
  if (!s) return 0;
  return s.elapsedBefore + (s.phase === 'running' ? (now - s.startedAt) / 1000 : 0);
}

export const currentStage = (s = session) => s?.stages[s.idx];

/** Avisos de la etapa, más el fin de cada agitación (pitido corto). */
export function cuesOf(stage) {
  const cues = stageCues(stage);
  const ends = cues
    .filter((c) => c.type === 'agit' && c.until < stage.secs)
    .map((c) => ({ at: c.until, type: 'agit-end', key: `agit-end@${c.until}` }));
  return [...cues, ...ends].sort((a, b) => a.at - b.at);
}

// ---------- Sonidos ----------
const seq = (n, gap, opts) => {
  for (let i = 0; i < n; i++) setTimeout(() => beep(opts), i * gap);
};
const SIGNALS = {
  agit: () => {
    seq(2, 220, { freq: 880, ms: 160 });
    vibrate([200, 100, 200]);
  },
  'agit-end': () => {
    beep({ freq: 620, ms: 120, gain: 0.18 });
    vibrate(80);
  },
  drain: () => {
    seq(3, 180, { freq: 1040, ms: 120 });
    vibrate([100, 60, 100, 60, 100]);
  },
  end: () => {
    seq(3, 450, { freq: 1320, ms: 380 });
    vibrate([500, 200, 500, 200, 500]);
  },
};

// ---------- Ciclo ----------
function tick() {
  const s = session;
  if (!s || s.phase !== 'running') return;
  const st = currentStage(s);
  const e = elapsed(s);
  let changed = false;
  for (const c of cuesOf(st)) {
    if (c.at > e || s.fired.includes(c.key)) continue;
    s.fired.push(c.key);
    changed = true;
    if (c.type === 'end' || e - c.at <= STALE_S) SIGNALS[c.type]?.();
  }
  if (e >= st.secs) {
    s.elapsedBefore = st.secs;
    s.phase = s.idx === s.stages.length - 1 ? 'finished' : 'stage-done';
    run(false);
    if (s.phase === 'finished') {
      syncAwake();
      finish();
    }
    changed = true;
  }
  if (changed) emit();
  else listeners.forEach((fn) => fn(session)); // refresco de la cuenta, sin guardar
}

function run(on) {
  clearInterval(timer);
  timer = on ? setInterval(tick, TICK_MS) : null;
}

function syncAwake() {
  keepAwake(!!session && session.phase !== 'finished');
}

// ---------- Acciones ----------

/** Crea la sesión con el plan ya calculado. La primera etapa espera a que pulses Empezar. */
export function start(plan) {
  session = {
    ...plan,
    idx: 0,
    phase: 'ready',
    startedAt: 0,
    elapsedBefore: 0,
    fired: [],
    createdAt: Date.now(),
    saved: null,
  };
  syncAwake();
  emit();
}

/** Arranca la etapa actual (al terminar de verter). */
export function begin() {
  if (!session || !['ready', 'paused'].includes(session.phase)) return;
  session.phase = 'running';
  session.startedAt = Date.now();
  run(true);
  tick();
  emit();
}

export function pause() {
  if (session?.phase !== 'running') return;
  session.elapsedBefore = elapsed();
  session.phase = 'paused';
  run(false);
  emit();
}

/** Pasa a la etapa siguiente (o la salta si aún corre). */
export function next() {
  if (!session) return;
  if (session.idx >= session.stages.length - 1) {
    session.phase = 'finished';
    run(false);
    finish();
  } else {
    session.idx += 1;
    session.phase = 'ready';
    session.elapsedBefore = 0;
    session.fired = [];
    run(false);
  }
  syncAwake();
  emit();
}

/** Corrige la cuenta de la etapa (p. ej. +15 s si empezaste tarde). */
export function adjust(deltaSecs) {
  if (!session || session.phase === 'finished') return;
  const st = currentStage();
  const e = elapsed();
  const target = Math.min(st.secs, Math.max(0, e + deltaSecs));
  session.elapsedBefore += target - e;
  // Los avisos que quedan por delante vuelven a estar pendientes.
  session.fired = session.fired.filter((k) => cuesOf(st).find((c) => c.key === k)?.at <= target);
  emit();
}

export function stop() {
  session = null;
  run(false);
  syncAwake();
  emit();
}

// ---------- Al terminar: rollo activo y contador del baño ----------
async function finish() {
  const s = session;
  if (!s || s.saved) return;
  const dev = s.stages.find((x) => x.comp) || s.stages[0];
  s.saved = { roll: false, bath: false };
  try {
    if (s.rollId != null && (await getRoll(s.rollId))) {
      await updateRoll(s.rollId, {
        status: 'revelado',
        dev: {
          process: s.processName,
          developer: dev.name,
          secs: dev.secs,
          temp: s.temp,
          rollsBefore: s.reuse ? s.rollsBefore : null,
          at: Date.now(),
        },
      });
      s.saved.roll = true;
    }
    if (s.reuse) {
      const baths = (await kvGet(BATHS_KEY, {})) || {};
      const prev = baths[s.processId] || { rolls: 0, since: Date.now() };
      baths[s.processId] = { ...prev, rolls: s.rollsBefore + s.batch };
      await kvSet(BATHS_KEY, baths);
      s.saved.bath = true;
    }
  } catch {
    /* sin IndexedDB: el temporizador funciona igual */
  }
  if (session === s) emit();
}

// Al cargar la app: si había una etapa corriendo, retoma la cuenta (y avisa lo pendiente).
if (session?.phase === 'running') run(true);
syncAwake();
