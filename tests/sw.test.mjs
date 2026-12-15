// Comprueba que el service worker guarde en caché todos los archivos de la app, y solo archivos que existen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const listed = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean);

const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [relative(root, p)];
  });

test('cada archivo listado existe', () => {
  for (const f of listed) assert.ok(existsSync(join(root, f)), `falta ${f}`);
});

test('todos los archivos de la app están en la caché', () => {
  const app = ['css', 'js', 'fonts', 'icons', 'data']
    .flatMap((d) => walk(join(root, d)))
    .filter((f) => !f.endsWith('.txt'));
  for (const f of [...app, 'index.html', 'manifest.webmanifest']) {
    assert.ok(listed.includes(f), `${f} no está en ASSETS de sw.js`);
  }
});
