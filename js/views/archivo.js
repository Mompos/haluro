// Archivo (versión esqueleto): rollos en IndexedDB y elección del rollo activo.
// Las fichas de películas, tiempos base y diagnóstico llegarán en el PR del módulo Archivo.
import { addRoll, changes, deleteRoll, listRolls } from '../db.js';
import { $, $$, esc, segment, setSegment } from '../dom.js';
import { icon } from '../icons.js';
import { settings } from '../store.js';

const statusLabel = { 'en-camara': 'En cámara', expuesto: 'Expuesto', revelado: 'Revelado' };
const processLabel = { bn: 'B/N', c41: 'C-41', e6: 'E-6', otro: 'Otro' };

export function renderArchivo(main) {
  main.innerHTML = `
    <div class="stack stack-wide">
      <section class="panel">
        <div class="panel-head">
          <div>
            <p class="hx-label">Rollos</p>
            <h2 class="t-heading">Tus rollos</h2>
          </div>
          <button type="button" class="key key--primary" data-action="new">${icon('plus', 18)} Nuevo rollo</button>
        </div>
        <div data-slot="form"></div>
        <p class="muted" data-slot="empty" hidden>
          Aún no hay rollos. Crea uno y márcalo como activo: los demás módulos lo usarán para el ISO y el proceso.
        </p>
        <ul class="rolls" data-slot="list"></ul>
      </section>
      <section class="panel">
        <div>
          <p class="hx-label">Próximamente</p>
          <p class="muted">Fichas técnicas de películas y reveladores, tiempos base y guía de diagnóstico de negativos.</p>
        </div>
      </section>
    </div>`;

  const list = $('[data-slot="list"]', main);
  const empty = $('[data-slot="empty"]', main);
  const formSlot = $('[data-slot="form"]', main);
  const newBtn = $('[data-action="new"]', main);

  async function refresh() {
    const rolls = await listRolls();
    const active = settings.get().activeRollId;
    empty.hidden = rolls.length > 0 || !!formSlot.firstChild;
    list.innerHTML = rolls.map((r) => rollRow(r, r.id === active)).join('');
  }

  newBtn.addEventListener('click', () => {
    newBtn.hidden = true;
    empty.hidden = true;
    openForm(formSlot, (id) => {
      formSlot.innerHTML = '';
      newBtn.hidden = false;
      if (id != null) settings.set('activeRollId', id);
      refresh();
    });
  });

  list.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const li = btn.closest('[data-id]');
    const id = Number(li.dataset.id);
    const active = settings.get().activeRollId;
    switch (btn.dataset.action) {
      case 'activate':
        settings.set('activeRollId', id === active ? null : id);
        refresh();
        break;
      case 'ask-delete':
        $('[data-slot="actions"]', li).innerHTML = `
          <button type="button" class="key key--danger" data-action="delete">Borrar</button>
          <button type="button" class="key" data-action="cancel">No</button>`;
        break;
      case 'cancel':
        refresh();
        break;
      case 'delete':
        if (id === active) settings.set('activeRollId', null);
        await deleteRoll(id);
        break;
    }
  });

  const onChange = () => refresh();
  changes.addEventListener('change', onChange);
  refresh();
  return () => changes.removeEventListener('change', onChange);
}

function rollRow(r, active) {
  const iso = r.shotIso !== r.boxIso ? `ISO ${r.boxIso} → ${r.shotIso}` : `ISO ${r.boxIso}`;
  return `
    <li class="roll" data-id="${r.id}">
      <button type="button" class="roll-pick" data-action="activate" aria-pressed="${active}"
        title="${active ? 'Rollo activo (tocar para quitar)' : 'Marcar como activo'}">
        ${active ? icon('check', 20) : '<span class="lamp" style="border-color:currentColor"></span>'}
        <span class="sr-only">${active ? 'Activo' : 'Activar'}</span>
      </button>
      <div class="roll-main">
        <p class="t-heading truncate">${esc(r.name)}</p>
        <p class="hx-num t-data muted">${esc(r.film)} · ${esc(r.format)} · ${iso} · ${
          processLabel[r.process] ?? esc(r.process)
        } · ${statusLabel[r.status] ?? esc(r.status)}</p>
      </div>
      <span class="row" data-slot="actions">
        <button type="button" class="icon-btn" data-action="ask-delete">
          ${icon('trash', 18)}<span class="sr-only">Borrar ${esc(r.name)}</span>
        </button>
      </span>
    </li>`;
}

function openForm(slot, onDone) {
  slot.innerHTML = `
    <form class="grid-2" style="padding-top:var(--space-4);border-top-width:1px">
      <label class="field"><span class="hx-label">Nombre</span>
        <input class="input" name="name" placeholder="Viaje, encargo…" autocomplete="off"></label>
      <label class="field"><span class="hx-label">Película</span>
        <input class="input" name="film" value="Ilford HP5 Plus" required></label>
      <label class="field"><span class="hx-label">ISO nominal</span>
        <input class="input hx-num" name="boxIso" type="number" inputmode="numeric" min="1" max="25600" value="400" required></label>
      <label class="field"><span class="hx-label">ISO de disparo (push/pull)</span>
        <input class="input hx-num" name="shotIso" type="number" inputmode="numeric" min="1" max="25600" value="400" required></label>
      <div class="field"><span class="hx-label">Formato</span>
        ${segment('format', '135', [['135'], ['120'], ['4x5'], ['8x10']])}</div>
      <div class="field"><span class="hx-label">Proceso</span>
        ${segment('process', 'bn', [['bn', 'B/N'], ['c41', 'C-41'], ['e6', 'E-6']])}</div>
      <div class="row span-2">
        <button type="submit" class="key key--primary">Guardar y activar</button>
        <button type="button" class="key" data-action="cancel-form">Cancelar</button>
      </div>
    </form>`;

  const form = $('form', slot);
  const values = { format: '135', process: 'bn' };
  $$('[data-segment]', form).forEach((seg) =>
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      values[seg.dataset.segment] = b.dataset.value;
      setSegment(seg, b.dataset.value);
    }),
  );
  // Si el ISO de disparo iba igual al nominal, lo sigue.
  const box = form.elements.boxIso;
  const shot = form.elements.shotIso;
  let prevBox = box.value;
  box.addEventListener('input', () => {
    if (shot.value === prevBox) shot.value = box.value;
    prevBox = box.value;
  });

  $('[data-action="cancel-form"]', form).addEventListener('click', () => onDone(null));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = form.elements;
    const id = await addRoll({
      name: f.name.value.trim() || `Rollo ${new Date().toLocaleDateString('es')}`,
      film: f.film.value.trim(),
      boxIso: Number(f.boxIso.value),
      shotIso: Number(f.shotIso.value),
      format: values.format,
      process: values.process,
      status: 'en-camara',
    });
    onDone(id);
  });
  form.elements.name.focus();
}
