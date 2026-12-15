import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evFromSettings, FILMS, fmtStops, fmtTime, matchFilm, nearestIndex, reciprocity, solve, T_SCALE } from '../js/lib/exposicion.js';
import { meter } from '../js/lib/medicion.js';

const film = (id) => FILMS.find((f) => f.id === id);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('EV de f/16 a 1/125 con ISO 100 ≈ 15 (Sunny 16)', () => {
  near(evFromSettings(16, 1 / 125, 100), 15, 0.05, 'EV');
  near(evFromSettings(16, 1 / 500, 400), 15, 0.05, 'EV a ISO 400');
});

test('el triángulo resuelve tiempo o apertura con la misma exposición', () => {
  const a = solve({ ev100: 15, iso: 400, comp: 0, mode: 'A', N: 16, t: 0 });
  near(a.t, 1 / 512, 1e-6, 'tiempo');
  const s = solve({ ev100: 15, iso: 100, comp: 0, mode: 'S', N: 0, t: 1 / 128 });
  near(s.N, 16, 0.01, 'apertura');
  const c = solve({ ev100: 15, iso: 100, comp: 1, mode: 'A', N: 16, t: 0 });
  near(c.t, 2 / 128, 1e-6, '+1 paso de compensación dobla el tiempo');
});

test('reciprocidad: Ilford Tm^p y tablas Kodak', () => {
  near(reciprocity(film('hp5'), 10).tc, 10 ** 1.31, 0.01, 'HP5 10 s');
  assert.equal(reciprocity(film('hp5'), 0.5).tc, 0.5);
  near(reciprocity(film('trix'), 1).tc, 2, 1e-9, 'Tri-X 1 s');
  near(reciprocity(film('trix'), 10).tc, 50, 1e-9, 'Tri-X 10 s');
  near(reciprocity(film('trix'), 100).tc, 1200, 1e-6, 'Tri-X 100 s');
  assert.equal(reciprocity(film('trix'), 10).dev, -20);
  near(reciprocity(film('tmy'), 100).tc, 300, 1e-6, 'T-Max 400 100 s');
  assert.equal(reciprocity(film('none'), 30).tc, 30);
});

test('formatos de tiempo y pasos', () => {
  assert.equal(fmtTime(1 / 125), '1/125');
  assert.equal(fmtTime(299.99), '5′00"');
  assert.equal(fmtStops(1 / 3), '+⅓');
  assert.equal(fmtStops(-4 / 3), '−1⅓');
  assert.equal(fmtStops(0), '±0');
  assert.equal(T_SCALE[nearestIndex(T_SCALE, 1 / 144)], 1 / 160);
});

test('reconoce la película del rollo por su nombre', () => {
  assert.equal(matchFilm('Ilford HP5 Plus')?.id, 'hp5');
  assert.equal(matchFilm('Kodak Tri-X 400')?.id, 'trix');
  assert.equal(matchFilm('Portra 400')?.id, 'portra400');
  assert.equal(matchFilm('CineStill 800T')?.id, 'cs800t');
  assert.equal(matchFilm('Fomapan 100'), null);
});

test('medición: gris medio sRGB 118 da Δ ≈ 0 y blanco 240 ≈ +2,3 pasos', () => {
  const img = (v, w = 20, h = 15) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(v) });
  near(meter(img(118), { mode: 'center' }).stops, 0, 0.03, 'gris');
  near(meter(img(240), { mode: 'spot', spot: { x: 0.5, y: 0.5 } }).stops, 2.27, 0.03, 'blanco');
});
