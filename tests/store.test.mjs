import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampDim, createSettings, STORAGE_KEY } from '../js/store.js';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};

test('safelight recuerda el tema de día al salir', () => {
  const s = createSettings(memoryStorage());
  s.setTheme('claro');
  s.toggleSafelight();
  assert.equal(s.get().theme, 'safelight');
  s.toggleSafelight();
  assert.equal(s.get().theme, 'claro');
});

test('guarda en el almacenamiento y lo vuelve a leer', () => {
  const storage = memoryStorage();
  createSettings(storage).set('tempUnit', 'F');
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).tempUnit, 'F');
  assert.equal(createSettings(storage).get().tempUnit, 'F');
});

test('avisa a los suscriptores', () => {
  const s = createSettings(memoryStorage());
  let seen = null;
  const off = s.subscribe((st) => (seen = st.sound));
  s.set('sound', false);
  assert.equal(seen, false);
  off();
  s.set('sound', true);
  assert.equal(seen, false);
});

test('restablecer conserva el rollo activo', () => {
  const s = createSettings(memoryStorage());
  s.set('activeRollId', 7);
  s.setTheme('claro');
  s.reset();
  assert.equal(s.get().theme, 'oscuro');
  assert.equal(s.get().activeRollId, 7);
});

test('limita la atenuación a 0–0.85', () => {
  assert.equal(clampDim(-1), 0);
  assert.equal(clampDim(2), 0.85);
  assert.equal(clampDim(0.4), 0.4);
});
