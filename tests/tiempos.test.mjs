// Tabla de tiempos: datos, búsqueda y conversión en proceso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planProcess } from '../js/lib/revelado.js';
import { parseMinutes, processFromRow, search, standardAgit, timeFor } from '../js/lib/tiempos.js';

const data = JSON.parse(readFileSync(new URL('../data/tiempos.json', import.meta.url), 'utf8'));
const rows = data.rows;

test('la tabla trae los tres reveladores y filas válidas', () => {
  const devs = new Set(rows.map((r) => r.d));
  for (const d of ['D-76', 'Rodinal', 'STANDARD']) assert.ok(devs.has(d), d);
  assert.ok(rows.length > 1900);
  for (const r of rows) assert.ok(r.t.some((v) => parseMinutes(v)), `${r.f} ${r.d} sin tiempo`);
});

test('minutos y rangos', () => {
  assert.deepEqual(parseMinutes('9.5'), { secs: 570, range: null });
  assert.deepEqual(parseMinutes('9-10'), { secs: 570, range: [540, 600] });
  assert.equal(parseMinutes(null), null);
});

test('HP5+ en D-76 1+1 a EI 400 = 13 min (Massive Dev Chart)', () => {
  const hit = search(rows, { q: 'Ilford HP5 Plus', dev: 'D-76', ei: 400, onlyEi: true }).find((r) => r.dl === '1+1');
  assert.equal(timeFor(hit, '135').secs, 13 * 60);
});

test('búsqueda: EI del rollo primero', () => {
  const res = search(rows, { q: 'hp5', dev: 'Rodinal', ei: 800 });
  assert.equal(parseInt(res[0].ei, 10), 800);
});

test('fila a 24 °C se refiere a 20 °C y vuelve al tiempo publicado a 24 °C', () => {
  const row = rows.find((r) => r.f === 'Ilford HP5+' && r.d === 'Rodinal' && r.dl === '1+50' && r.ei === '400' && r.c === 24);
  const p = processFromRow(row, '135');
  const dev = planProcess(p, { temp: 24 }).find((s) => s.comp);
  assert.ok(Math.abs(dev.secs - 7.25 * 60) <= 10, String(dev.secs));
});

test('STANDARD usa su propia tabla de temperatura', () => {
  const row = rows.find((r) => r.d === 'STANDARD' && r.f === 'Ilford HP5 +');
  const p = processFromRow(row, '120');
  assert.equal(p.tempModel, 'tabla');
  const at = (t) => planProcess(p, { temp: t }).find((s) => s.comp).secs;
  assert.equal(at(20), 600);
  assert.equal(at(22), 480);
  assert.equal(at(24), 390);
  assert.equal(p.stages.length, 8);
});

test('agitación STANDARD según el tiempo', () => {
  assert.equal(standardAgit(150).initial, 150);
  assert.equal(standardAgit(300).every, 30);
  assert.equal(standardAgit(600).every, 60);
});
