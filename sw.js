// Service worker de Haluro: guarda toda la app en caché para que funcione 100 % sin conexión.
// Al cambiar cualquier archivo, sube VERSION: así el navegador descarga la versión nueva
// y la app ofrece "Actualizar" (ver js/pwa.js).

const VERSION = 'haluro-v0.7.0';

// Todo lo que la app necesita. tests/sw.test.js comprueba que la lista esté completa.
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/fonts.css',
  './css/tokens.css',
  './css/app.css',
  './js/app.js',
  './js/db.js',
  './js/dom.js',
  './js/feedback.js',
  './js/icons.js',
  './js/pwa.js',
  './js/revelado-run.js',
  './js/lib/exif.js',
  './js/lib/exposicion.js',
  './js/lib/medicion.js',
  './js/lib/revelado.js',
  './js/lib/luna.js',
  './js/lib/sol.js',
  './js/routes.js',
  './js/sol-avisos.js',
  './js/store.js',
  './js/wakelock.js',
  './js/views/ajustes.js',
  './js/views/archivo.js',
  './js/views/medir.js',
  './js/views/placeholders.js',
  './js/views/revelar.js',
  './js/views/sol.js',
  './js/views/sol-ar.js',
  './fonts/inter-latin-400-normal.woff2',
  './fonts/inter-latin-600-normal.woff2',
  './fonts/jetbrains-mono-latin-400-normal.woff2',
  './fonts/jetbrains-mono-latin-500-normal.woff2',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// La página pide activar la versión nueva solo cuando el usuario pulsa "Actualizar".
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

// Primero la caché; si no está, la red. Las navegaciones caen en index.html (rutas #/…).
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(req).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())),
    ),
  );
});
