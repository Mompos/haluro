// La luna contra referencias: astral 3 (salida, puesta, posición) y efemérides de fases de 2026-27.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moonIllumination, moonPosition, moonTimes, nextPhase, phaseName } from '../js/lib/luna.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const t = Date.UTC(2026, 11, 15, 15);
const day = Date.UTC(2026, 11, 15);

test('posición de la luna (Madrid, 15:00 UTC)', () => {
  const p = moonPosition(t, 40.4168, -3.7038);
  near(p.az, 142.37, 2.5, 'azimut');
  near(p.alt, 33.3, 1.5, 'altura');
});

test('salida y puesta de la luna', () => {
  const m = moonTimes(day, day + 86400e3, 40.4168, -3.7038);
  near(m.rise.ms, Date.UTC(2026, 11, 15, 11, 31), 8 * 60e3, 'salida Madrid');
  near(m.set.ms, Date.UTC(2026, 11, 15, 22, 54), 8 * 60e3, 'puesta Madrid');
  const k = moonTimes(day, day + 86400e3, 9.2417, -74.4264);
  near(k.rise.ms, Date.UTC(2026, 11, 15, 15, 55), 8 * 60e3, 'salida Mompox');
});

test('fases', () => {
  const il = moonIllumination(t);
  assert.equal(phaseName(il.phase), 'Creciente');
  near(il.fraction, 0.35, 0.05, 'iluminación');
  // Luna llena 24-12-2026 01:28 UTC; luna nueva 07-01-2027 20:24 UTC.
  near(nextPhase(t, 0.5), Date.UTC(2026, 11, 24, 1, 28), 3 * 3600e3, 'llena');
  near(nextPhase(t, 0), Date.UTC(2027, 0, 7, 20, 24), 3 * 3600e3, 'nueva');
  assert.equal(phaseName(0.5), 'Luna llena');
  assert.equal(phaseName(0.99), 'Luna nueva');
});
