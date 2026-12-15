// Ajustes: tema, safelight, avisos, unidades y copia de seguridad.
import { exportAll, importAll, requestPersistence } from '../db.js';
import { $, $$, esc, segment, setSegment, setToggle, toggle } from '../dom.js';
import { beep, canVibrate, vibrate } from '../feedback.js';
import { icon } from '../icons.js';
import { clampDim, SAFELIGHT_DIM_MAX, settings } from '../store.js';

export const APP_VERSION = '0.6.0';

const panel = (label, title, body) => `
  <section class="panel">
    <div><p class="hx-label">${esc(label)}</p><h2 class="t-heading">${esc(title)}</h2></div>
    ${body}
  </section>`;

export function renderAjustes(main) {
  const s = settings.get();
  main.innerHTML = `
    <div class="stack">
      ${panel('Tema', 'Pantalla', `
        <div class="field"><span class="hx-label">Tema</span>
          ${segment('theme', s.theme, [['oscuro', 'Oscuro'], ['claro', 'Claro'], ['safelight', 'Safelight']])}
          <span class="t-caption muted">Safelight: solo rojo puro, para cuarto oscuro con papel ortocromático.</span>
        </div>
        <label class="field">
          <span class="hx-label" data-slot="dim-label"></span>
          <input class="range" type="range" name="dim" min="0" max="${SAFELIGHT_DIM_MAX}" step="0.05" value="${s.safelightDim}">
          <span class="t-caption muted">Capa negra encima de todo en safelight. Prueba siempre con una tira de papel antes de confiar en ella.</span>
        </label>`)}

      ${panel('Temporizador y medición', 'Avisos', `
        <div class="divided">
          ${toggle('vibration', s.vibration, 'Vibración', canVibrate() ? 'Agitación y fin de etapa.' : 'Este navegador no permite vibrar (iPhone, escritorio).')}
          ${toggle('sound', s.sound, 'Sonido', 'Pitidos generados, sin archivos.')}
          ${toggle('keepAwake', s.keepAwake, 'Mantener pantalla encendida', 'Mientras corre un temporizador o se mide.')}
        </div>
        <div><button type="button" class="key" data-action="test">Probar aviso</button></div>`)}

      ${panel('Química y revelado', 'Unidades', `
        <div class="field"><span class="hx-label">Temperatura</span>
          ${segment('tempUnit', s.tempUnit, [['C', '°C'], ['F', '°F']])}
        </div>`)}

      ${panel('Copia de seguridad', 'Datos', `
        <dl class="kv t-data">
          <dt class="hx-label">Uso local</dt><dd class="hx-num" data-slot="usage">—</dd>
          <dt class="hx-label">Almacenamiento persistente</dt><dd class="hx-num" data-slot="persisted">—</dd>
        </dl>
        <button type="button" class="key key--block" data-action="persist" hidden>Pedir que el navegador no borre los datos</button>
        <div class="grid-2">
          <button type="button" class="key" data-action="export">${icon('download', 18)} Exportar</button>
          <button type="button" class="key" data-action="import">${icon('upload', 18)} Importar</button>
          <input type="file" accept="application/json,.json" hidden>
        </div>
        <p class="t-caption muted" role="status" data-slot="msg"></p>`)}

      ${panel('Ajustes', 'Restablecer', `
        <p class="muted">Vuelve a los valores de fábrica. No borra rollos ni datos.</p>
        <div><button type="button" class="key" data-action="reset">${icon('rotate-ccw', 18)} Restablecer ajustes</button></div>`)}

      <p class="hx-num t-caption faint footer-note">Haluro ${APP_VERSION} · todo se guarda en este dispositivo</p>
    </div>`;

  const dim = $('input[name="dim"]', main);
  const dimLabel = $('[data-slot="dim-label"]', main);
  const msg = $('[data-slot="msg"]', main);
  const fileInput = $('input[type="file"]', main);

  // Reflejar en pantalla cualquier cambio de ajustes (también los de la tecla safelight de la cabecera).
  const sync = (st) => {
    setSegment($('[data-segment="theme"]', main), st.theme);
    setSegment($('[data-segment="tempUnit"]', main), st.tempUnit);
    $$('[data-toggle]', main).forEach((t) => setToggle(t, st[t.dataset.toggle]));
    dim.value = st.safelightDim;
    dimLabel.textContent = `Atenuación safelight · ${Math.round(st.safelightDim * 100)} %`;
  };
  sync(s);
  const unsubscribe = settings.subscribe(sync);

  main.addEventListener('click', async (e) => {
    const segBtn = e.target.closest('[data-segment] button');
    if (segBtn) {
      const key = segBtn.parentElement.dataset.segment;
      if (key === 'theme') settings.setTheme(segBtn.dataset.value);
      else settings.set(key, segBtn.dataset.value);
      return;
    }
    const tg = e.target.closest('[data-toggle]');
    if (tg) {
      const key = tg.dataset.toggle;
      settings.set(key, !settings.get()[key]);
      return;
    }
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'test') {
      beep();
      vibrate([120, 80, 120]);
    } else if (action === 'reset') {
      settings.reset();
    } else if (action === 'export') {
      const data = await exportAll();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `haluro-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      msg.textContent = 'Copia exportada.';
    } else if (action === 'import') {
      fileInput.click();
    } else if (action === 'persist') {
      showPersisted(await requestPersistence());
    }
  });

  dim.addEventListener('input', () => settings.set('safelightDim', clampDim(dim.value)));

  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f) return;
    try {
      await importAll(JSON.parse(await f.text()));
      msg.textContent = 'Copia importada.';
    } catch (err) {
      msg.textContent = err instanceof Error ? err.message : 'No se pudo importar.';
    }
  });

  const showPersisted = (p) => {
    $('[data-slot="persisted"]', main).textContent = p == null ? '—' : p ? 'SÍ' : 'NO';
    $('[data-action="persist"]', main).hidden = p !== false;
  };
  navigator.storage?.persisted?.().then(showPersisted);
  navigator.storage?.estimate?.().then((est) => {
    if (est.usage != null) $('[data-slot="usage"]', main).textContent = `${(est.usage / 1024 / 1024).toFixed(1)} MB`;
  });

  return unsubscribe;
}
