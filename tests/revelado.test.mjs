// Fórmulas del temporizador de revelado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  agitationAt,
  exhaustionFactor,
  fmtTime,
  parseTime,
  planProcess,
  PRESETS,
  pushStops,
  stageCues,
  tempFactor,
  tempOutOfRange,
} from '../js/lib/revelado.js';

const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

test('Ilford: reproduce el ejemplo publicado (12 min a 20 °C)', () => {
  near(12 * tempFactor('ilford', 20), 12);
  near(12 * tempFactor('ilford', 23), 8.5);
  near(12 * tempFactor('ilford', 16), 17);
});

test('Kodak: pasa por los puntos de la tabla de D-76 y es monótona', () => {
  near(8 * tempFactor('kodak', 18), 9);
  near(8 * tempFactor('kodak', 21), 7.5);
  near(8 * tempFactor('kodak', 24), 5.5);
  let prev = Infinity;
  for (let t = 16; t <= 26; t += 0.5) {
    const f = tempFactor('kodak', t);
    assert.ok(f < prev);
    prev = f;
  }
});

test('sin compensar y rangos', () => {
  assert.equal(tempFactor('none', 30), 1);
  assert.ok(tempOutOfRange('ilford', 25));
  assert.ok(!tempOutOfRange('ilford', 22));
  assert.ok(!tempOutOfRange('none', 39));
});

test('agotamiento: escalones', () => {
  assert.equal(exhaustionFactor(null, 5), 1);
  near(exhaustionFactor({ pct: 2, every: 1 }, 3), 1.06, 1e-9);
  assert.equal(exhaustionFactor({ pct: 15, every: 4 }, 3), 1);
  near(exhaustionFactor({ pct: 15, every: 4 }, 4), 1.15, 1e-9);
  near(exhaustionFactor({ pct: 15, every: 4 }, 9), 1.3, 1e-9);
});

test('plan: solo se compensa la etapa marcada y se redondea a 5 s', () => {
  const ilford = PRESETS.find((p) => p.id === 'ilford-hp5-ddx');
  const plan = planProcess(ilford, { temp: 23 });
  const dev = plan.find((s) => s.comp);
  assert.equal(dev.secs % 5, 0);
  near(dev.secs, 540 * (8.5 / 12), 5);
  assert.equal(plan.find((s) => s.id === 'fix').secs, 180);
  const cs41 = PRESETS.find((p) => p.id === 'cs41');
  assert.equal(planProcess(cs41, { temp: 39, rollsDone: 5 }).find((s) => s.comp).secs, 230); // 210 × 1,10 = 231 → 230
});

test('avisos de agitación estilo Ilford', () => {
  const cues = stageCues({ secs: 300, drain: 10, agit: { initial: 10, every: 60, length: 10, inv: 4 } });
  assert.deepEqual(
    cues.map((c) => `${c.type}@${c.at}`),
    ['agit@0', 'agit@60', 'agit@120', 'agit@180', 'agit@240', 'drain@290', 'end@300'],
  );
  assert.equal(agitationAt(cues, 65).active.at, 60);
  assert.equal(agitationAt(cues, 75).active, null);
  assert.equal(agitationAt(cues, 75).next.at, 120);
});

test('stand: una agitación a mitad', () => {
  const cues = stageCues({ secs: 3600, drain: 10, agit: { initial: 30, every: 1800, length: 10 } });
  assert.deepEqual(cues.filter((c) => c.type === 'agit').map((c) => c.at), [0, 1800]);
});

test('formato y lectura de tiempos', () => {
  assert.equal(fmtTime(570), '9:30');
  assert.equal(fmtTime(3600), '60:00');
  assert.equal(parseTime('9:30'), 570);
  assert.equal(parseTime('9'), 540);
  assert.equal(parseTime('9,5'), 570);
  assert.equal(parseTime('0:10'), 10);
  assert.equal(parseTime('abc'), null);
});

test('push en pasos', () => {
  assert.equal(pushStops(400, 1600), 2);
  assert.equal(pushStops(400, 200), -1);
  assert.equal(pushStops(400, 400), 0);
});
