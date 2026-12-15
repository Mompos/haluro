// La luna para Sol: posición, fase, iluminación, salida y puesta.
// Teoría lunar simplificada (términos principales de Meeus, como la biblioteca SunCalc):
// error de ~0,3° en posición y unos minutos en salida y puesta. Suficiente para planificar una toma.

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const DAY = 86400000;
const E = 23.4397 * RAD; // oblicuidad de la eclíptica
const MIN = 60000;
const SYNODIC = 29.530588853; // mes sinódico (días)

const days = (ms) => ms / DAY + 2440587.5 - 2451545; // días desde J2000
const ra = (l, b) => Math.atan2(Math.sin(l) * Math.cos(E) - Math.tan(b) * Math.sin(E), Math.cos(l));
const dec = (l, b) => Math.asin(Math.sin(b) * Math.cos(E) + Math.cos(b) * Math.sin(E) * Math.sin(l));
const sidereal = (d, lw) => RAD * (280.16 + 360.9856235 * d) - lw;

function sunEq(d) {
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  return { dec: dec(L, 0), ra: ra(L, 0) };
}

function moonEq(d) {
  const L = RAD * (218.316 + 13.176396 * d); // longitud eclíptica media
  const M = RAD * (134.963 + 13.064993 * d); // anomalía media
  const F = RAD * (93.272 + 13.22935 * d); // argumento de latitud
  const l = L + RAD * 6.289 * Math.sin(M);
  const b = RAD * 5.128 * Math.sin(F);
  return { ra: ra(l, b), dec: dec(l, b), dist: 385001 - 20905 * Math.cos(M) };
}

/** Posición de la luna: alt (° aparente, con paralaje y refracción), az (° desde el norte), distancia (km). */
export function moonPosition(ms, lat, lon) {
  const d = days(ms);
  const c = moonEq(d);
  const φ = lat * RAD;
  const H = sidereal(d, -lon * RAD) - c.ra;
  let h = Math.asin(Math.sin(φ) * Math.sin(c.dec) + Math.cos(φ) * Math.cos(c.dec) * Math.cos(H));
  // Paralaje: desde la superficie la luna se ve más baja que desde el centro de la Tierra.
  h -= Math.asin((6378.14 / c.dist) * Math.cos(h));
  const hd = h * DEG;
  const refr = hd > -1 ? 0.0002967 / Math.tan(h + 0.00312536 / (h + 0.08901179)) : 0;
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(φ) - Math.tan(c.dec) * Math.cos(φ)) * DEG + 180;
  return { alt: hd + refr * DEG, az: ((az % 360) + 360) % 360, dist: c.dist };
}

/**
 * Fase de la luna. fraction: parte iluminada (0 a 1). phase: 0 nueva, 0,25 cuarto creciente,
 * 0,5 llena, 0,75 cuarto menguante. age: días desde la luna nueva.
 */
export function moonIllumination(ms) {
  const d = days(ms);
  const s = sunEq(d);
  const m = moonEq(d);
  const SDIST = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(SDIST * Math.sin(phi), m.dist - SDIST * Math.cos(phi));
  const angle = Math.atan2(
    Math.cos(s.dec) * Math.sin(s.ra - m.ra),
    Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra),
  );
  const phase = 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / Math.PI;
  return { fraction: (1 + Math.cos(inc)) / 2, phase, age: phase * SYNODIC };
}

export function phaseName(phase) {
  const p = ((phase % 1) + 1) % 1;
  if (p < 0.02 || p >= 0.98) return 'Luna nueva';
  if (p < 0.23) return 'Creciente';
  if (p < 0.27) return 'Cuarto creciente';
  if (p < 0.48) return 'Gibosa creciente';
  if (p < 0.52) return 'Luna llena';
  if (p < 0.73) return 'Gibosa menguante';
  if (p < 0.77) return 'Cuarto menguante';
  return 'Menguante';
}

/** Salida y puesta de la luna en [start, end): muestreo cada 10 min e interpolación lineal. */
export function moonTimes(start, end, lat, lon) {
  const H0 = 0.133; // altura del centro cuando el borde superior asoma (radio − paralaje + refracción ya aplicadas)
  const out = [];
  let prev = moonPosition(start, lat, lon).alt - H0;
  for (let ms = start + 10 * MIN; ms <= end; ms += 10 * MIN) {
    const cur = moonPosition(ms, lat, lon).alt - H0;
    if ((prev < 0) !== (cur < 0)) {
      const t = ms - 10 * MIN + (prev / (prev - cur)) * 10 * MIN;
      out.push({ ms: t, up: cur > prev, az: moonPosition(t, lat, lon).az });
    }
    prev = cur;
  }
  return { rise: out.find((e) => e.up), set: out.find((e) => !e.up), events: out };
}

/** Próximo instante (desde ms) en que la fase pasa por target (0 nueva, 0,5 llena). Precisión ~1 h. */
export function nextPhase(ms, target) {
  const dist = (p) => (((target - p) % 1) + 1) % 1; // fracción de ciclo que falta
  let t = ms + Math.max(0, dist(moonIllumination(ms).phase) * SYNODIC - 2) * DAY;
  let best = t;
  let bestErr = 1;
  for (let i = 0; i < 4 * 24 * 6; i++, t += 10 * MIN) {
    const p = moonIllumination(t).phase;
    const err = Math.min(Math.abs(p - target), 1 - Math.abs(p - target));
    if (err < bestErr) {
      bestErr = err;
      best = t;
    } else if (err > bestErr + 0.01) break;
  }
  return best;
}
