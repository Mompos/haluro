import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinations, parseHash } from '../js/routes.js';

test('tiene exactamente los cinco destinos en orden', () => {
  assert.deepEqual(destinations.map((d) => d.id), ['medir', 'sol', 'revelar', 'quimica', 'archivo']);
});

test('interpreta el hash y cae en Medir si no lo conoce', () => {
  assert.equal(parseHash('#/revelar'), 'revelar');
  assert.equal(parseHash('#/ajustes'), 'ajustes');
  assert.equal(parseHash('#/quimica/rodinal'), 'quimica');
  assert.equal(parseHash(''), 'medir');
  assert.equal(parseHash('#/nada'), 'medir');
});
