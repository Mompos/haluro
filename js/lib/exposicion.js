// Exposímetro: matemática de exposición y reciprocidad (funciones puras, probadas en tests/exposicion.test.mjs).
// Matemática de exposición. Todo en "pasos" (stops) = log2.
//
//   EV (a ISO 100)  = log2(N² / t)
//   EV a ISO S      = EV100 + log2(S / 100)
//   Luminancia      L = K · 2^EV100 / 100   (K = 12.5 cd/m², ISO 2720)
// ─────────────────────────────────────────────────────────────

export const K_METER = 12.5;

export const log2 = (x) => Math.log(x) / Math.LN2;

export const evFromSettings = (N, t, iso = 100) => log2((N * N) / t) - log2(iso / 100);

export const luminanceFromEV = (ev100) => (K_METER * 2 ** ev100) / 100;

// Escala de tercios de paso. Valores "marcados" como en cámaras reales.
export const ISO_SCALE = [
  6, 8, 10, 12, 16, 20, 25, 32, 40, 50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500,
  640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400,
];

export const F_SCALE = [
  1, 1.1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.5, 2.8, 3.2, 3.5, 4, 4.5, 5, 5.6, 6.3, 7.1, 8, 9, 10,
  11, 13, 14, 16, 18, 20, 22, 25, 29, 32, 36, 40, 45, 51, 57, 64, 90, 128,
];

// Tiempos en segundos, de 1/8000 a 4 min.
export const T_SCALE = [
  1 / 8000, 1 / 6400, 1 / 5000, 1 / 4000, 1 / 3200, 1 / 2500, 1 / 2000, 1 / 1600, 1 / 1250,
  1 / 1000, 1 / 800, 1 / 640, 1 / 500, 1 / 400, 1 / 320, 1 / 250, 1 / 200, 1 / 160, 1 / 125,
  1 / 100, 1 / 80, 1 / 60, 1 / 50, 1 / 40, 1 / 30, 1 / 25, 1 / 20, 1 / 15, 1 / 13, 1 / 10,
  1 / 8, 1 / 6, 1 / 5, 1 / 4, 1 / 3, 1 / 2.5, 1 / 2, 1 / 1.6, 1 / 1.3, 1, 1.3, 1.6, 2, 2.5,
  3.2, 4, 5, 6, 8, 10, 13, 15, 20, 25, 30, 40, 50, 60, 90, 120, 180, 240,
];

export function nearestIndex(scale, v) {
  let best = 0;
  let bd = Infinity;
  const linear = scale[0] <= 0;
  scale.forEach((s, i) => {
    const d = linear ? Math.abs(s - v) : Math.abs(log2(s / v));
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

export function fmtTime(t) {
  if (!isFinite(t) || t <= 0) return '—';
  if (t < 0.4) {
    const d = 1 / t;
    return `1/${d >= 10 ? Math.round(d) : Math.round(d * 10) / 10}`;
  }
  if (t < 60) return `${t < 10 ? Math.round(t * 10) / 10 : Math.round(t)}"`;
  if (t < 3570) {
    const r = Math.round(t);
    const m = Math.floor(r / 60);
    const s = r - m * 60;
    return `${m}′${String(s).padStart(2, '0')}"`;
  }
  const rm = Math.round(t / 60);
  const h = Math.floor(rm / 60);
  const m = rm - h * 60;
  return `${h}h${String(m).padStart(2, '0')}′`;
}

export const fmtF = (n) => (n < 10 ? (Math.round(n * 10) / 10).toFixed(1) : String(Math.round(n)));

export const fmtStops = (s) => {
  const r = Math.round(s * 3) / 3;
  if (Math.abs(r) < 0.05) return '±0';
  const sign = r > 0 ? '+' : '−';
  const a = Math.abs(r);
  const whole = Math.floor(a + 1e-6);
  const third = Math.round((a - whole) * 3);
  const frac = third === 1 ? '⅓' : third === 2 ? '⅔' : '';
  return `${sign}${whole || !frac ? whole : ''}${frac}`;
};

// Resolver el triángulo.  2^EVs = N² / t
//   prioridad apertura:   t = N² / 2^EVs
//   prioridad velocidad:  N = √(t · 2^EVs)
export function solve({ ev100, iso, comp, mode, N, t }) {
  const evs = ev100 + log2(iso / 100) - comp; // comp > 0 = más exposición
  if (mode === 'A') return { N, t: (N * N) / 2 ** evs, evs };
  return { N: Math.sqrt(t * 2 ** evs), t, evs };
}

// ─────────────────────────────────────────────────────────────
// Fallo de reciprocidad.
//   power:  Tc = Tm^p (Schwarzschild), aplicado si Tm > 1 s
//   table:  interpolación log–log entre puntos del fabricante,
//           extrapolando con la pendiente del último tramo
// ─────────────────────────────────────────────────────────────

export const FILMS = [
  { id: 'hp5', kind: 'bn', name: 'Ilford HP5 Plus', iso: 400, model: { type: 'power', p: 1.31 }, src: 'Ilford, oficial' },
  { id: 'fp4', kind: 'bn', name: 'Ilford FP4 Plus', iso: 125, model: { type: 'power', p: 1.26 }, src: 'Ilford, oficial' },
  { id: 'panf', kind: 'bn', name: 'Ilford Pan F Plus', iso: 50, model: { type: 'power', p: 1.33 }, src: 'Ilford, oficial' },
  { id: 'd100', kind: 'bn', name: 'Ilford Delta 100', iso: 100, model: { type: 'power', p: 1.26 }, src: 'Ilford, oficial' },
  { id: 'd400', kind: 'bn', name: 'Ilford Delta 400', iso: 400, model: { type: 'power', p: 1.41 }, src: 'Ilford, oficial' },
  { id: 'd3200', kind: 'bn', name: 'Ilford Delta 3200', iso: 3200, model: { type: 'power', p: 1.33 }, src: 'Ilford, oficial' },
  {
    id: 'trix', kind: 'bn', name: 'Kodak Tri-X 400', iso: 400,
    model: { type: 'table', pts: [[1, 2], [10, 50], [100, 1200]] },
    dev: [[1, -10], [10, -20], [100, -30]],
    src: 'Kodak, oficial (tabla)',
  },
  {
    id: 'tmy', kind: 'bn', name: 'Kodak T-Max 400', iso: 400,
    model: { type: 'table', pts: [[1, 1.26], [10, 15], [100, 300]] },
    src: 'Kodak, oficial (tabla)',
  },
  {
    id: 'tmx', kind: 'bn', name: 'Kodak T-Max 100', iso: 100,
    model: { type: 'table', pts: [[1, 1.26], [10, 15], [100, 200]] },
    src: 'Kodak, oficial (tabla)',
  },
  { id: 'portra160', kind: 'color', name: 'Kodak Portra 160', iso: 160, model: { type: 'power', p: 1.3 }, src: 'Estimación: Kodak no publica datos >1 s', est: true },
  { id: 'portra400', kind: 'color', name: 'Kodak Portra 400', iso: 400, model: { type: 'power', p: 1.3 }, src: 'Estimación: Kodak no publica datos >1 s', est: true },
  { id: 'portra800', kind: 'color', name: 'Kodak Portra 800', iso: 800, model: { type: 'power', p: 1.3 }, src: 'Estimación: Kodak no publica datos >1 s', est: true },
  { id: 'cs800t', kind: 'color', name: 'CineStill 800T', iso: 800, model: { type: 'power', p: 1.3 }, src: 'Guía general de CineStill (Tm^1.3), sin tabla oficial', est: true },
  { id: 'cs400d', kind: 'color', name: 'CineStill 400D', iso: 400, model: { type: 'power', p: 1.3 }, src: 'Guía general de CineStill (Tm^1.3), sin tabla oficial', est: true },
  { id: 'cs50d', kind: 'color', name: 'CineStill 50D', iso: 50, model: { type: 'power', p: 1.3 }, src: 'Guía general de CineStill (Tm^1.3), sin tabla oficial', est: true },
  { id: 'none', name: 'Sin corrección', iso: null, model: { type: 'none' }, src: '' },
];

function interpLogLog(pts, x) {
  const L = pts.map(([a, b]) => [Math.log(a), Math.log(b)]);
  const lx = Math.log(x);
  let i = 0;
  while (i < L.length - 2 && lx > L[i + 1][0]) i++;
  const [x0, y0] = L[i];
  const [x1, y1] = L[i + 1];
  return Math.exp(y0 + ((lx - x0) * (y1 - y0)) / (x1 - x0));
}

export function reciprocity(film, tm) {
  const m = film?.model;
  if (!m || m.type === 'none' || !(tm > 0)) return { tc: tm, stops: 0 };
  let tc = tm;
  if (m.type === 'power') tc = tm > 1 ? tm ** m.p : tm;
  if (m.type === 'table') tc = tm >= 1 ? Math.max(tm, interpLogLog(m.pts, tm)) : tm;
  let dev = null;
  if (film.dev && tm >= 1) dev = Math.round(interpLin(film.dev, tm));
  return { tc, stops: log2(tc / tm), dev };
}

function interpLin(pts, x) {
  const lx = Math.log10(x);
  if (lx <= Math.log10(pts[0][0])) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = Math.log10(pts[i][0]);
    const b = Math.log10(pts[i + 1][0]);
    if (lx <= b) return pts[i][1] + ((lx - a) * (pts[i + 1][1] - pts[i][1])) / (b - a);
  }
  return pts[pts.length - 1][1];
}

/** Busca la película de un rollo por su nombre ("HP5", "Tri-X 400"…). */
export function matchFilm(name) {
  const n = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!n) return null;
  const key = (f) => f.name.toLowerCase().replace(/^(ilford|kodak|cinestill)\s*/, '').replace(/plus$/, '').replace(/[^a-z0-9]/g, '');
  return FILMS.find((f) => f.id !== 'none' && (n.includes(key(f)) || n.includes(f.id))) || null;
}

// ─────────────────────────────────────────────────────────────
// Equipo analógico. El móvil solo mide la luz de la escena; el resultado se aplica
// a la cámara y el lente que el usuario va a usar.
//
//   Focal equivalente  f_eq = f · 43,27 / diagonal_formato   (43,27 mm = diagonal de 24×36)
//   Campo relativo     k = f_eq_móvil / f_eq_lente   (el campo visual escala con 1/f)
//   Trepidación        t_máx a pulso ≈ 1 / f_eq
// ─────────────────────────────────────────────────────────────

export const FORMATS = [
  { id: '135', name: '35 mm (24×36)', diag: 43.27, aspect: 3 / 2 },
  { id: '645', name: '6×4,5', diag: 69.8, aspect: 4 / 3 },
  { id: '66', name: '6×6', diag: 79.2, aspect: 1 },
  { id: '67', name: '6×7', diag: 89.6, aspect: 7 / 6 },
  { id: '45', name: '4×5 in', diag: 150, aspect: 5 / 4 },
];

export const DEFAULT_KIT = Object.freeze({
  id: 'kit-1',
  name: 'Mi cámara',
  format: '135',
  focal: 50,
  fMax: 1.8, // la f/ más abierta (número más bajo)
  fMin: 22, // la f/ más cerrada
  tFast: 1 / 1000,
  tSlow: 1,
  bulb: true,
});

export const formatById = (id) => FORMATS.find((f) => f.id === id) || FORMATS[0];

export const equivFocal = (focal, formatId) => (focal * 43.27) / formatById(formatId).diag;

/** Fracción lineal del campo del móvil que ve el lente (1 = igual o más ancho que el móvil). */
export const fieldFraction = (lensEq, phoneEq) => Math.min(1, phoneEq / lensEq);

/** Velocidad más lenta recomendable a pulso (regla 1/focal equivalente), en segundos. */
export const handheldLimit = (kit) => 1 / Math.max(1, equivFocal(kit.focal, kit.format));

/** Escala recortada al rango del equipo (con tolerancia de ⅙ de paso en los extremos). */
export function rangeScale(scale, lo, hi) {
  const tol = 2 ** (1 / 12);
  const out = scale.filter((v) => v >= lo / tol && v <= hi * tol);
  return out.length ? out : scale;
}

/**
 * Comprueba la solución del triángulo contra el equipo.
 * Devuelve avisos con los pasos que faltan o sobran y una alternativa que sí cabe.
 */
const snapF = (n) => F_SCALE[nearestIndex(F_SCALE, n)];

export function checkKit(sol, kit, prio) {
  const out = [];
  if (!sol) return out;
  const evs = sol.evs;
  if (prio === 'A' || prio === 'S') {
    if (sol.t < kit.tFast / 2 ** (1 / 6)) {
      const over = log2(kit.tFast / sol.t);
      const n = Math.sqrt(kit.tFast * 2 ** evs); // apertura que pediría la velocidad más rápida
      out.push({
        kind: 'over',
        stops: over,
        text: n <= kit.fMin * 2 ** (1 / 6)
          ? `La cámara no llega a ${fmtTime(sol.t)}: a ${fmtTime(kit.tFast)} cierra a f/${fmtF(snapF(n))}.`
          : `Sobra luz: ni a ${fmtTime(kit.tFast)} y f/${fmtF(kit.fMin)} alcanza. Usa un filtro ND de ${fmtStops(log2(n / kit.fMin) * 2).replace('+', '')} pasos o un ISO menor.`,
      });
    }
    if (sol.t > kit.tSlow * 2 ** (1 / 6)) {
      const n = Math.sqrt(kit.tSlow * 2 ** evs); // apertura que pediría la velocidad más lenta marcada
      if (n >= kit.fMax) out.push({ kind: 'slow', text: `El obturador marca hasta ${fmtTime(kit.tSlow)}: a esa velocidad abre a f/${fmtF(snapF(n))}${kit.bulb ? ', o usa B y cronometra' : ''}.` });
      else out.push({ kind: kit.bulb ? 'bulb' : 'under', text: kit.bulb ? `Más largo que ${fmtTime(kit.tSlow)}: pon B y cronometra (con la reciprocidad de abajo).` : `Falta luz: ni a f/${fmtF(kit.fMax)} y ${fmtTime(kit.tSlow)} alcanza. Sube el ISO o usa trípode con B.` });
    }
  }
  if (sol.N < kit.fMax / 2 ** (1 / 6)) {
    const t = (kit.fMax * kit.fMax) / 2 ** evs;
    out.push({ kind: 'under', stops: log2(kit.fMax / sol.N) * 2, text: `El lente abre hasta f/${fmtF(kit.fMax)}: a f/${fmtF(kit.fMax)} necesitas ${fmtTime(t)}.` });
  }
  if (sol.N > kit.fMin * 2 ** (1 / 6)) {
    const t = (kit.fMin * kit.fMin) / 2 ** evs;
    out.push({ kind: 'over', stops: log2(sol.N / kit.fMin) * 2, text: `El lente cierra hasta f/${fmtF(kit.fMin)}: a f/${fmtF(kit.fMin)} necesitas ${fmtTime(t)}.` });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────
// Filtros y fuelle: luz que se pierde antes de llegar a la película, en pasos.
//   Filtro: factor F → log2(F) pasos.  ND: pasos directos (ND 0.3 = 1 paso).
//   Fuelle: factor ((f + e) / f)², e = extensión más allá de infinito → 2·log2((f + e)/f) pasos.
// ─────────────────────────────────────────────────────────────

export const COLOR_FILTERS = [
  { id: 'none', name: 'Sin filtro de color', stops: 0 },
  { id: 'yellow', name: 'Amarillo (#8, ×2)', stops: 1 },
  { id: 'orange', name: 'Naranja (#21, ×4)', stops: 2 },
  { id: 'red', name: 'Rojo (#25, ×8)', stops: 3 },
  { id: 'green', name: 'Verde (#11, ×4)', stops: 2 },
  { id: 'blue', name: 'Azul 80A (×4, luz de tungsteno)', stops: 2 },
];
export const POLARIZER_STOPS = 1.5;

export function filterStops({ color = 'none', nd = 0, pol = false, ext = 0, focal = 50 } = {}) {
  const c = COLOR_FILTERS.find((f) => f.id === color)?.stops || 0;
  const n = Math.max(0, Number(nd) || 0);
  const p = pol ? POLARIZER_STOPS : 0;
  const b = ext > 0 && focal > 0 ? 2 * log2((focal + ext) / focal) : 0;
  return { color: c, nd: n, pol: p, bellows: b, total: c + n + p + b };
}

// ─────────────────────────────────────────────────────────────
// Sistema de zonas simplificado. El fotómetro pone lo medido en Zona V.
//   Sombra a Zona III = 2 pasos menos de exposición:  EV_ajuste = EV_sombra + 2
//   La luz cae entonces en  Zona = III + (EV_luz − EV_sombra).
//   B/N: la luz debería caer en VII (revelado N). Cada zona de más pide N−1; de menos, N+1 (máx. ±2).
//   Color negativo: mismo punto de sombra; aguanta luces hasta ~Zona IX.
// ─────────────────────────────────────────────────────────────

const ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const zoneName = (z) => (z > 10.5 ? '>X' : ROMAN[Math.max(0, Math.min(10, Math.round(z)))]);

export function zonePlacement(shadowEV, highEV, kind = 'bn') {
  const range = highEV - shadowEV;
  const settingsEV = shadowEV + 2;
  const highZone = 3 + range;
  let dev = null;
  let note;
  if (kind === 'color') {
    note = highZone > 9.5
      ? 'Las luces pasan de Zona IX: en negativo color perderán detalle. Si importan más que las sombras, cierra 1 paso.'
      : 'Contraste dentro de la latitud del negativo color.';
  } else {
    const n = Math.max(-2, Math.min(2, Math.round(7 - highZone)));
    dev = n === 0 ? 'N' : `N${n > 0 ? '+' : '−'}${Math.abs(n)}`;
    note = n === 0 ? 'Revelado normal: las luces caen en Zona VII.'
      : n < 0 ? `Escena contrastada: revela ${dev} (menos tiempo) para que las luces bajen a Zona VII.`
      : `Escena plana: revela ${dev} (más tiempo) para subir las luces a Zona VII.`;
  }
  return { range, settingsEV, highZone, dev, note };
}
