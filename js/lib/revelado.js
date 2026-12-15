// Cálculos del temporizador de revelado. Sin DOM: se prueban con `node --test`.
//
// Tiempo final de una etapa compensada:
//   t = t_base(20 °C) × f_temp(T) × f_agot(n)
// · f_temp: curva tiempo/temperatura del fabricante (ver TEMP_MODELS).
// · f_agot: 1 + p · ⌊n / s⌋, donde n son los rollos ya revelados en ese baño,
//   p el aumento por escalón y s los rollos por escalón (CineStill: 2 % por rollo;
//   Kodak D-76 stock: 15 % cada 4 rollos por galón ≈ cada rollo por litro).

/** Temperatura de referencia de las tablas de B/N. */
export const BASE_TEMP = 20;

// Kodak, ficha de D-76 (Tri-X, tanque pequeño, stock): 18/20/21/22/24 °C → 9/8/7½/6½/5½ min.
// Se guarda como razón respecto a 20 °C y se interpola en escala logarítmica.
const KODAK_POINTS = [
  [18, 9 / 8],
  [20, 1],
  [21, 7.5 / 8],
  [22, 6.5 / 8],
  [24, 5.5 / 8],
];

// Ilford, "Processing your first black & white film": 12 min a 20 °C equivalen a
// 8½ min a 23 °C y 17 min a 16 °C. Ajuste exacto por esos dos puntos de
// ln(t/t20) = a·Δ + b·Δ²  con Δ = T − 20  →  a = −0,1030, b = −0,00398.
const ILFORD_A = -0.103003;
const ILFORD_B = -0.0039813;

export const TEMP_MODELS = {
  ilford: {
    label: 'Ilford',
    hint: 'Gráfico tiempo/temperatura de Ilford (B/N).',
    range: [16, 24],
    factor: (t) => {
      const d = t - BASE_TEMP;
      return Math.exp(ILFORD_A * d + ILFORD_B * d * d);
    },
  },
  kodak: {
    label: 'Kodak',
    hint: 'Tabla de D-76 de Kodak (B/N), interpolada.',
    range: [18, 24],
    factor: (t) => logInterp(KODAK_POINTS, t),
  },
  tabla: {
    label: 'Tabla',
    hint: 'Tabla tiempo/temperatura del propio revelador (p. ej. STANDARD).',
    range: null, // sale de los puntos de la tabla
    factor: (t, points) => (points?.length > 1 ? logInterp(points, t) : 1),
  },
  none: {
    label: 'Sin compensar',
    hint: 'Proceso a temperatura fija (C-41, E-6, stand).',
    range: null,
    factor: () => 1,
  },
};

function logInterp(points, x) {
  let i = points.findIndex(([px]) => px >= x);
  if (i === -1) i = points.length - 1; // extrapola con el último tramo
  if (i === 0) i = 1; // extrapola con el primero
  const [x0, y0] = points[i - 1];
  const [x1, y1] = points[i];
  const k = (x - x0) / (x1 - x0);
  return Math.exp(Math.log(y0) + k * (Math.log(y1) - Math.log(y0)));
}

/**
 * Factor de tiempo a la temperatura `temp` respecto a 20 °C.
 * `points` (solo modelo 'tabla'): [[°C, razón respecto a 20 °C], …].
 */
export function tempFactor(model, temp, points) {
  const m = TEMP_MODELS[model] ?? TEMP_MODELS.none;
  return Number.isFinite(temp) ? m.factor(temp, points) : 1;
}

/** Zona publicada por el fabricante: [mín, máx] en °C, o null. */
export function tempRange(model, points) {
  if (model === 'tabla') return points?.length > 1 ? [points[0][0], points[points.length - 1][0]] : null;
  return TEMP_MODELS[model]?.range ?? null;
}

/** ¿La temperatura queda fuera de la zona que publica el fabricante? */
export function tempOutOfRange(model, temp, points) {
  const r = tempRange(model, points);
  return !!r && (temp < r[0] || temp > r[1]);
}

/** Factor de agotamiento de un baño reutilizable. `reuse` = { pct, every, max } o null. */
export function exhaustionFactor(reuse, rollsDone) {
  if (!reuse || !(rollsDone > 0)) return 1;
  const every = Math.max(1, reuse.every || 1);
  return 1 + (reuse.pct / 100) * Math.floor(rollsDone / every);
}

/** ¿El baño ya pasó la capacidad indicada? */
export const bathExhausted = (reuse, rollsDone, batch = 1) =>
  !!reuse?.max && rollsDone + batch > reuse.max;

/** Redondeo a 5 s: nadie cronometra 7:13 con un tanque en la mano. */
export const round5 = (s) => Math.max(0, Math.round(s / 5) * 5);

/**
 * Plan listo para el temporizador: copia de las etapas con su tiempo final
 * y el desglose de la fórmula de cada una.
 */
export function planProcess(proc, { temp = BASE_TEMP, rollsDone = 0 } = {}) {
  const fT = tempFactor(proc.tempModel, temp, proc.tempPoints);
  const fA = exhaustionFactor(proc.reuse, rollsDone);
  return proc.stages.map((st) => {
    const comp = !!st.comp;
    const secs = comp ? round5(st.secs * fT * fA) : st.secs;
    return { ...st, baseSecs: st.secs, secs, fT: comp ? fT : 1, fA: comp ? fA : 1 };
  });
}

/** Pasos de push/pull entre el ISO nominal y el de disparo. */
export const pushStops = (boxIso, shotIso) =>
  boxIso > 0 && shotIso > 0 ? Math.round(Math.log2(shotIso / boxIso) * 3) / 3 : 0;

// ---------- Agitación y avisos ----------

/**
 * Lista de avisos de una etapa, en segundos desde que empieza.
 * agit = { initial, every, length, inv }:
 *   · initial: agitación continua al empezar (s)
 *   · every:   cada cuánto se repite (s); 0 = solo la inicial
 *   · length:  duración de cada agitación (s)
 *   · inv:     inversiones por agitación (solo informativo)
 * drain: aviso de vaciado N s antes del final (el vaciado cuenta dentro del tiempo).
 */
export function stageCues(stage) {
  const T = stage.secs;
  const cues = [];
  const a = stage.agit;
  if (a && T > 0) {
    if (a.initial > 0) cues.push({ at: 0, type: 'agit', until: Math.min(a.initial, T) });
    if (a.every > 0 && a.length > 0) {
      const lastStart = T - Math.max(stage.drain || 0, a.length);
      for (let t = a.every; t <= lastStart; t += a.every) {
        cues.push({ at: t, type: 'agit', until: Math.min(t + a.length, T) });
      }
    }
  }
  if (stage.drain > 0 && T > stage.drain) cues.push({ at: T - stage.drain, type: 'drain' });
  cues.push({ at: T, type: 'end' });
  return cues
    .sort((x, y) => x.at - y.at)
    .map((c, i) => ({ ...c, key: `${c.type}@${c.at}#${i}` }));
}

/** Estado de agitación en el segundo `t`: el aviso activo y el siguiente. */
export function agitationAt(cues, t) {
  const agits = cues.filter((c) => c.type === 'agit');
  const active = agits.find((c) => t >= c.at && t < c.until) || null;
  const next = agits.find((c) => c.at > t) || null;
  return { active, next };
}

// ---------- Formato ----------

/** 570 → "9:30"; 3600 → "60:00". */
export function fmtTime(secs) {
  const s = Math.max(0, Math.round(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "9:30" → 570 · "9" → 540 · "9,5" → 570 · "0:10" → 10. Devuelve null si no se entiende. */
export function parseTime(text) {
  const t = String(text ?? '').trim().replace(',', '.');
  let m = t.match(/^(\d{1,3}):([0-5]?\d)$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = t.match(/^\d{1,3}(\.\d+)?$/);
  if (m) return Math.round(Number(t) * 60);
  return null;
}

export const cToF = (c) => (c * 9) / 5 + 32;
export const fToC = (f) => ((f - 32) * 5) / 9;

/** Resumen de agitación en una línea: "30 s al inicio · 4 inv. en 10 s cada 1:00". */
export function agitSummary(a) {
  if (!a) return 'Sin agitación';
  const parts = [];
  if (a.initial > 0) parts.push(`${a.initial} s continua al inicio`);
  if (a.every > 0 && a.length > 0) {
    parts.push(`${a.inv ? `${a.inv} inv. en ` : ''}${a.length} s cada ${fmtTime(a.every)}`);
  }
  return parts.join(' · ') || 'Sin agitación';
}

// ---------- Procesos de partida ----------
// Son ejemplos editables. Los tiempos de revelador dependen de película, dilución y EI:
// el usuario debe poner los de su tabla (Massive Dev Chart, ficha del fabricante).

const ILFORD_AGIT = { initial: 10, every: 60, length: 10, inv: 4 };
const KODAK_AGIT = { initial: 5, every: 30, length: 5, inv: 5 };

export const PRESETS = [
  {
    id: 'ilford-hp5-ddx',
    name: 'HP5 Plus · DD-X 1+4',
    kind: 'bn',
    source: 'Ilford, “Processing your first black & white film”',
    tempModel: 'ilford',
    reuse: null,
    stages: [
      { id: 'pre', name: 'Prelavado', secs: 60, agit: { initial: 10, every: 0, length: 0, inv: 0 }, drain: 10, note: 'Opcional. Agua a la temperatura del revelador.' },
      { id: 'dev', name: 'Revelador', secs: 540, comp: true, agit: ILFORD_AGIT, drain: 10, note: 'DD-X 1+4. Golpea el tanque tras cada agitación.' },
      { id: 'stop', name: 'Paro', secs: 30, agit: { initial: 10, every: 0, length: 0, inv: 2 }, drain: 10, note: 'Ilfostop. Mínimo 10 s.' },
      { id: 'fix', name: 'Fijador', secs: 180, agit: ILFORD_AGIT, drain: 10, note: 'Rapid Fixer 1+4. No crítico si pasa de 3 min.' },
      { id: 'wash', name: 'Lavado', secs: 300, agit: null, drain: 0, note: 'Método Ilford: llena e invierte 5, 10 y 20 veces, cambiando el agua entre cada tanda.' },
      { id: 'wet', name: 'Humectante', secs: 60, agit: null, drain: 0, note: 'Ilfotol 1+200 (5 ml/l). Sin agitar: evita espuma.' },
    ],
  },
  {
    id: 'kodak-trix-d76',
    name: 'Tri-X 400 · D-76 stock',
    kind: 'bn',
    source: 'Kodak, ficha de D-76 (agitación y curva de temperatura)',
    tempModel: 'kodak',
    // Kodak sin regenerador: +15 % cada 4 rollos por galón (≈ cada rollo por litro), 16 rollos/galón.
    reuse: { pct: 15, every: 1, max: 4 },
    stages: [
      { id: 'dev', name: 'Revelador', secs: 405, comp: true, agit: KODAK_AGIT, drain: 10, note: 'Tiempo de ejemplo (6:45). Compruébalo en tu tabla.' },
      { id: 'stop', name: 'Paro', secs: 30, agit: { initial: 30, every: 0, length: 0, inv: 0 }, drain: 10, note: '' },
      { id: 'fix', name: 'Fijador', secs: 300, agit: { initial: 30, every: 30, length: 5, inv: 5 }, drain: 10, note: '' },
      { id: 'wash', name: 'Lavado', secs: 600, agit: null, drain: 0, note: 'Agua corriente.' },
      { id: 'wet', name: 'Humectante', secs: 30, agit: null, drain: 0, note: 'Photo-Flo.' },
    ],
  },
  {
    id: 'rodinal-stand',
    name: 'Rodinal 1+100 · stand 60 min',
    kind: 'bn',
    source: 'Práctica habitual de revelado en reposo',
    tempModel: 'none',
    reuse: null,
    stages: [
      { id: 'dev', name: 'Revelador', secs: 3600, comp: false, agit: { initial: 30, every: 1800, length: 10, inv: 2 }, drain: 10, note: 'Reposo: agitación al inicio y una vez a mitad.' },
      { id: 'stop', name: 'Paro', secs: 30, agit: { initial: 10, every: 0, length: 0, inv: 0 }, drain: 10, note: '' },
      { id: 'fix', name: 'Fijador', secs: 300, agit: ILFORD_AGIT, drain: 10, note: '' },
      { id: 'wash', name: 'Lavado', secs: 600, agit: null, drain: 0, note: '' },
      { id: 'wet', name: 'Humectante', secs: 60, agit: null, drain: 0, note: '' },
    ],
  },
  {
    id: 'cs41',
    name: 'C-41 · CineStill Cs41 a 39 °C',
    kind: 'c41',
    source: 'CineStill: +2 % por rollo al reutilizar el revelador',
    tempModel: 'none',
    reuse: { pct: 2, every: 1, max: null },
    stages: [
      { id: 'pre', name: 'Precalentado', secs: 60, agit: { initial: 60, every: 0, length: 0, inv: 0 }, drain: 10, note: 'Agua a 39 °C: calienta el tanque.' },
      { id: 'dev', name: 'Revelador color', secs: 210, comp: true, agit: { initial: 10, every: 30, length: 5, inv: 2 }, drain: 10, note: '39 ± 0,3 °C. Aquí la compensación es solo por agotamiento.' },
      { id: 'blix', name: 'Blix', secs: 480, agit: { initial: 10, every: 30, length: 5, inv: 2 }, drain: 10, note: '' },
      { id: 'wash', name: 'Lavado', secs: 180, agit: null, drain: 0, note: '' },
      { id: 'stab', name: 'Estabilizador', secs: 60, agit: null, drain: 0, note: 'Sin agitar.' },
    ],
  },
];

export const KIND_LABEL = { bn: 'B/N', c41: 'C-41', e6: 'E-6', otro: 'Otro' };

/** Copia profunda sencilla (los procesos son datos planos). */
export const clone = (o) => JSON.parse(JSON.stringify(o));
