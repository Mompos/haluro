# Haluro

PWA offline para el flujo completo de la fotografía analógica: medir la luz, seguir el sol,
revelar, preparar químicos y llevar el archivo de rollos. Funciona sin conexión después de la
primera visita, en el teléfono y en el escritorio.

> "Haluro" es un nombre provisional (por los haluros de plata de la emulsión).

## Módulos

| Destino | Qué hace | Estado |
| --- | --- | --- |
| **Medir** | Exposímetro por cámara, EV, triángulo de exposición, reciprocidad | pendiente |
| **Sol** | Posición y trayectoria solar, horas doradas/azules, sombras | pendiente |
| **Revelar** | Temporizador multietapa, agitación, compensación por temperatura | pendiente |
| **Química** | Diluciones y recetario escalable | pendiente |
| **Archivo** | Rollos (rollo activo compartido), fichas, diagnóstico | rollos ✓ |
| Ajustes | Tema, safelight, avisos, unidades, copia de seguridad | ✓ |

Cada módulo llega en su propio PR.

## Cómo está hecha

HTML, CSS y JavaScript puro. Sin React, sin npm y sin compilar: lo que está en el repo es
exactamente lo que corre en el navegador.

- **HTML**: `index.html` es la única página. Cada pantalla se dibuja con JavaScript.
- **CSS**: `css/tokens.css` (colores y medidas del Design System para los tres temas),
  `css/app.css` (componentes) y `css/fonts.css` (Inter y JetBrains Mono locales).
- **JavaScript**: módulos nativos (`<script type="module">`), un archivo por responsabilidad.
- **Datos**: IndexedDB nativo (`js/db.js`); los ajustes, en localStorage (`js/store.js`).
- **Offline**: `sw.js` (service worker escrito a mano) guarda todos los archivos en caché.
- **Rutas** por hash (`#/revelar`): sin configurar el servidor, sirve desde cualquier carpeta.
- Iconos [Lucide](https://lucide.dev) copiados como SVG en `js/icons.js`.

## Abrirla en tu computador

Los módulos de JavaScript no cargan con doble clic (`file://`); hace falta un servidor local
cualquiera, desde la carpeta del repo:

```bash
python3 -m http.server 8000      # o: npx serve
# abre http://localhost:8000
```

Para el teléfono hace falta HTTPS (GitHub Pages, por ejemplo): la cámara, la brújula, la
geolocalización y el modo sin conexión lo exigen.

## Pruebas

```bash
node --test tests/*.test.mjs
```

No instalan nada: usan el ejecutor de pruebas que trae Node 22. Comprueban las rutas, los ajustes
y que `sw.js` tenga en caché todos los archivos de la app.

## Estructura

```
index.html              la página
manifest.webmanifest    nombre, iconos y colores para instalarla
sw.js                   service worker (lista de archivos en caché y VERSION)
css/                    tokens.css · app.css · fonts.css
js/
  app.js                arranque: cabecera, navegación, tema, rutas
  routes.js             los 5 destinos + Ajustes
  store.js              ajustes persistentes (tema, atenuación, unidades, rollo activo)
  db.js                 IndexedDB: rollos y copia de seguridad
  dom.js                utilidades de plantillas (escape, segmentos, interruptores)
  feedback.js           vibración y pitido
  wakelock.js           pantalla encendida
  pwa.js                registro del service worker y aviso de actualización
  icons.js              iconos SVG
  views/                una pantalla por archivo
fonts/  icons/          archivos estáticos
tests/                  pruebas con node:test
```

**Al cambiar o añadir un archivo**, súmalo a `ASSETS` en `sw.js` y sube `VERSION`. Si no, el
teléfono sigue usando la versión vieja guardada. La prueba `tests/sw.test.mjs` avisa si falta alguno.

## Temas

`<html data-theme="oscuro|claro|safelight">`. En **safelight** todos los colores son rojo puro
sobre negro, y una capa negra ajustable (Ajustes → Atenuación) baja aún más el brillo. Los estados
(seleccionado, activo) se marcan siempre con forma (subrayado, barra, relleno, "SÍ/NO"), nunca
solo con color. La tecla de safelight está siempre visible en la cabecera.

> Ninguna pantalla es 100 % segura para papel: haz una prueba de velado con una tira antes de
> confiar en el modo safelight.

## Datos

Todo se guarda en el dispositivo (IndexedDB). Ajustes → Datos permite exportar e importar una copia
JSON y pedir almacenamiento persistente para que el navegador no la borre. Para añadir un almacén,
sube `DB_VERSION` en `js/db.js` y créalo en `upgrade()`.
