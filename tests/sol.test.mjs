// Posición solar y eventos del día contra valores de referencia (astral 3, algoritmo NOAA).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, angleDiff, cardinal, clock, dayInfo, dayStart, headingFrom, isoDate, lightType,
  parseCoords, phaseOf, shadow, smoothAngle, sunPosition,
} from '../js/lib/sol.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const minutes = (ms) => {
  const d = new Date(ms);
  return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
};
const hm = (s) => {
  const [h, m, x = 0] = s.split(':').map(Number);
  return h * 60 + m + x / 60;
};

const PLACES = {
  mompox: { lat: 9.2417, lon: -74.4264, sunrise: '11:05:23', sunset: '22:40:28', noon: '16:52:36', dawn: '10:42:11', dusk: '23:03:40', alt15: 47.335, az15: 140.132 },
  madrid: { lat: 40.4168, lon: -3.7038, sunrise: '07:30:57', sunset: '16:48:52', noon: '12:09:42', dawn: '06:59:36', dusk: '17:20:13', alt15: 15.030, az15: 219.979 },
  oslo: { lat: 59.91, lon: 10.75, sunrise: '08:13:45', sunset: '14:10:20', noon: '11:11:53', dawn: '07:15:31', dusk: '15:08:33', alt15: -5.215, az15: 230.636 },
};

const start = dayStart('2026-12-15', 0);

for (const [name, p] of Object.entries(PLACES)) {
  test(`posición del sol (${name}, 15:00 UTC)`, () => {
    const s = sunPosition(Date.UTC(2026, 11, 15, 15), p.lat, p.lon);
    near(s.alt, p.alt15, 0.05, 'altura');
    near(s.az, p.az15, 0.05, 'azimut');
  });

  test(`eventos del día (${name})`, () => {
    // Mompox: su día UTC parte la noche; se usa una ventana que empieza a las 06:00 UTC.
    const s0 = name === 'mompox' ? start + 6 * 3600e3 : start;
    const d = dayInfo(s0, s0 + 86400e3, p.lat, p.lon);
    near(minutes(d.rise.ms), hm(p.sunrise), 1, 'amanecer');
    near(minutes(d.set.ms), hm(p.sunset), 1, 'atardecer');
    near(minutes(d.noon.ms), hm(p.noon), 0.5, 'mediodía');
    const civil = d.events.filter((e) => e.h === -6);
    near(minutes(civil[0].ms), hm(p.dawn), 1, 'alba civil');
    near(minutes(civil[1].ms), hm(p.dusk), 1, 'ocaso civil');
  });
}

test('noche polar y sol de medianoche', () => {
  const tromso = dayInfo(start, start + 86400e3, 69.65, 18.96);
  assert.equal(tromso.rise, undefined);
  assert.equal(tromso.polar, 'noche');
  const jun = dayStart('2026-06-21', 0);
  const summer = dayInfo(jun, jun + 86400e3, 69.65, 18.96);
  assert.equal(summer.polar, 'dia');
  assert.equal(summer.daylight, 1440);
});

test('fases de luz', () => {
  assert.equal(phaseOf(-20), 'noche');
  assert.equal(phaseOf(-5), 'azul');
  assert.equal(phaseOf(0), 'dorada');
  assert.equal(phaseOf(30), 'dia');
});

test('sombra', () => {
  const s = shadow(45, 90);
  assert.equal(s.dir, 270);
  near(s.ratio, 1, 1e-9, 'a 45° la sombra mide lo mismo que el objeto');
  near(shadow(10, 0).ratio, 5.671, 0.001, 'a 10°');
  assert.equal(shadow(-1, 0), null);
});

test('ángulos y rumbos', () => {
  assert.equal(angleDiff(350, 10), 20);
  assert.equal(angleDiff(10, 350), -20);
  assert.equal(cardinal(0), 'N');
  assert.equal(cardinal(250), 'OSO');
  assert.equal(cardinal(359), 'N');
  near(smoothAngle(350, 10, 0.5), 0, 1e-9, 'promedio que cruza 0°');
  assert.equal(lightType(0, 180, 30).kind, 'frontal');
  assert.equal(lightType(0, 10, 30).kind, 'contra');
  assert.match(lightType(0, 90, 30).text, /derecha/);
  assert.equal(lightType(0, 90, -1), null);
});

test('rumbo desde DeviceOrientation', () => {
  // Plano, alpha 90 → el borde superior apunta al oeste (alpha crece en sentido antihorario).
  assert.deepEqual(headingFrom(90, 0, 0), { heading: 270, axis: 'top' });
  // Vertical (beta 90), alpha 0 → la cámara mira al norte.
  const v = headingFrom(0, 90, 0);
  assert.equal(v.axis, 'camera');
  near(v.heading % 360, 0, 1e-6, 'cámara al norte');
  near(headingFrom(90, 90, 0).heading, 270, 1e-6, 'cámara al oeste');
});

test('hora local y fechas', () => {
  const tz = -300; // UTC−5 (Colombia)
  const s = dayStart('2026-12-15', tz);
  assert.equal(new Date(s).toISOString(), '2026-12-15T05:00:00.000Z');
  assert.equal(clock(s + 90 * 60e3, tz), '01:30');
  assert.equal(isoDate(s, tz), '2026-12-15');
  assert.equal(isoDate(s - 1, tz), '2026-12-14');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('coordenadas escritas', () => {
  assert.deepEqual(parseCoords('9.2417, -74.4264'), { lat: 9.2417, lon: -74.4264 });
  assert.deepEqual(parseCoords('9,24 N 74,43 O'), { lat: 9.24, lon: -74.43 });
  assert.deepEqual(parseCoords('40.4°N 3.7°W'), { lat: 40.4, lon: -3.7 });
  assert.equal(parseCoords('100, 20'), null);
  assert.equal(parseCoords('hola'), null);
});

test('proyección de la vista de cámara', async () => {
  const { project, sunEV, focalPx } = await import('../js/lib/sol.js');
  const up = { alpha: 0, beta: 90, gamma: 0 }; // vertical, cámara al norte
  const c = project(0, 0, up, 1000);
  assert.ok(c.front);
  near(c.x, 0, 1e-6, 'centro x');
  near(c.y, 0, 1e-6, 'centro y');
  const hi = project(0, 10, up, 1000);
  near(hi.y, -1000 * Math.tan((10 * Math.PI) / 180), 1e-6, '10° arriba');
  const east = project(10, 0, up, 1000);
  near(east.x, 1000 * Math.tan((10 * Math.PI) / 180), 1e-6, '10° a la derecha');
  assert.equal(project(180, 0, up, 1000).front, false);
  // Apaisado (pantalla girada 90°): lo que está arriba en el cielo sigue arriba en pantalla.
  // Girado 90° a la izquierda (borde derecho arriba), cámara al oeste.
  const l = project(270, 10, { alpha: 180, beta: 0, gamma: -90 }, 1000, 90);
  assert.ok(l.front);
  near(l.y, -1000 * Math.tan((10 * Math.PI) / 180), 1e-6, 'apaisado: arriba');
  near(l.x, 0, 1e-6, 'apaisado: centro');
  assert.equal(focalPx(18, 1000), 500);
  assert.equal(sunEV(50), 15);
  near(sunEV(1), 11, 1e-9, 'interpolación');
  assert.equal(sunEV(-10), null);
});
