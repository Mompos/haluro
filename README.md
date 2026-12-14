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

## Pila

- Vite + React 18 + TypeScript
- Tailwind CSS leyendo los tokens del Design System como variables CSS
- lucide-react para iconos
- vite-plugin-pwa (Workbox): todo precacheado, actualización solo cuando el usuario la acepta
- Dexie (IndexedDB) para los datos; Zustand + localStorage para los ajustes
- Rutas por hash (`#/revelar`): sin configurar el servidor, sirve desde cualquier subcarpeta
- Inter y JetBrains Mono empaquetadas localmente (sin Google Fonts: offline real)

## Desarrollo

```bash
npm install
npm run dev       # servidor de desarrollo
npm test          # pruebas (Vitest + fake-indexeddb)
npm run build     # comprobación de tipos + build de producción en dist/
npm run preview   # sirve dist/ con el service worker activo
```

El service worker solo se registra en `build`/`preview`. Para probar en el teléfono hace falta
HTTPS (o `localhost`): la cámara, la brújula y la geolocalización lo exigen.

## Estructura

```
src/
  app/          rutas (5 destinos + ajustes) y enrutado por hash
  components/   cabecera, barra/riel de navegación, controles, capa safelight, aviso PWA
  db/           esquema Dexie y copia de seguridad (exportar/importar JSON)
  features/     una carpeta por módulo
  lib/          avisos (vibración, pitido), wake lock
  state/        ajustes persistentes (tema, atenuación, unidades, rollo activo)
  styles/       tokens.css (los tres temas) e index.css (clases hx-*)
```

## Temas

`<html data-theme="oscuro|claro|safelight">`. Los colores salen de `src/styles/tokens.css`, copia
de los tokens del Design System Haluro. En **safelight** todos los colores son rojo puro sobre
negro y una capa negra ajustable (Ajustes → Atenuación) baja aún más el brillo. Los estados
(seleccionado, activo) se marcan siempre con forma (subrayado, barra, relleno, "SÍ/NO"), nunca
solo con color. Tecla de safelight siempre visible en la cabecera.

> Ninguna pantalla es 100 % segura para papel: haz una prueba de velado con una tira antes de
> confiar en el modo safelight.

## Datos

Todo se guarda en el dispositivo (IndexedDB). Ajustes → Datos permite exportar/importar una copia
JSON y pedir almacenamiento persistente para que el navegador no la borre.
Para añadir tablas, cada módulo sube la versión del esquema en `src/db/db.ts`.
