// Revelar: temporizador multietapa con agitación, compensación por temperatura y
// agotamiento, integrado con el rollo activo. La cuenta vive en ../revelado-run.js.
import { changes, getRoll, kvGet, kvSet } from '../db.js';
import { $, $$, esc, segment, setSegment, setToggle, toggle } from '../dom.js';
import { icon } from '../icons.js';
import {
  agitationAt,
  agitSummary,
  BASE_TEMP,
  bathExhausted,
  cToF,
  clone,
  exhaustionFactor,
  fmtTime,
  fToC,
  KIND_LABEL,
  parseTime,
  planProcess,
  PRESETS,
  pushStops,
  TEMP_MODELS,
  tempFactor,
  tempOutOfRange,
  tempRange,
} from '../lib/revelado.js';
import { COL_LABEL, DATA_URL, developers, eiOf, processFromRow, search, timeFor } from '../lib/tiempos.js';
import * as runner from '../revelado-run.js';
import { settings } from '../store.js';

const PROCS_KEY = 'revelar.procesos';

// Tabla de tiempos: se carga una vez (el service worker la guarda para usarla sin conexión).
let tablePromise = null;
const loadTable = () =>
  (tablePromise ??= fetch(DATA_URL)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null));
const UI_KEY = 'haluro.revelar.ui';

// ---------- Estado de la pantalla de preparación (se recuerda entre visitas) ----------
const readUI = () => {
  try {
    return { procId: null, tempC: BASE_TEMP, batch: 1, ...JSON.parse(localStorage.getItem(UI_KEY) || '{}') };
  } catch {
    return { procId: null, tempC: BASE_TEMP, batch: 1 };
  }
};
const writeUI = (ui) => {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(ui));
  } catch {
    /* sin almacenamiento */
  }
};

const fmtNum = (n, d = 2) => n.toLocaleString('es', { minimumFractionDigits: d, maximumFractionDigits: d });
const showTemp = (c) => {
  const u = settings.get().tempUnit;
  return u === 'F' ? `${fmtNum(cToF(c), 1)} °F` : `${fmtNum(c, 1)} °C`;
};
const stepper = (name, value, label) => `
  <div class="field"><span class="hx-label">${esc(label)}</span>
    <div class="stepper" data-stepper="${name}">
      <button type="button" class="key" data-step="-1" aria-label="Menos">${icon('minus', 20)}</button>
      <output class="hx-num t-readout-md">${value}</output>
      <button type="button" class="key" data-step="1" aria-label="Más">${icon('plus', 20)}</button>
    </div>
  </div>`;

export function renderRevelar(main) {
  let procs = [];
  let baths = {};
  let roll = null;
  let ui = readUI();
  let editing = null; // copia del proceso en edición
  let lastKey = '';

  const proc = () => procs.find((p) => p.id === ui.procId) || procs[0];
  const rollsDone = () => (proc()?.reuse ? baths[proc().id]?.rolls || 0 : 0);

  async function load() {
    procs = (await kvGet(PROCS_KEY)) || clone(PRESETS);
    baths = (await kvGet(runner.BATHS_KEY, {})) || {};
    roll = (await getRoll(settings.get().activeRollId)) || null;
    if (!procs.some((p) => p.id === ui.procId)) {
      // Con un rollo activo, propone el primer proceso de su tipo (B/N, C-41…).
      ui.procId = (procs.find((p) => roll && p.kind === roll.process) || procs[0])?.id;
    }
    render();
  }

  const saveProcs = () => kvSet(PROCS_KEY, procs);

  function render() {
    const s = runner.getSession();
    lastKey = s ? `${s.idx}:${s.phase}` : 'setup';
    if (s) renderRun(s);
    else if (editing) renderEditor();
    else renderSetup();
  }

  // ======================= Preparación =======================
  function renderSetup() {
    const p = proc();
    if (!p) {
      main.innerHTML = `<div class="stack"><section class="panel"><p class="muted">Sin procesos.</p>
        <button type="button" class="key" data-action="restore">Restaurar ejemplos</button></section></div>`;
      return;
    }
    const temp = ui.tempC;
    const done = rollsDone();
    const plan = planProcess(p, { temp, rollsDone: done });
    const model = TEMP_MODELS[p.tempModel] ?? TEMP_MODELS.none;
    const fT = tempFactor(p.tempModel, temp, p.tempPoints);
    const range = tempRange(p.tempModel, p.tempPoints);
    const fA = exhaustionFactor(p.reuse, done);
    const total = plan.reduce((a, st) => a + st.secs, 0);
    const stops = roll ? pushStops(roll.boxIso, roll.shotIso) : 0;
    const mismatch = roll && roll.process !== p.kind;

    main.innerHTML = `
      <div class="stack">
        <section class="panel">
          <div class="panel-head">
            <div><p class="hx-label">Rollo activo</p>
              <h2 class="t-heading truncate">${roll ? esc(roll.name) : 'Ninguno'}</h2></div>
            <a class="key" href="#/archivo">${roll ? 'Cambiar' : 'Elegir'}</a>
          </div>
          ${roll ? `<p class="hx-num t-data muted">${esc(roll.film)} · ${esc(roll.format)} · ISO ${roll.boxIso}${
            roll.shotIso !== roll.boxIso ? ` → EI ${roll.shotIso}` : ''} · ${KIND_LABEL[roll.process] ?? esc(roll.process)}</p>
          ${stops ? `<p class="note note--warn">${stops > 0 ? 'Push' : 'Pull'} de ${fmtNum(Math.abs(stops), stops % 1 ? 1 : 0)} paso${
            Math.abs(stops) === 1 ? '' : 's'}: elige en la tabla el tiempo para EI ${roll.shotIso}, no el del ISO nominal.</p>` : ''}
          ${mismatch ? `<p class="note note--warn">El rollo es ${KIND_LABEL[roll.process]} y el proceso elegido es ${KIND_LABEL[p.kind]}.</p>` : ''}
          ${roll.status === 'revelado' ? '<p class="note">Este rollo ya figura como revelado.</p>' : ''}`
          : '<p class="muted">Al terminar, el rollo activo queda marcado como revelado con tiempo y temperatura.</p>'}
        </section>

        <section class="panel" data-slot="table">
          <div><p class="hx-label">Tabla de tiempos</p><h2 class="t-heading">Buscar película</h2></div>
          <input class="input" type="search" name="tq" placeholder="HP5, Tri-X, Fomapan 400…" autocomplete="off" value="${esc(tq ?? roll?.film ?? '')}">
          <div data-slot="tdev"></div>
          ${roll ? `<div class="divided">${toggle('onlyEi', onlyEi, `Solo EI ${roll.shotIso}`, 'Muestra únicamente los tiempos para el EI del rollo activo.')}</div>` : ''}
          <ul class="tt-list" data-slot="tresults"><li class="muted">Cargando tabla…</li></ul>
          <p class="t-caption faint">Datos: The Massive Dev Chart (digitaltruth.com) para D-76 y Rodinal; tabla del fabricante para STANDARD. Comprueba siempre con la ficha de tu película.</p>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div><p class="hx-label">Proceso</p><h2 class="t-heading">Elige</h2></div>
            <button type="button" class="key" data-action="new-proc">${icon('plus', 18)} Nuevo</button>
          </div>
          <ul class="proc-list">
            ${procs.map((x) => `
              <li><button type="button" class="proc" data-proc="${esc(x.id)}" aria-pressed="${x.id === p.id}">
                <span class="proc-mark" aria-hidden="true"></span>
                <span class="proc-main"><span class="t-body truncate">${esc(x.name)}</span>
                  <span class="hx-num t-caption muted">${KIND_LABEL[x.kind] ?? ''} · ${x.stages.length} etapas · ${
                    TEMP_MODELS[x.tempModel]?.label ?? ''}${x.reuse ? ' · reutilizable' : ''}</span></span>
              </button></li>`).join('')}
          </ul>
        </section>

        <section class="panel">
          <div><p class="hx-label">Condiciones</p><h2 class="t-heading">Temperatura y baño</h2></div>
          <div class="grid-2">
            ${p.tempModel !== 'none' ? stepper('temp', showTemp(temp), 'Temperatura del revelador') : `
              <div class="field"><span class="hx-label">Temperatura</span>
                <p class="muted">${esc(model.hint)} Mantén la indicada en la etapa.</p></div>`}
            ${stepper('batch', ui.batch, 'Rollos en esta tanda')}
            ${p.reuse ? stepper('done', done, 'Rollos ya revelados en este baño') : ''}
          </div>
          ${p.tempModel !== 'none' && tempOutOfRange(p.tempModel, temp, p.tempPoints) ? `<p class="note note--warn">Fuera de la zona publicada por ${
            esc(model.label)} (${showTemp(range[0])} a ${showTemp(range[1])}): la curva se extrapola. Por debajo de 18 °C los reveladores pierden actividad; por encima de 24 °C aumentan grano y riesgo de velo.</p>` : ''}
          ${p.reuse && bathExhausted(p.reuse, done, ui.batch) ? `<p class="note note--warn">El baño pasa de su capacidad (${p.reuse.max} rollos). Conviene renovarlo.</p>` : ''}
          ${p.reuse ? `<div><button type="button" class="key" data-action="new-bath">${icon('rotate-ccw', 18)} Baño nuevo (poner a 0)</button></div>` : ''}
        </section>

        <section class="panel">
          <div class="panel-head">
            <div><p class="hx-label">Plan · total ${fmtTime(total)}</p><h2 class="t-heading">${esc(p.name)}</h2></div>
            <button type="button" class="key" data-action="edit">${icon('pencil', 18)} Editar</button>
          </div>
          <ol class="plan">
            ${plan.map((st) => `
              <li class="plan-row">
                <span class="plan-name">${esc(st.name)}</span>
                <span class="hx-num t-readout-md plan-time">${fmtTime(st.secs)}</span>
                <span class="t-caption muted plan-agit">${esc(agitSummary(st.agit))}${
                  st.secs !== st.baseSecs ? ` · base ${fmtTime(st.baseSecs)}` : ''}</span>
              </li>`).join('')}
          </ol>
          ${plan.filter((st) => st.comp).map((st) => `
            <p class="formula hx-num t-data">${esc(st.name)}: ${fmtTime(st.baseSecs)} × ${fmtNum(fT)} (${showTemp(temp)})${
              p.reuse ? ` × ${fmtNum(fA)} (${done} rollo${done === 1 ? '' : 's'})` : ''} = ${fmtTime(st.baseSecs * fT * fA)} ≈ <strong>${fmtTime(st.secs)}</strong></p>`).join('')}
          ${p.fromTable ? `<p class="note">Tiempo de tabla para ${esc(p.fromTable.format)}${
            p.fromTable.fallback ? ' (no hay dato para el formato de tu rollo)' : ''}${
            p.fromTable.range ? `; la tabla da un rango de ${fmtTime(p.fromTable.range[0])} a ${fmtTime(p.fromTable.range[1])} y uso el punto medio` : ''}${
            p.fromTable.temp && p.fromTable.temp !== BASE_TEMP && !p.tempPoints ? `; publicado a ${showTemp(p.fromTable.temp)} y referido aquí a 20 °C` : ''}.</p>` : ''}
          ${p.source ? `<p class="t-caption faint">Fuente: ${esc(p.source)}</p>` : ''}
        </section>

        <button type="button" class="key key--primary key--xl" data-action="start">${icon('play', 22)} Preparar revelado</button>

        <details class="panel explain">
          <summary class="hx-label">Cómo se calcula</summary>
          <p><strong>Temperatura.</strong> El revelador es una reacción química: cada grado más la acelera cerca de un 9–11 %. Haluro usa la curva del fabricante: <span class="hx-num">t = t₂₀ · e^(−0,103·Δ − 0,004·Δ²)</span> con Δ = T − 20 °C (ajustada al gráfico de Ilford: 12 min a 20 °C = 8½ a 23 °C = 17 a 16 °C), o la tabla de Kodak para D-76 interpolada en escala logarítmica.</p>
          <p><strong>Agotamiento.</strong> Un baño reutilizado tiene menos agente revelador y más bromuro: <span class="hx-num">t = t₀ · (1 + p · ⌊n / s⌋)</span>. CineStill Cs41: p = 2 % por rollo. Kodak D-76 stock sin regenerar: 15 % cada 4 rollos por galón (≈ cada rollo por litro).</p>
          <p><strong>Agitación.</strong> Renueva el revelador junto a la emulsión. Más agitación sube el contraste; agitar poco o nada (reposo) favorece la compensación y la acutancia, pero puede dejar marcas de bromuro.</p>
          <p><strong>Vaciado.</strong> El aviso de vaciado llega unos segundos antes del final: el tiempo de vaciar cuenta como revelado.</p>
          <p><strong>Tabla.</strong> Si la tabla publica el tiempo a otra temperatura (p. ej. Rodinal a 24 °C), se refiere a 20 °C dividiendo por el factor de esa temperatura; luego se aplica tu temperatura real. Con STANDARD se interpola su propia tabla de 20 a 24 °C.</p>
        </details>
      </div>`;
    fillTable();
  }

  // ---------- Tabla de tiempos ----------
  let table = null;
  let tq = null; // texto buscado (null = usar la película del rollo)
  let tdev = '';
  let onlyEi = true;

  async function fillTable() {
    table ??= await loadTable();
    const box = $('[data-slot="tresults"]', main);
    if (!box) return;
    if (!table?.rows) {
      box.innerHTML = '<li class="muted">No se pudo cargar la tabla de tiempos.</li>';
      return;
    }
    const devSlot = $('[data-slot="tdev"]', main);
    if (devSlot && !devSlot.firstChild) {
      devSlot.innerHTML = segment('tdev', tdev, [['', 'Todos'], ...developers(table.rows).map((d) => [d, d])]);
    }
    showResults();
  }

  function showResults() {
    const box = $('[data-slot="tresults"]', main);
    if (!box || !table?.rows) return;
    const q = $('input[name="tq"]', main).value;
    const ei = roll?.shotIso ?? null;
    const rows = search(table.rows, { q, dev: tdev, ei, onlyEi: !!roll && onlyEi });
    lastRows = rows;
    if (!q.trim()) {
      box.innerHTML = '<li class="muted">Escribe el nombre de la película.</li>';
      return;
    }
    if (!rows.length) {
      box.innerHTML = `<li class="muted">Sin resultados${roll && onlyEi ? ` para EI ${ei}. Prueba a quitar “Solo EI”.` : '.'}</li>`;
      return;
    }
    const fmt = roll?.format ?? '135';
    box.innerHTML = rows
      .map((r, i) => {
        const tm = timeFor(r, fmt);
        const match = ei && eiOf(r) === ei;
        return `<li><button type="button" class="tt-row" data-row="${i}" ${match ? 'data-match' : ''}>
          <span class="tt-main"><span class="t-body truncate">${esc(r.f)}</span>
            <span class="hx-num t-caption muted">${esc(r.d)} ${esc(r.dl)} · ${r.ei ? `EI ${esc(r.ei)}` : 'EI nominal'} · ${showTemp(r.c)}${
              tm?.fallback ? ` · ${COL_LABEL[tm.col]}` : ''}${r.tt ? ' · tabla 20–24 °C' : ''}</span></span>
          <span class="hx-num t-readout-md">${tm ? fmtTime(tm.secs) : '—'}</span>
        </button></li>`;
      })
      .join('');
  }
  let lastRows = [];

  async function useRow(row) {
    const p = processFromRow(row, roll?.format ?? '135');
    if (!p) return;
    procs = procs.filter((x) => x.id !== p.id);
    procs.unshift(p);
    ui.procId = p.id;
    if (p.tempModel !== 'none' && row.c && row.c !== BASE_TEMP && !p.tempPoints) ui.tempC = row.c;
    writeUI(ui);
    await saveProcs();
    render();
    $('.plan', main)?.closest('.panel')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  // ======================= Editor de proceso =======================
  const num = (name, value, label, unit = 's') => `
    <label class="field field--sm"><span class="hx-label">${esc(label)}</span>
      <span class="input-unit"><input class="input hx-num" name="${name}" type="number" inputmode="numeric" min="0" value="${value ?? 0}"><span class="muted">${unit}</span></span></label>`;

  function stageEditor(st, i, n) {
    const a = st.agit || { initial: 0, every: 0, length: 0, inv: 0 };
    return `
      <li class="stage-edit" data-i="${i}">
        <div class="stage-edit-head">
          <span class="hx-num t-data faint">${i + 1}</span>
          <input class="input" name="name" value="${esc(st.name)}" aria-label="Nombre de la etapa">
          <input class="input hx-num input-time" name="time" value="${fmtTime(st.secs)}" aria-label="Tiempo (min:s)" inputmode="decimal">
          <button type="button" class="icon-btn" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Subir">${icon('chevron-up', 18)}</button>
          <button type="button" class="icon-btn" data-move="1" ${i === n - 1 ? 'disabled' : ''} aria-label="Bajar">${icon('chevron-down', 18)}</button>
          <button type="button" class="icon-btn" data-remove aria-label="Quitar etapa">${icon('trash', 18)}</button>
        </div>
        ${toggle('comp', !!st.comp, 'Compensar tiempo', 'Temperatura y agotamiento (normalmente solo el revelador).')}
        <div class="agit-grid">
          ${num('initial', a.initial, 'Agitación inicial')}
          ${num('every', a.every, 'Repetir cada')}
          ${num('length', a.length, 'Durante')}
          ${num('inv', a.inv, 'Inversiones', '')}
          ${num('drain', st.drain, 'Aviso de vaciado')}
        </div>
        <label class="field"><span class="hx-label">Nota</span>
          <input class="input" name="note" value="${esc(st.note || '')}"></label>
      </li>`;
  }

  function renderEditor() {
    const p = editing;
    const r = p.reuse || { pct: 0, every: 1, max: 0 };
    main.innerHTML = `
      <form class="stack" data-form="proc" novalidate>
        <section class="panel">
          <div><p class="hx-label">Editar proceso</p><h2 class="t-heading">Datos generales</h2></div>
          <label class="field"><span class="hx-label">Nombre</span>
            <input class="input" name="pname" value="${esc(p.name)}" required></label>
          <div class="field"><span class="hx-label">Tipo</span>
            ${segment('kind', p.kind, [['bn', 'B/N'], ['c41', 'C-41'], ['e6', 'E-6'], ['otro', 'Otro']])}</div>
          <div class="field"><span class="hx-label">Curva de temperatura</span>
            ${segment('tempModel', p.tempModel, [['ilford', 'Ilford'], ['kodak', 'Kodak'], ...(p.tempPoints ? [['tabla', 'Tabla']] : []), ['none', 'Fija']])}
            <span class="t-caption muted" data-slot="model-hint">${esc(TEMP_MODELS[p.tempModel].hint)}</span></div>
          <div class="divided">
            ${toggle('reuse', !!p.reuse, 'Revelador reutilizable', 'Alarga el tiempo según los rollos ya revelados en el baño.')}
          </div>
          <div class="agit-grid" data-slot="reuse" ${p.reuse ? '' : 'hidden'}>
            ${num('pct', r.pct, 'Aumento', '%')}
            ${num('revery', r.every, 'Cada', 'rollos')}
            ${num('max', r.max || 0, 'Capacidad (0 = sin límite)', 'rollos')}
          </div>
        </section>
        <section class="panel">
          <div class="panel-head">
            <div><p class="hx-label">Etapas · tiempos a 20 °C</p><h2 class="t-heading">${p.stages.length} etapas</h2></div>
            <button type="button" class="key" data-action="add-stage">${icon('plus', 18)} Etapa</button>
          </div>
          <ol class="stage-list">${p.stages.map((st, i) => stageEditor(st, i, p.stages.length)).join('')}</ol>
          <p class="t-caption muted">Tiempo en min:s (9:30) o minutos (9,5). Agitación en segundos; “Repetir cada” en 0 deja solo la inicial.</p>
        </section>
        <p class="note note--warn" data-slot="err" hidden></p>
        <div class="row">
          <button type="submit" class="key key--primary">${icon('check', 18)} Guardar</button>
          <button type="button" class="key" data-action="cancel-edit">Cancelar</button>
          <button type="button" class="key key--danger" data-action="delete-proc">${icon('trash', 18)} Borrar proceso</button>
        </div>
      </form>`;
  }

  /** Lee el formulario del editor sobre `editing`. Devuelve un error o null. */
  function readEditor() {
    const form = $('[data-form="proc"]', main);
    const p = editing;
    p.name = form.elements.pname.value.trim() || 'Proceso sin nombre';
    const n = (el) => Math.max(0, Math.round(Number(el.value) || 0));
    for (const li of $$('.stage-edit', main)) {
      const st = p.stages[Number(li.dataset.i)];
      const q = (name) => $(`[name="${name}"]`, li);
      st.name = q('name').value.trim() || 'Etapa';
      const secs = parseTime(q('time').value);
      if (secs == null || secs <= 0) return `Tiempo no válido en “${st.name}”. Usa min:s, por ejemplo 9:30.`;
      st.secs = secs;
      st.comp = $('[data-toggle="comp"]', li).getAttribute('aria-checked') === 'true';
      const a = { initial: n(q('initial')), every: n(q('every')), length: n(q('length')), inv: n(q('inv')) };
      st.agit = a.initial || (a.every && a.length) ? a : null;
      st.drain = n(q('drain'));
      st.note = q('note').value.trim();
    }
    if ($('[data-toggle="reuse"]', main).getAttribute('aria-checked') === 'true') {
      p.reuse = {
        pct: Number(form.elements.pct.value) || 0,
        every: Math.max(1, n(form.elements.revery)),
        max: n(form.elements.max) || null,
      };
    } else p.reuse = null;
    return null;
  }

  // ======================= En marcha =======================
  function renderRun(s) {
    const st = runner.currentStage(s);
    const nextSt = s.stages[s.idx + 1];
    const finished = s.phase === 'finished';
    main.innerHTML = `
      <div class="stack run">
        <p class="hx-num t-data muted run-meta">${esc(s.processName)}${s.temp != null ? ` · ${showTemp(s.temp)}` : ''}${
          s.rollName ? ` · ${esc(s.rollName)}` : ''}${s.batch > 1 ? ` · ${s.batch} rollos` : ''}</p>
        <ol class="stage-strip" aria-label="Etapas">
          ${s.stages.map((x, i) => `<li data-state="${i < s.idx || (i === s.idx && finished) ? 'done' : i === s.idx ? 'now' : 'next'}">
            <span class="hx-label">${esc(x.name)}</span><span class="hx-num t-caption">${fmtTime(x.secs)}</span></li>`).join('')}
        </ol>

        ${finished ? `
          <section class="panel run-card">
            <p class="hx-label">Proceso terminado</p>
            <p class="t-readout-lg hx-num">${icon('check', 32)} Listo</p>
            <p class="muted">Cuelga el negativo en un lugar sin polvo. ${s.saved?.roll ? 'El rollo quedó marcado como revelado.' : ''}
              ${s.saved?.bath ? `El baño suma ahora ${s.rollsBefore + s.batch} rollos.` : ''}</p>
            <button type="button" class="key key--primary key--xl" data-action="close">Cerrar</button>
          </section>` : `
          <section class="panel run-card" data-phase="${s.phase}">
            <div class="panel-head"><div>
              <p class="hx-label">Etapa ${s.idx + 1} de ${s.stages.length}</p>
              <h2 class="t-title">${esc(st.name)}</h2></div>
              <span class="hx-num t-data muted" data-slot="total">${fmtTime(st.secs)}</span>
            </div>
            <p class="hx-num t-readout-xxl countdown" data-slot="count" aria-live="off">${fmtTime(st.secs)}</p>
            <div class="bar" aria-hidden="true"><span data-slot="bar"></span></div>
            <div class="agit" data-slot="agit"></div>
            ${st.note ? `<p class="muted">${esc(st.note)}</p>` : ''}
            <div class="run-controls">
              ${s.phase === 'ready' ? `<button type="button" class="key key--primary key--xl" data-action="begin">${icon('play', 24)} Empezar · al terminar de verter</button>` : ''}
              ${s.phase === 'running' ? `
                <button type="button" class="key key--xl" data-action="pause">${icon('pause', 24)} Pausa</button>
                <div class="row row--fill">
                  <button type="button" class="key hx-num" data-adjust="-15">−15 s</button>
                  <button type="button" class="key hx-num" data-adjust="15">+15 s</button>
                  <button type="button" class="key" data-action="next">${icon('skip-forward', 18)} Saltar</button>
                </div>` : ''}
              ${s.phase === 'paused' ? `
                <button type="button" class="key key--primary key--xl" data-action="begin">${icon('play', 24)} Reanudar</button>
                <button type="button" class="key" data-action="next">${icon('skip-forward', 18)} Saltar etapa</button>` : ''}
              ${s.phase === 'stage-done' ? `
                <p class="t-heading">Vacía el tanque. Después: ${esc(nextSt?.name ?? '')}.</p>
                <button type="button" class="key key--primary key--xl" data-action="next">${icon('skip-forward', 24)} Preparar ${esc(nextSt?.name ?? '')}</button>` : ''}
            </div>
          </section>`}

        <div class="row row--fill">
          <button type="button" class="key key--xl safelight-key" data-action="safelight" aria-pressed="${settings.get().theme === 'safelight'}">
            ${icon(settings.get().theme === 'safelight' ? 'lightbulb-off' : 'lightbulb', 22)} ${settings.get().theme === 'safelight' ? 'Salir de safelight' : 'Modo safelight'}</button>
          ${finished ? '' : '<span data-slot="stop"><button type="button" class="key key--xl" data-action="ask-stop">' + icon('square', 20) + ' Terminar</button></span>'}
        </div>
      </div>`;
    update(s);
  }

  /** Refresco de la cuenta (cada tick), sin reconstruir la pantalla. */
  function update(s) {
    const st = runner.currentStage(s);
    const count = $('[data-slot="count"]', main);
    if (!count || !st) return;
    const e = runner.elapsed(s);
    const left = Math.max(0, st.secs - e);
    count.textContent = fmtTime(Math.ceil(left - 1e-6));
    $('[data-slot="bar"]', main).style.width = `${Math.min(100, (e / st.secs) * 100)}%`;
    const box = $('[data-slot="agit"]', main);
    const cues = runner.cuesOf(st);
    const { active, next } = agitationAt(cues, e);
    const drain = cues.find((c) => c.type === 'drain');
    let state = 'idle';
    let text = st.agit ? 'Reposo' : 'Sin agitación';
    if (s.phase === 'ready') text = st.agit ? `Agitación: ${agitSummary(st.agit)}` : 'Sin agitación';
    else if (s.phase === 'stage-done') {
      state = 'drain';
      text = 'Fin de etapa · vacía';
    } else if (drain && e >= drain.at) {
      state = 'drain';
      text = `Vacía ahora · ${Math.ceil(left)} s`;
    } else if (active) {
      state = 'on';
      text = `Agita${st.agit?.inv ? ` · ${st.agit.inv} inversiones` : ''} · ${Math.ceil(active.until - e)} s`;
    } else if (next) {
      text = `Próxima agitación en ${fmtTime(Math.ceil(next.at - e))}`;
    }
    if (box.dataset.state !== state) box.dataset.state = state;
    if (box.textContent !== text) box.textContent = text;
  }

  // ======================= Eventos =======================
  function onSession(s) {
    const key = s ? `${s.idx}:${s.phase}:${!!s.saved?.roll}:${!!s.saved?.bath}` : 'setup';
    if (key !== lastKey) {
      render();
      lastKey = key;
    } else if (s) update(s);
  }

  main.addEventListener('input', (e) => {
    if (e.target.name === 'tq') {
      tq = e.target.value;
      showResults();
    }
  });

  main.addEventListener('click', async (e) => {
    const t = e.target;
    const tt = t.closest('[data-row]');
    if (tt) return useRow(lastRows[Number(tt.dataset.row)]);
    const tdevBtn = t.closest('[data-segment="tdev"] button');
    if (tdevBtn) {
      tdev = tdevBtn.dataset.value;
      setSegment(tdevBtn.parentElement, tdev);
      return showResults();
    }
    const eiTg = t.closest('[data-toggle="onlyEi"]');
    if (eiTg) {
      onlyEi = !onlyEi;
      setToggle(eiTg, onlyEi);
      return showResults();
    }
    const procBtn = t.closest('[data-proc]');
    if (procBtn) {
      ui.procId = procBtn.dataset.proc;
      writeUI(ui);
      return render();
    }
    const step = t.closest('[data-step]');
    if (step) {
      const d = Number(step.dataset.step);
      const which = step.closest('[data-stepper]').dataset.stepper;
      if (which === 'temp') {
        // °C de medio en medio; en °F, de grado en grado.
        const c = settings.get().tempUnit === 'F' ? fToC(Math.round(cToF(ui.tempC)) + d) : ui.tempC + d * 0.5;
        ui.tempC = Math.round(Math.min(45, Math.max(10, c)) * 100) / 100;
      } else if (which === 'batch') ui.batch = Math.min(8, Math.max(1, ui.batch + d));
      else if (which === 'done') {
        const p = proc();
        baths[p.id] = { ...(baths[p.id] || { since: Date.now() }), rolls: Math.max(0, rollsDone() + d) };
        await kvSet(runner.BATHS_KEY, baths);
      }
      writeUI(ui);
      return render();
    }
    const seg = t.closest('[data-segment] button');
    if (seg && editing) {
      const key = seg.parentElement.dataset.segment;
      readEditor();
      editing[key] = seg.dataset.value;
      setSegment(seg.parentElement, seg.dataset.value);
      if (key === 'tempModel') $('[data-slot="model-hint"]', main).textContent = TEMP_MODELS[seg.dataset.value].hint;
      return;
    }
    const tg = t.closest('[data-toggle]');
    if (tg) {
      const on = tg.getAttribute('aria-checked') !== 'true';
      setToggle(tg, on);
      if (tg.dataset.toggle === 'reuse') $('[data-slot="reuse"]', main).hidden = !on;
      return;
    }
    const mv = t.closest('[data-move]');
    if (mv && editing) {
      readEditor();
      const i = Number(mv.closest('[data-i]').dataset.i);
      const j = i + Number(mv.dataset.move);
      [editing.stages[i], editing.stages[j]] = [editing.stages[j], editing.stages[i]];
      return renderEditor();
    }
    if (t.closest('[data-remove]') && editing) {
      readEditor();
      if (editing.stages.length > 1) editing.stages.splice(Number(t.closest('[data-i]').dataset.i), 1);
      return renderEditor();
    }
    const adj = t.closest('[data-adjust]');
    if (adj) return runner.adjust(Number(adj.dataset.adjust));

    switch (t.closest('[data-action]')?.dataset.action) {
      case 'restore':
        procs = clone(PRESETS);
        await saveProcs();
        return render();
      case 'new-bath':
        baths[proc().id] = { rolls: 0, since: Date.now() };
        await kvSet(runner.BATHS_KEY, baths);
        return render();
      case 'edit':
        editing = clone(proc());
        return render();
      case 'new-proc':
        editing = {
          id: `p${Date.now().toString(36)}`,
          name: 'Proceso nuevo',
          kind: roll?.process || 'bn',
          tempModel: 'ilford',
          reuse: null,
          isNew: true,
          stages: clone(PRESETS[0].stages),
        };
        return render();
      case 'add-stage':
        readEditor();
        editing.stages.push({ id: `s${Date.now().toString(36)}`, name: 'Etapa', secs: 60, agit: null, drain: 0, note: '' });
        return renderEditor();
      case 'cancel-edit':
        editing = null;
        return render();
      case 'delete-proc':
        if (!editing.isNew) procs = procs.filter((x) => x.id !== editing.id);
        editing = null;
        await saveProcs();
        return render();
      case 'start':
        return startRun();
      case 'begin':
        return runner.begin();
      case 'pause':
        return runner.pause();
      case 'next':
        return runner.next();
      case 'ask-stop':
        $('[data-slot="stop"]', main).innerHTML = `
          <button type="button" class="key key--xl key--danger" data-action="stop">Sí, terminar</button>
          <button type="button" class="key key--xl" data-action="keep">No</button>`;
        return;
      case 'keep':
        return render();
      case 'stop':
      case 'close':
        runner.stop();
        return load();
      case 'safelight':
        return settings.toggleSafelight(); // la suscripción a ajustes redibuja
    }
  });

  main.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = readEditor();
    const box = $('[data-slot="err"]', main);
    if (err) {
      box.textContent = err;
      box.hidden = false;
      return;
    }
    const { isNew, ...p } = editing;
    if (isNew) procs.push(p);
    else procs = procs.map((x) => (x.id === p.id ? p : x));
    ui.procId = p.id;
    writeUI(ui);
    editing = null;
    await saveProcs();
    render();
  });

  function startRun() {
    const p = proc();
    const done = rollsDone();
    runner.start({
      processId: p.id,
      processName: p.name,
      kind: p.kind,
      temp: p.tempModel === 'none' ? null : ui.tempC,
      rollId: roll?.id ?? null,
      rollName: roll?.name ?? '',
      batch: ui.batch,
      reuse: p.reuse,
      rollsBefore: done,
      stages: planProcess(p, { temp: ui.tempC, rollsDone: done }),
    });
  }

  const unsubRun = runner.subscribe(onSession);
  const unsubSettings = settings.subscribe(() => {
    if (!editing) render();
  });
  const onDb = async (ev) => {
    if (ev.detail?.store !== 'rolls') return;
    roll = (await getRoll(settings.get().activeRollId)) || null;
    if (!runner.getSession() && !editing) render();
  };
  changes.addEventListener('change', onDb);
  load();

  return () => {
    unsubRun();
    unsubSettings();
    changes.removeEventListener('change', onDb);
  };
}
