// Arranque de Haluro: estructura común (cabecera, navegación, capa safelight) y enrutado por hash.
import { changes, getRoll } from './db.js';
import { $, esc, html } from './dom.js';
import { icon } from './icons.js';
import { registerPWA, toast } from './pwa.js';
import { destinations, hrefFor, parseHash, routeById, settingsRoute } from './routes.js';
import { settings } from './store.js';
import { renderAjustes } from './views/ajustes.js';
import { renderArchivo } from './views/archivo.js';
import { renderMedir } from './views/medir.js';
import { renderPlaceholder } from './views/placeholders.js';
import { renderRevelar } from './views/revelar.js';
import { renderSol } from './views/sol.js';
import * as runner from './revelado-run.js';
import { startAvisos } from './sol-avisos.js';

const views = {
  medir: renderMedir,
  sol: renderSol,
  revelar: renderRevelar,
  quimica: renderPlaceholder('quimica'),
  archivo: renderArchivo,
  ajustes: renderAjustes,
};

const THEME_COLOR = { oscuro: '#0b0b0a', claro: '#f7f6f2', safelight: '#000000' };

/** Marca de Haluro: diafragma circular con punto signal. */
const mark = (size = 28) => `
  <svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="10.5" fill="none" stroke="var(--ink)" stroke-width="1.75"/>
    <circle cx="16" cy="16" r="3.75" fill="var(--signal)"/>
    <path d="M16 3.5v4M16 24.5v4M3.5 16h4M24.5 16h4" stroke="var(--ink)" stroke-width="1.5"/>
  </svg>`;

const navItem = (r) => `
  <a class="nav-item" href="${hrefFor(r.id)}" data-route="${r.id}">
    ${icon(r.icon, 22)}<span class="hx-label">${esc(r.label)}</span>
  </a>`;

function shell() {
  return html(`
    <nav class="rail" aria-label="Módulos">
      <div class="rail-mark">${mark()}</div>
      <ul>${destinations.map((d) => `<li>${navItem(d)}</li>`).join('')}</ul>
      <div class="rail-foot">${navItem(settingsRoute)}</div>
    </nav>
    <div class="shell">
      <header class="header">
        <div class="header-row">
          <span class="only-mobile">${mark(24)}</span>
          <h1 class="t-title header-title truncate" data-slot="title"></h1>
          <a class="roll-chip roll-chip--top" href="${hrefFor('archivo')}" title="Rollo activo">
            <span class="hx-label">Rollo</span><span class="hx-num t-data truncate" data-slot="roll">—</span>
          </a>
          <button type="button" class="round-btn safelight-btn" data-action="safelight" aria-pressed="false"></button>
          <a class="round-btn only-mobile" href="${hrefFor('ajustes')}" data-route="ajustes">
            ${icon('settings', 22)}<span class="sr-only">Ajustes</span>
          </a>
        </div>
        <a class="roll-chip roll-chip--line" href="${hrefFor('archivo')}">
          <span class="hx-label">Rollo</span><span class="hx-num t-data truncate" data-slot="roll">Ninguno activo</span>
        </a>
      </header>
      <main class="main" id="main"></main>
    </div>
    <nav class="tabbar" aria-label="Módulos">
      <ul>${destinations.map((d) => `<li>${navItem(d)}</li>`).join('')}</ul>
    </nav>
    <div class="safelight-dim" aria-hidden="true" hidden></div>`);
}

// ---------- Tema y safelight ----------
function applyTheme(st) {
  document.documentElement.dataset.theme = st.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[st.theme]);
  const dim = $('.safelight-dim');
  dim.hidden = st.theme !== 'safelight' || st.safelightDim <= 0;
  dim.style.opacity = st.safelightDim;
  const on = st.theme === 'safelight';
  const btn = $('[data-action="safelight"]');
  btn.setAttribute('aria-pressed', String(on));
  btn.title = on ? 'Salir de safelight' : 'Modo safelight';
  btn.innerHTML = `${icon(on ? 'lightbulb-off' : 'lightbulb', 20)}<span class="sr-only">${
    on ? 'Salir de safelight' : 'Activar safelight'
  }</span>`;
}

// ---------- Rollo activo en la cabecera ----------
async function showActiveRoll() {
  const roll = await getRoll(settings.get().activeRollId);
  document.querySelectorAll('[data-slot="roll"]').forEach((el, i) => {
    el.textContent = roll ? `${roll.name} · ${roll.film} @${roll.shotIso}` : i === 0 ? '—' : 'Ninguno activo';
  });
}

// ---------- Enrutado ----------
let cleanup = null;
function navigate() {
  const id = parseHash(location.hash);
  const route = routeById(id);
  $('[data-slot="title"]').textContent = route.label;
  document.title = `${route.label} · Haluro`;
  document.querySelectorAll('[data-route]').forEach((a) => {
    if (a.dataset.route === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  cleanup?.();
  // Cada vista recibe un contenedor nuevo: sus eventos desaparecen con él.
  const view = document.createElement('div');
  $('#main').replaceChildren(view);
  cleanup = views[id](view) || null;
  window.scrollTo(0, 0);
}

// ---------- Inicio ----------
document.getElementById('app').replaceChildren(shell());
$('[data-action="safelight"]').addEventListener('click', () => settings.toggleSafelight());

let lastRollId = settings.get().activeRollId;
settings.subscribe((st) => {
  applyTheme(st);
  if (st.activeRollId !== lastRollId) {
    lastRollId = st.activeRollId;
    showActiveRoll();
  }
});
changes.addEventListener('change', showActiveRoll);

// Un revelado en marcha se ve desde cualquier módulo: lámpara en el destino Revelar.
let lastRunning = null;
const markRunning = (s) => {
  const running = !!s && s.phase !== 'finished';
  if (running === lastRunning) return;
  lastRunning = running;
  document.querySelectorAll('.nav-item[data-route="revelar"]').forEach((a) => a.toggleAttribute('data-running', running));
};
runner.subscribe(markRunning);
markRunning(runner.getSession());
window.addEventListener('hashchange', navigate);

applyTheme(settings.get());
showActiveRoll();
navigate();
registerPWA();
startAvisos();
// Recordatorio de luz (Sol) mientras la app está abierta.
window.addEventListener('haluro:aviso', (e) =>
  toast(`${e.detail.title} · ${e.detail.body}`, [['Ver', true, () => (location.hash = hrefFor('sol'))], ['Vale', false]]),
);
