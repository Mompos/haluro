// Pantallas de espera para los módulos que llegarán en sus propios PR.
import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { routeById } from '../routes.js';

const pending = {
  quimica: [
    'Diluciones exactas (Rodinal 1+25/1+50/1+100, D-76 1+1, XTOL) por volumen de tanque.',
    'Recetario escalable: Caffenol, MQ, fijadores, viradores, cianotipia, colodión.',
    'Orden de disolución y notas de seguridad.',
  ],
};

export function renderPlaceholder(id) {
  return (main) => {
    const route = routeById(id);
    main.innerHTML = `
      <section class="panel stack">
        <div class="module-head">
          ${icon(route.icon, 28)}
          <div>
            <p class="hx-label">Módulo en construcción</p>
            <h2 class="t-heading">${esc(route.hint)}</h2>
          </div>
        </div>
        <ul class="todo">
          ${pending[id].map((t) => `<li><span class="lamp" aria-hidden="true"></span>${esc(t)}</li>`).join('')}
        </ul>
      </section>`;
  };
}
