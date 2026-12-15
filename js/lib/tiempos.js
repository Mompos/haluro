// Tabla de tiempos de revelado (data/tiempos.json): búsqueda y conversión en proceso.
// Fuentes: The Massive Dev Chart (Digitaltruth, digitaltruth.com) para D-76 y Rodinal,
// y la tabla del fabricante del revelador STANDARD (1+9, 20–24 °C).
//
// Fila: { f: película, d: revelador, dl: dilución, ei: EI (texto, p. ej. "400" o "50(25)"),
//         t: [35 mm, 120, placa] en minutos como texto ("9.5", "9-10" o null), c: °C,
//         tt?: minutos a 20/21/22/23/24 °C (STANDARD), n?: nota }
import { BASE_TEMP, clone, tempFactor } from './revelado.js';

export const DATA_URL = './data/tiempos.json';

const strip = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** "9.5" → {secs: 570}; "9-10" → {secs: 570, range: [540, 600]}; null si no hay dato. */
export function parseMinutes(v) {
  if (v == null || v === '') return null;
  const m = String(v).match(/^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/);
  if (!m) return null;
  const lo = Number(m[1]) * 60;
  if (!m[2]) return { secs: Math.round(lo), range: null };
  const hi = Number(m[2]) * 60;
  return { secs: Math.round((lo + hi) / 2), range: [Math.round(lo), Math.round(hi)] };
}

/** EI numérico de la fila: "50(25)" → 50. Sin EI (STANDARD) → null. */
export const eiOf = (row) => {
  const n = parseInt(row.ei, 10);
  return Number.isFinite(n) ? n : null;
};

/** Columna según el formato del rollo: 135 → 0, 120 → 1, placas → 2. */
export const formatCol = (format) => (format === '120' ? 1 : format === '4x5' || format === '8x10' ? 2 : 0);
export const COL_LABEL = ['35 mm', '120', 'Placa'];

/** Tiempo de la fila para un formato; si falta esa columna usa otra y lo indica. */
export function timeFor(row, format = '135') {
  const want = formatCol(format);
  const order = [want, 0, 1, 2].filter((c, i, a) => a.indexOf(c) === i);
  for (const col of order) {
    const p = parseMinutes(row.t?.[col]);
    if (p) return { ...p, col, fallback: col !== want };
  }
  return null;
}

/**
 * Busca filas: todas las palabras de `q` deben aparecer en el nombre de la película.
 * Con `ei`, primero las de ese EI. `dev` filtra por revelador.
 */
export function search(rows, { q = '', dev = '', ei = null, onlyEi = false, limit = 40 } = {}) {
  const words = strip(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  const out = rows.filter((r) => {
    if (dev && r.d !== dev) return false;
    if (onlyEi && ei && r.ei != null && eiOf(r) !== ei) return false;
    const name = ` ${strip(r.f)} `;
    return words.every((w) => name.includes(w));
  });
  const score = (r) => (ei && eiOf(r) === ei ? 0 : r.ei == null ? 1 : 2);
  return out
    .map((r, i) => [r, i])
    .sort((a, b) => score(a[0]) - score(b[0]) || a[1] - b[1])
    .slice(0, limit)
    .map(([r]) => r);
}

export const developers = (rows) => [...new Set(rows.map((r) => r.d))];

/** Puntos [°C, razón] de una fila con tabla de temperaturas. */
export function tempPointsOf(row, temps = [20, 21, 22, 23, 24]) {
  if (!row.tt) return null;
  const base = row.tt[temps.indexOf(BASE_TEMP)] || row.tt[0];
  return temps.map((t, i) => [t, row.tt[i] / base]);
}

// ---------- Plantillas de proceso por revelador ----------
const KODAK_AGIT = { initial: 5, every: 30, length: 5, inv: 5 };
const ILFORD_AGIT = { initial: 30, every: 60, length: 10, inv: 4 };

/** Agitación de STANDARD: 1 min continuo; luego 10–15 s cada minuto (cada 30 s si < 6 min; continua si < 3 min). */
export function standardAgit(secs) {
  if (secs < 180) return { initial: secs, every: 0, length: 0, inv: 0 };
  return { initial: 60, every: secs < 360 ? 30 : 60, length: 15, inv: 0 };
}

function stagesFor(row, devSecs) {
  const s = (id, name, secs, agit, note = '', extra = {}) => ({ id, name, secs, agit, drain: agit ? 10 : 0, note, ...extra });
  if (row.d === 'STANDARD') {
    const first = { initial: 60, every: 60, length: 15, inv: 0 };
    return [
      s('pre', 'Prelavado', 60, { initial: 60, every: 0, length: 0, inv: 0 }, 'Agua a la temperatura de revelado.'),
      s('dev', 'Revelador', devSecs, standardAgit(devSecs), `STANDARD ${row.dl}.${row.n ? ` ${row.n}` : ''}`, { comp: true }),
      s('stop', 'Paro', 60, { initial: 60, every: 0, length: 0, inv: 0 }),
      s('fix', 'Fijador', 180, first),
      s('rinse', 'Prelavado de fijador', 60, { initial: 60, every: 0, length: 0, inv: 0 }),
      s('hca', 'Eliminador de fijador', 180, first),
      s('wash', 'Lavado', 300, null, 'Cambia el agua por completo tres veces por minuto.'),
      s('stab', 'Estabilizador', 60, null),
    ];
  }
  const stand = devSecs >= 30 * 60;
  const agit = stand
    ? { initial: 30, every: Math.round(devSecs / 2), length: 10, inv: 2 }
    : row.d === 'D-76'
      ? KODAK_AGIT
      : ILFORD_AGIT;
  return [
    s('pre', 'Prelavado', 60, { initial: 10, every: 0, length: 0, inv: 0 }, 'Opcional.'),
    s('dev', 'Revelador', devSecs, agit, `${row.d} ${row.dl}${stand ? ` · reposo (stand) a ${row.c} °C` : ''}`, { comp: true }),
    s('stop', 'Paro', 60, { initial: 10, every: 0, length: 0, inv: 0 }),
    s('fix', 'Fijador', 300, { initial: 30, every: 60, length: 10, inv: 4 }),
    s('wash', 'Lavado', 600, null),
    s('wet', 'Humectante', 60, null, 'Sin agitar.'),
  ];
}

/**
 * Proceso listo para el temporizador a partir de una fila. El tiempo del revelador
 * queda referido a 20 °C: si la tabla lo da a otra temperatura, se divide por f(T).
 */
export function processFromRow(row, format = '135') {
  const tm = timeFor(row, format);
  if (!tm) return null;
  const points = tempPointsOf(row);
  // En reposo (≥ 30 min) las curvas de temperatura no aplican: se usa el tiempo tal cual, a su temperatura.
  const stand = tm.secs >= 30 * 60;
  const tempModel = points ? 'tabla' : stand ? 'none' : row.d === 'D-76' ? 'kodak' : 'ilford';
  const base = row.c && row.c !== BASE_TEMP && !points && !stand ? tm.secs / tempFactor(tempModel, row.c) : tm.secs;
  const devSecs = Math.max(5, Math.round(base / 5) * 5);
  const ei = row.ei ? ` · EI ${row.ei}` : '';
  return {
    id: `t-${strip(`${row.f} ${row.d} ${row.dl} ${row.ei ?? ''} ${row.c}`).replace(/ /g, '-')}`,
    name: `${row.f} · ${row.d} ${row.dl}${ei}`,
    kind: 'bn',
    source: row.d === 'STANDARD' ? 'Tabla del revelador STANDARD' : 'The Massive Dev Chart (digitaltruth.com)',
    tempModel,
    ...(points ? { tempPoints: points } : {}),
    reuse: row.d === 'D-76' && row.dl === 'stock' ? { pct: 15, every: 1, max: 4 } : null,
    fromTable: {
      format: COL_LABEL[tm.col],
      fallback: tm.fallback,
      range: tm.range,
      temp: row.c,
    },
    stages: clone(stagesFor(row, devSecs)),
  };
}
