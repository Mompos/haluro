// Astronomía solar para Sol: posición del sol, eventos del día y sombras.
// Algoritmo de la NOAA (Meeus, "Astronomical Algorithms"): precisión de ~0,01° en posición y
// ~1 minuto en horas de salida y puesta entre las latitudes ±72°. Todo trabaja en milisegundos UTC.

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const MIN = 60000;
const DAY = 86400000;

const mod = (a, n) => ((a % n) + n) % n;

/** Día juliano a partir de milisegundos UTC (época Unix = JD 2440587,5). */
export const julianDay = (ms) => ms / DAY + 2440587.5;

/** Declinación solar (°) y ecuación del tiempo (minutos) para un instante. */
export function solarCoords(ms) {
  const T = (julianDay(ms) - 2451545) / 36525; // siglos julianos desde J2000
  const L0 = mod(280.46646 + T * (36000.76983 + T * 0.0003032), 360); // longitud media
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T); // anomalía media
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T); // excentricidad de la órbita
  const C =
    Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * M * RAD) * 0.000289; // ecuación del centro
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * RAD); // longitud aparente
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD); // oblicuidad corregida
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) * DEG;
  const y = Math.tan((eps / 2) * RAD) ** 2;
  const l = L0 * RAD;
  const m = M * RAD;
  const eot =
    4 *
    DEG *
    (y * Math.sin(2 * l) -
      2 * e * Math.sin(m) +
      4 * e * y * Math.sin(m) * Math.cos(2 * l) -
      0.5 * y * y * Math.sin(4 * l) -
      1.25 * e * e * Math.sin(2 * m));
  return { decl, eot };
}

/** Refracción atmosférica (°) para una altura geométrica dada (fórmula de la NOAA). */
export function refraction(alt) {
  if (alt > 85) return 0;
  const t = Math.tan(alt * RAD);
  let r; // segundos de arco
  if (alt > 5) r = 58.1 / t - 0.07 / t ** 3 + 0.000086 / t ** 5;
  else if (alt > -0.575) r = 1735 + alt * (-518.2 + alt * (103.4 + alt * (-12.79 + alt * 0.711)));
  else r = -20.772 / t;
  return r / 3600;
}

/**
 * Posición del sol vista desde (lat, lon) en el instante ms.
 * alt: altura geométrica (°); altApp: altura aparente, con refracción; az: azimut desde el norte
 * verdadero, en sentido horario (°).
 */
export function sunPosition(ms, lat, lon) {
  const { decl, eot } = solarCoords(ms);
  const utcMin = mod(ms, DAY) / MIN;
  const tst = mod(utcMin + eot + 4 * lon, 1440); // tiempo solar verdadero (min)
  const ha = tst / 4 - 180; // ángulo horario (°): 0 al mediodía solar
  const φ = lat * RAD;
  const δ = decl * RAD;
  const H = ha * RAD;
  const cosZ = Math.min(1, Math.max(-1, Math.sin(φ) * Math.sin(δ) + Math.cos(φ) * Math.cos(δ) * Math.cos(H)));
  const alt = 90 - Math.acos(cosZ) * DEG;
  const az = mod(Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(φ) - Math.tan(δ) * Math.cos(φ)) * DEG + 180, 360);
  return { alt, altApp: alt + refraction(alt), az, decl, eot, ha };
}

/**
 * Umbrales de altura geométrica del sol que usa la app.
 * -0,833°: borde superior del disco en el horizonte (radio 0,267° + refracción 0,566°).
 * Hora azul: de -6° a -4°. Hora dorada: de -4° a +6° (definición habitual en fotografía).
 */
export const H = { night: -18, nautical: -12, civil: -6, blue: -4, horizon: -0.833, golden: 6 };

/** Fase de luz para una altura geométrica. */
export function phaseOf(alt) {
  if (alt < H.night) return 'noche';
  if (alt < H.nautical) return 'astronomico';
  if (alt < H.civil) return 'nautico';
  if (alt < H.blue) return 'azul';
  if (alt < H.golden) return 'dorada';
  return 'dia';
}

export const PHASES = {
  noche: 'Noche',
  astronomico: 'Crepúsculo astronómico',
  nautico: 'Crepúsculo náutico',
  azul: 'Hora azul',
  dorada: 'Hora dorada',
  dia: 'Pleno día',
};

const RISING = {
  [H.night]: 'Alba astronómica',
  [H.nautical]: 'Alba náutica',
  [H.civil]: 'Empieza la hora azul',
  [H.blue]: 'Empieza la hora dorada',
  [H.horizon]: 'Amanecer',
  [H.golden]: 'Termina la hora dorada',
};
const SETTING = {
  [H.golden]: 'Empieza la hora dorada',
  [H.horizon]: 'Atardecer',
  [H.blue]: 'Empieza la hora azul',
  [H.civil]: 'Termina la hora azul',
  [H.nautical]: 'Ocaso náutico',
  [H.night]: 'Noche cerrada',
};

/**
 * Recorre el día [start, end) minuto a minuto: curva de alturas, eventos (cruces de umbrales,
 * interpolados linealmente, error de segundos) y mediodía solar (altura máxima).
 */
export function dayInfo(start, end, lat, lon) {
  const steps = Math.round((end - start) / MIN);
  const alts = new Float64Array(steps + 1);
  for (let i = 0; i <= steps; i++) alts[i] = sunPosition(start + i * MIN, lat, lon).alt;

  const events = [];
  const levels = Object.values(H);
  for (let i = 0; i < steps; i++) {
    const a = alts[i];
    const b = alts[i + 1];
    for (const h of levels) {
      if ((a < h && b >= h) || (a >= h && b < h)) {
        const ms = start + (i + (h - a) / (b - a)) * MIN;
        const up = b > a;
        events.push({ ms, h, up, label: (up ? RISING : SETTING)[h], az: sunPosition(ms, lat, lon).az });
      }
    }
  }

  // Mediodía solar: máximo de la curva, afinado con una parábola por los tres puntos vecinos.
  let k = 0;
  for (let i = 1; i <= steps; i++) if (alts[i] > alts[k]) k = i;
  let noonMs = start + k * MIN;
  if (k > 0 && k < steps) {
    const [y0, y1, y2] = [alts[k - 1], alts[k], alts[k + 1]];
    const den = y0 - 2 * y1 + y2;
    if (den) noonMs += (0.5 * (y0 - y2)) / den * MIN;
  }
  const noon = { ms: noonMs, ...sunPosition(noonMs, lat, lon) };
  events.push({ ms: noonMs, h: null, up: null, label: 'Mediodía solar', az: noon.az, alt: noon.alt });
  events.sort((x, y) => x.ms - y.ms);

  const rise = events.find((e) => e.h === H.horizon && e.up);
  const set = events.find((e) => e.h === H.horizon && !e.up);
  let daylight; // minutos con el sol sobre el horizonte
  let n = 0;
  for (let i = 0; i < steps; i++) if (alts[i] >= H.horizon) n++;
  daylight = n;
  const polar = !rise && !set ? (alts[k] >= H.horizon ? 'dia' : 'noche') : null;
  return { start, end, alts, events, noon, rise, set, daylight, polar };
}

/** Sombra de un objeto vertical: dirección (°, opuesta al sol) y largo por metro de altura. */
export function shadow(altApp, az) {
  if (altApp <= 0) return null;
  return { dir: mod(az + 180, 360), ratio: 1 / Math.tan(altApp * RAD) };
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
/** Rumbo en la rosa de 16 vientos, en español (O = oeste). */
export const cardinal = (deg) => POINTS[Math.round(mod(deg, 360) / 22.5) % 16];

/** Diferencia angular con signo en (-180, 180]: positiva si b está a la derecha de a. */
export const angleDiff = (a, b) => {
  const d = mod(b - a, 360);
  return d > 180 ? d - 360 : d;
};

/** Tipo de luz según dónde está el sol respecto a la dirección en que se apunta. */
export function lightType(heading, sunAz, altApp) {
  if (altApp <= 0) return null;
  const d = angleDiff(heading, sunAz);
  const a = Math.abs(d);
  const side = d > 0 ? 'derecha' : 'izquierda';
  if (altApp > 70) return { kind: 'cenital', text: 'Luz cenital: sombras cortas y duras bajo los sujetos' };
  if (a <= 30) return { kind: 'contra', text: 'Contraluz: el sol está delante, cuidado con el destello' };
  if (a <= 70) return { kind: 'contra-lat', text: `Contraluz lateral desde la ${side}: borde de luz y volumen` };
  if (a <= 110) return { kind: 'lateral', text: `Luz lateral desde la ${side}: máxima textura` };
  if (a <= 150) return { kind: 'tres-cuartos', text: `Luz de tres cuartos desde la ${side}` };
  return { kind: 'frontal', text: 'Luz frontal: el sol a tu espalda, sombras detrás de los sujetos' };
}

// ---------- Hora local ----------
// tz: 'auto' usa la zona del dispositivo (con horario de verano); un número es un desfase fijo
// en minutos respecto a UTC, para planificar en otro huso.

export const tzOffset = (ms, tz) => (tz === 'auto' ? -new Date(ms).getTimezoneOffset() : Number(tz) || 0);

/** Inicio del día local "AAAA-MM-DD" en ms UTC. */
export function dayStart(iso, tz) {
  const [y, m, d] = iso.split('-').map(Number);
  if (tz === 'auto') return new Date(y, m - 1, d).getTime();
  return Date.UTC(y, m - 1, d) - tz * MIN;
}

/** Fecha local "AAAA-MM-DD" de un instante. */
export function isoDate(ms, tz) {
  const d = new Date(ms + tzOffset(ms, tz) * MIN);
  return d.toISOString().slice(0, 10);
}

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** "HH:MM" en la hora local elegida. */
export function clock(ms, tz) {
  const d = new Date(ms + tzOffset(ms, tz) * MIN);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export const fmtOffset = (min) => {
  const s = min < 0 ? '−' : '+';
  const a = Math.abs(min);
  return `UTC${s}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
};

/** Huso aproximado por longitud (15° por hora); sirve para avisar, no para decidir. */
export const nauticalOffset = (lon) => Math.round(lon / 15) * 60;

// ---------- Brújula ----------

/**
 * Rumbo hacia donde mira la cámara trasera (eje −Z del teléfono) a partir de los ángulos de
 * DeviceOrientation (alpha, beta, gamma) referidos al norte. Fórmula de la especificación W3C.
 * Si el teléfono está casi horizontal, el eje −Z apunta al suelo: se usa el borde superior.
 */
export function headingFrom(alpha, beta, gamma) {
  const flat = Math.abs(beta) < 35 && Math.abs(gamma) < 35;
  if (flat) return { heading: mod(360 - alpha, 360), axis: 'top' };
  const x = beta * RAD;
  const y = gamma * RAD;
  const z = alpha * RAD;
  const Vx = -Math.cos(z) * Math.sin(y) - Math.sin(z) * Math.sin(x) * Math.cos(y);
  const Vy = -Math.sin(z) * Math.sin(y) + Math.cos(z) * Math.sin(x) * Math.cos(y);
  return { heading: mod(Math.atan2(Vx, Vy) * DEG, 360), axis: 'camera' };
}

/** Promedio circular exponencial: suaviza el temblor del magnetómetro sin saltar en 0°/360°. */
export function smoothAngle(prev, next, k = 0.2) {
  if (prev == null) return next;
  return mod(prev + angleDiff(prev, next) * k, 360);
}

/** Interpreta "lat, lon" en grados decimales (acepta coma o espacio y sufijos N/S/E/O/W). */
export function parseCoords(text) {
  const nums = String(text)
    .toUpperCase()
    .replace(/°/g, ' ')
    .match(/-?\d+(?:[.,]\d+)?\s*[NSEOW]?/g);
  if (!nums || nums.length < 2) return null;
  const val = (s) => {
    let v = parseFloat(s.replace(',', '.'));
    if (/[SOW]$/.test(s.trim())) v = -Math.abs(v);
    return v;
  };
  const lat = val(nums[0]);
  const lon = val(nums[1]);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
  return { lat, lon };
}

// ---------- Vista de cámara (realidad aumentada) ----------

/**
 * Proyecta una dirección del cielo (azimut y altura, °) sobre la pantalla de la cámara trasera.
 * o: orientación absoluta { alpha, beta, gamma } (DeviceOrientation, alpha referido al norte).
 * f: distancia focal en píxeles de pantalla; angle: screen.orientation.angle.
 * Devuelve { x, y } desde el centro (y hacia abajo) y front: si está delante de la cámara.
 * Matriz de rotación R = Rz(alpha)·Rx(beta)·Ry(gamma) de la especificación W3C; el vector del cielo
 * se lleva a ejes del teléfono con la transpuesta, y la cámara mira por −Z.
 */
export function project(az, alt, o, f, angle = 0) {
  const [a, b, g] = [o.alpha * RAD, o.beta * RAD, o.gamma * RAD];
  const [cA, sA, cB, sB, cG, sG] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)];
  const ce = Math.cos(alt * RAD);
  const w = [ce * Math.sin(az * RAD), ce * Math.cos(az * RAD), Math.sin(alt * RAD)]; // este, norte, arriba
  const R = [
    [cA * cG - sA * sB * sG, -cB * sA, cG * sA * sB + cA * sG],
    [cG * sA + cA * sB * sG, cA * cB, sA * sG - cA * cG * sB],
    [-cB * sG, sB, cB * cG],
  ];
  const d = [0, 1, 2].map((i) => R[0][i] * w[0] + R[1][i] * w[1] + R[2][i] * w[2]);
  const depth = -d[2];
  const front = depth > 1e-3;
  const k = front ? f / depth : f / 1e-3;
  const px = d[0] * k;
  const py = d[1] * k; // hacia arriba del teléfono
  const t = angle * RAD;
  const x = px * Math.cos(t) - py * Math.sin(t);
  const y = px * Math.sin(t) + py * Math.cos(t);
  return { x, y: -y, front, dir: [d[0] * Math.cos(t) - d[1] * Math.sin(t), -(d[0] * Math.sin(t) + d[1] * Math.cos(t))] };
}

/** Distancia focal en píxeles para un objetivo de focal equivalente (mm, formato 36×24) sobre un lado de L px. */
export const focalPx = (eqMM, longSidePx) => (longSidePx / 2) * (eqMM / 18);

// ---------- Exposición estimada por la altura del sol ----------

/**
 * EV₁₀₀ de un sujeto con luz frontal y cielo despejado según la altura aparente del sol.
 * Curva empírica alrededor de la regla del 16 (EV 15 con el sol alto) que cae en la hora dorada
 * y el crepúsculo. Estimación: ±1 paso. Debajo de −6° devuelve null (mejor medir).
 */
const EV_CURVE = [[-6, 5], [-4, 7], [-2, 9], [0, 10.5], [2, 11.5], [5, 12.5], [10, 13.3], [20, 14.3], [30, 14.7], [40, 15]];
export function sunEV(altApp) {
  if (altApp < EV_CURVE[0][0]) return null;
  if (altApp >= 40) return 15;
  for (let i = 1; i < EV_CURVE.length; i++) {
    const [a1, e1] = EV_CURVE[i];
    if (altApp <= a1) {
      const [a0, e0] = EV_CURVE[i - 1];
      return e0 + ((altApp - a0) / (a1 - a0)) * (e1 - e0);
    }
  }
  return 15;
}

/** Corrección (pasos de EV) por cielo: tabla clásica de la regla del 16. */
export const SKY = [
  ['clear', 'Despejado', 0],
  ['haze', 'Bruma', -1],
  ['bright', 'Nublado claro', -2],
  ['overcast', 'Nublado', -3],
  ['heavy', 'Muy cubierto', -4],
];

/** Corrección por dirección de la luz sobre el sujeto (abrir en contraluz para la cara en sombra). */
export const LIGHT_COMP = { frontal: 0, 'tres-cuartos': 0, lateral: -0.5, 'contra-lat': -1, contra: -1.5, cenital: 0, sombra: -3 };
