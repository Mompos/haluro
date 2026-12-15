// Medir: exposímetro de luz reflejada con la cámara (o una foto con EXIF), triángulo de
// exposición y corrección de reciprocidad. Fórmulas en ../lib/exposicion.js y ../lib/medicion.js.
import { changes, getRoll, updateRoll } from '../db.js';
import { $, esc, segment, setSegment } from '../dom.js';
import { icon } from '../icons.js';
import { readExif } from '../lib/exif.js';
import {
  checkKit, COLOR_FILTERS, DEFAULT_KIT, filterStops, zoneName, zonePlacement, equivFocal, evFromSettings, F_SCALE, fieldFraction, FILMS, fmtF, fmtStops,
  fmtTime, formatById, FORMATS, handheldLimit, ISO_SCALE, log2, luminanceFromEV, matchFilm,
  nearestIndex, rangeScale, reciprocity, solve, T_SCALE,
} from '../lib/exposicion.js';
import { grab, meter } from '../lib/medicion.js';
import { settings } from '../store.js';
import { keepAwake } from '../wakelock.js';
import { vibrate } from '../feedback.js';

const UI_KEY = 'haluro.medir.ui';
const COMP_SCALE = Array.from({ length: 19 }, (_, i) => (i - 9) / 3);
const ZONES = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const REFS = [
  [15, 'Sol pleno, sujeto frontal (Sunny 16)'],
  [13, 'Nublado brillante'],
  [12, 'Nublado, sin sombras'],
  [8, 'Interior luminoso de día'],
  [5, 'Salón de casa de noche'],
];

const DEFAULT_UI = {
  source: 'camera', // camera | photo
  mode: 'center', // center | spot
  prio: 'A', // A: fijas f/ · S: fijas tiempo
  filmId: 'hp5',
  iso: 400,
  N: 8,
  t: 1 / 125,
  comp: 0,
  phoneN: 1.8, // apertura del lente del móvil
  phoneEq: 26, // focal equivalente a 35 mm de la cámara del móvil (la principal suele ser 23–28 mm)
  kits: [DEFAULT_KIT], // cámaras y lentes analógicos del usuario
  kitId: DEFAULT_KIT.id,
  trim: 0, // ajuste fino de la lectura absoluta (EV)
  relBase: null, // calibración del modo relativo
  manual: { N: 1.8, t: 0.01, iso: 100 }, // foto sin EXIF
  filters: { color: 'none', nd: 0, pol: false, ext: 0 }, // filtros y extensión de fuelle (mm)
  rollApplied: null, // último rollo activo cuyo ISO y película se aplicaron
};

const readUI = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(UI_KEY) || '{}');
    const ui = { ...DEFAULT_UI, ...raw, manual: { ...DEFAULT_UI.manual, ...raw.manual }, filters: { ...DEFAULT_UI.filters, ...raw.filters } };
    ui.kits = Array.isArray(ui.kits) && ui.kits.length ? ui.kits.map((k) => ({ ...DEFAULT_KIT, ...k })) : [{ ...DEFAULT_KIT }];
    return ui;
  } catch {
    return { ...DEFAULT_UI, kits: [{ ...DEFAULT_KIT }] };
  }
};
const writeUI = (ui) => {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(ui));
  } catch {
    /* sin almacenamiento */
  }
};

/** Exposición e ISO reales del sensor, si el navegador los expone (Chrome Android suele hacerlo).
 *  exposureTime viene en unidades de 100 µs según la especificación Image Capture. */
function sensorExposure(track) {
  const s = track?.getSettings?.();
  return s && s.exposureTime > 0 && s.iso > 0 ? { t: s.exposureTime / 10000, iso: s.iso } : null;
}

const fmtLum = (L) => (L >= 100 ? Math.round(L).toLocaleString('es') : L >= 1 ? L.toFixed(1) : L.toFixed(3));
const fmtEV = (v) => v.toFixed(1).replace('-', '−');

export function renderMedir(main) {
  const ui = readUI();
  const save = () => writeUI(ui);
  let spot = { x: 0.5, y: 0.5 };
  // Zonas: dos puntos medidos, la sombra con detalle y la luz más alta con detalle.
  const zones = { shadow: null, high: null, next: 'shadow' };
  let hold = false;
  let reading = null;
  let ema = null;
  let photo = null; // { url, exif }
  let stream = null;
  let camState = 'idle'; // idle · starting · live · denied · unavailable · error
  let camError = '';
  let roll = null;
  let drag = null;
  let raf = 0;
  let lastTick = 0;
  let lastTriKey = '';
  let alive = true;

  main.innerHTML = `
    <div class="medir">
      <div class="medir-col">
        <div class="vf" data-vf>
          <video playsinline muted autoplay hidden></video>
          <img alt="Foto medida" hidden>
          <button type="button" class="vf-tap" data-tap hidden aria-label="Tocar la imagen para medir en puntual">
            <svg class="vf-overlay" aria-hidden="true"></svg>
          </button>
          <div class="vf-empty" data-empty></div>
        </div>
        <div class="medir-tools">
          ${segment('source', ui.source, [['camera', 'Cámara'], ['photo', 'Foto']])}
          ${segment('mode', ui.mode, [['center', 'Ponderada'], ['spot', 'Puntual'], ['zones', 'Zonas']])}
          <div class="row row--fill">
            <button type="button" class="key key--primary" data-action="hold" aria-pressed="false">${icon('camera', 18)} <span>Capturar</span></button>
            <button type="button" class="key" data-action="cal" aria-expanded="false">${icon('sliders-horizontal', 18)} Calibrar</button>
            <label class="key file-key" data-other hidden>${icon('upload', 18)} Otra foto
              <input type="file" accept="image/*" class="sr-only" data-file></label>
            <input type="file" accept="image/*" capture="environment" class="sr-only" data-file data-native tabindex="-1" aria-hidden="true">
          </div>
        </div>
        <section class="panel readout" aria-live="off">
          <div class="readout-main">
            <p class="hx-label">EV<sub>100</sub> de la escena</p>
            <p class="t-readout-xl hx-num" data-ev>––.–</p>
          </div>
          <dl class="kv readout-kv">
            <dt class="muted">Luminancia</dt><dd class="hx-num t-data" data-lum>—</dd>
            <dt class="muted" data-dk>Δ gris medio</dt><dd class="hx-num t-data" data-delta>—</dd>
            <dt class="muted">Modo</dt><dd class="t-caption" data-status>Esperando imagen</dd>
          </dl>
          <p class="note note--warn" data-clip hidden></p>
          <p class="note" data-zone hidden></p>
          <p class="t-caption muted" data-relhint hidden>Este navegador no da la exposición del sensor: solo se miden diferencias (Δ). Pulsa Calibrar y apunta a algo de EV conocido para obtener EV absoluto.</p>
        </section>
        <section class="panel shot" data-shot></section>
        <section class="panel" data-cal hidden></section>
        <section class="panel" data-manual hidden></section>
      </div>
      <div class="medir-col">
        <section class="panel" data-kit></section>
        <section class="panel" data-roll hidden></section>
        <section class="panel" data-filters></section>
        <section class="panel" data-tri></section>
        <section class="panel" data-rec></section>
        ${formulas()}
      </div>
    </div>`;

  const video = $('video', main);
  const img = $('img', main);
  const tapBtn = $('[data-tap]', main);
  const overlay = $('.vf-overlay', main);
  const emptyEl = $('[data-empty]', main);
  const tri = $('[data-tri]', main);
  const rec = $('[data-rec]', main);
  const cal = $('[data-cal]', main);
  const manualEl = $('[data-manual]', main);
  const canvas = document.createElement('canvas');

  // ======================= Cámara =======================
  async function startCam() {
    if (!navigator.mediaDevices?.getUserMedia) {
      camState = 'unavailable';
      camError = window.isSecureContext ? 'Este navegador no ofrece acceso a la cámara.' : 'La cámara solo funciona en HTTPS o localhost.';
      return drawVF();
    }
    camState = 'starting';
    drawVF();
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      if (!alive || ui.source !== 'camera') return s.getTracks().forEach((t) => t.stop());
      stream = s;
      video.srcObject = s;
      await video.play().catch(() => {});
      camState = 'live';
      keepAwake(true);
    } catch (e) {
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      camState = denied ? 'denied' : 'error';
      camError = denied ? 'Permiso de cámara denegado.' : `No se pudo abrir la cámara (${e?.name || 'error'}).`;
    }
    drawVF();
  }

  function stopCam() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
    if (camState === 'live' || camState === 'starting') camState = 'idle';
    keepAwake(false);
  }

  const onVisibility = () => {
    if (document.hidden) {
      stopCam();
      drawVF();
    } else if (ui.source === 'camera' && camState === 'idle') startCam();
  };
  document.addEventListener('visibilitychange', onVisibility);

  // ======================= Visor =======================
  function drawVF() {
    const live = ui.source === 'camera' && camState === 'live';
    const showPhoto = ui.source === 'photo' && !!photo;
    video.hidden = !live;
    img.hidden = !showPhoto;
    tapBtn.hidden = !(live || showPhoto);
    emptyEl.hidden = live || showPhoto;
    $('[data-other]', main).hidden = !showPhoto;
    drawOverlay();
    if (!emptyEl.hidden) emptyEl.innerHTML = emptyHTML();
    manualEl.hidden = !(showPhoto && (!photo.exif || photo.exif.partial));
    if (!manualEl.hidden) drawManual();
  }

  function emptyHTML() {
    const blocked = ['denied', 'unavailable', 'error'].includes(camState);
    if (ui.source === 'camera' && camState === 'starting') return '<p class="muted">Abriendo cámara…</p>';
    if (ui.source === 'camera' && camState === 'idle')
      return `<button type="button" class="key key--primary" data-action="cam">${icon('camera', 18)} Activar cámara</button>`;
    return `
      <p class="t-caption muted">${blocked ? `${esc(camError)} Usa una foto: su EXIF da una lectura absoluta.` :
        'Arrastra una foto aquí o elige una. El EXIF (f/, tiempo, ISO) convierte la foto en una lectura absoluta.'}</p>
      <div class="row">
        <label class="key key--primary file-key">${icon('camera', 18)} Tomar foto
          <input type="file" accept="image/*" capture="environment" class="sr-only" data-file></label>
        <label class="key file-key">${icon('upload', 18)} Subir archivo
          <input type="file" accept="image/*" class="sr-only" data-file></label>
      </div>
      ${blocked && ui.source === 'camera' ? '<button type="button" class="key" data-action="cam">Reintentar cámara</button>' : ''}`;
  }

  /** Rectángulo que ocupa la imagen dentro del visor (object-fit: contain deja bandas). */
  function mediaRect() {
    const r = tapBtn.getBoundingClientRect();
    const mw = ui.source === 'camera' ? video.videoWidth : img.naturalWidth;
    const mh = ui.source === 'camera' ? video.videoHeight : img.naturalHeight;
    if (!mw || !mh) return { r, x: 0, y: 0, w: r.width, h: r.height };
    const s = Math.min(r.width / mw, r.height / mh);
    const w = mw * s;
    const h = mh * s;
    return { r, x: (r.width - w) / 2, y: (r.height - h) / 2, w, h };
  }

  const kit = () => ui.kits.find((k) => k.id === ui.kitId) || ui.kits[0];
  const phoneEq = () => (ui.source === 'photo' && photo?.exif?.f35) || ui.phoneEq;

  /** Encuadre del lente analógico dentro de la imagen del móvil, como fracción de su ancho y alto. */
  function frameFrac(mw, mh) {
    const k = kit();
    const fmt = formatById(k.format);
    const kf = fieldFraction(equivFocal(k.focal, k.format), phoneEq());
    const a = mw >= mh ? fmt.aspect : 1 / fmt.aspect;
    const d = kf * Math.hypot(mw, mh);
    let h = d / Math.hypot(1, a);
    let w = a * h;
    const fit = Math.min(1, mw / w, mh / h);
    w *= fit;
    h *= fit;
    return { w: w / mw, h: h / mh, wide: kf >= 1 };
  }

  function drawOverlay() {
    const m = mediaRect();
    const W = m.r.width;
    const H = m.r.height;
    if (!W || !H) return;
    overlay.setAttribute('viewBox', `0 0 ${W.toFixed(1)} ${H.toFixed(1)}`);
    const fr = frameFrac(m.w, m.h);
    const fw = fr.w * m.w;
    const fh = fr.h * m.h;
    const fx = m.x + (m.w - fw) / 2;
    const fy = m.y + (m.h - fh) / 2;
    const k = kit();
    const lines = [1, 2].map((i) => `<line x1="${fx + (fw * i) / 3}" x2="${fx + (fw * i) / 3}" y1="${fy}" y2="${fy + fh}" class="vf-grid"/>` +
      `<line y1="${fy + (fh * i) / 3}" y2="${fy + (fh * i) / 3}" x1="${fx}" x2="${fx + fw}" class="vf-grid"/>`).join('');
    const mask = fr.wide ? '' : `<path d="M0 0H${W}V${H}H0Z M${fx} ${fy}h${fw}v${fh}h${-fw}Z" fill-rule="evenodd" class="vf-mask"/>`;
    const frame = `${mask}<rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" class="vf-frame"/>
      <text x="${fx + 6}" y="${fy + 16}" class="vf-label">${k.focal} mm${fr.wide ? ' · más ancho que el móvil' : ''}</text>`;
    let mark;
    const pin = (p, label, cls) => {
      const sx = m.x + p.x * m.w;
      const sy = m.y + p.y * m.h;
      const r = 0.03 * Math.hypot(m.w, m.h);
      return `<g transform="translate(${sx.toFixed(1)} ${sy.toFixed(1)})" class="vf-spot ${cls}"><circle r="${r}"/>
        <text x="${p.x > 0.7 ? -r - 4 : r + 4}" y="4" text-anchor="${p.x > 0.7 ? 'end' : 'start'}" class="vf-label">${label}</text></g>`;
    };
    if (ui.mode === 'zones') mark = (zones.shadow ? pin(zones.shadow, 'Sombra', 'vf-pin') : '') + (zones.high ? pin(zones.high, 'Luz', 'vf-pin') : '');
    else if (ui.mode === 'center') mark = `<circle cx="${fx + fw / 2}" cy="${fy + fh / 2}" r="${0.25 * Math.min(fw, fh)}" class="vf-center"/>`;
    else {
      const sx = m.x + spot.x * m.w;
      const sy = m.y + spot.y * m.h;
      const r = 0.03 * Math.hypot(m.w, m.h);
      const hot = reading && (reading.clipHi > 0.08 || reading.clipLo > 0.08);
      mark = `<g transform="translate(${sx.toFixed(1)} ${sy.toFixed(1)})" class="${hot ? 'vf-spot vf-spot--hot' : 'vf-spot'}">
        <circle r="${r}"/><line x1="${-r * 1.6}" x2="${-r * 1.15}" y1="0" y2="0"/><line x1="${r * 1.15}" x2="${r * 1.6}" y1="0" y2="0"/></g>`;
    }
    overlay.innerHTML = lines + frame + mark;
  }
  const ro = new ResizeObserver(() => drawOverlay());
  ro.observe(tapBtn);
  video.addEventListener('loadedmetadata', () => drawOverlay());
  img.addEventListener('load', () => drawOverlay());

  tapBtn.addEventListener('click', (e) => {
    const m = mediaRect();
    const px = (e.clientX - m.r.left - m.x) / m.w;
    const py = (e.clientY - m.r.top - m.y) / m.h;
    if (!(px >= 0 && px <= 1 && py >= 0 && py <= 1)) return;
    if (ui.mode === 'zones') {
      zones[zones.next] = { x: px, y: py };
      zones.next = zones.next === 'shadow' ? 'high' : 'shadow';
      ema = null;
      drawOverlay();
      return;
    }
    spot = { x: px, y: py };
    setMode('spot');
  });

  // Arrastrar una foto al visor.
  const vf = $('[data-vf]', main);
  vf.addEventListener('dragover', (e) => {
    e.preventDefault();
    vf.dataset.drag = '';
  });
  vf.addEventListener('dragleave', () => delete vf.dataset.drag);
  vf.addEventListener('drop', (e) => {
    e.preventDefault();
    delete vf.dataset.drag;
    onFile(e.dataTransfer.files?.[0]);
  });

  async function onFile(file) {
    if (!file) return;
    const exif = await readExif(file);
    if (photo?.url) URL.revokeObjectURL(photo.url);
    photo = { url: URL.createObjectURL(file), exif };
    if (exif?.partial) ui.manual = { N: exif.N || ui.manual.N, t: exif.t || ui.manual.t, iso: exif.iso || ui.manual.iso };
    img.src = photo.url;
    await img.decode().catch(() => {});
    setHold(false);
    setSource('photo');
  }

  main.addEventListener('change', (e) => {
    if (e.target.matches('[data-file]')) onFile(e.target.files?.[0]);
  });

  // ======================= Controles =======================
  function setSource(v) {
    ui.source = v;
    save();
    setSegment($('[data-segment="source"]', main), v);
    ema = null;
    reading = null;
    if (v === 'camera') startCam();
    else stopCam();
    drawVF();
    drawReadout();
  }
  function setMode(v) {
    ui.mode = v;
    save();
    setSegment($('[data-segment="mode"]', main), v);
    ema = null;
    drawOverlay();
  }
  // Capturar congela el fotograma (el vídeo se pausa en esa imagen) y fija la lectura.
  function setHold(v) {
    hold = v;
    const b = $('[data-action="hold"]', main);
    b.setAttribute('aria-pressed', String(v));
    b.classList.toggle('key--primary', !v);
    b.innerHTML = `${icon(v ? 'rotate-ccw' : 'camera', 18)} <span>${v ? 'Nueva medida' : 'Capturar'}</span>`;
    if (v) {
      video.pause();
      if (reading?.ev != null) vibrate(30);
      requestAnimationFrame(() => shotEl.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
    } else {
      pick = null;
      if (stream) video.play().catch(() => {});
    }
    vf.toggleAttribute('data-held', v);
    drawShot(true);
  }

  main.addEventListener('click', (e) => {
    const seg = e.target.closest('[data-segment] button');
    if (seg) {
      const name = seg.closest('[data-segment]').dataset.segment;
      if (name === 'source') setSource(seg.dataset.value);
      if (name === 'mode') setMode(seg.dataset.value);
      if (name === 'prio') {
        ui.prio = seg.dataset.value;
        save();
        drawTri(true);
      }
      return;
    }
    const a = e.target.closest('[data-action]')?.dataset.action;
    if (a === 'cam') startCam();
    if (a === 'hold') {
      // Sin datos del sensor ni calibración, el vídeo en vivo no sabe cuánta luz hay:
      // Capturar abre la cámara nativa del teléfono, cuya foto trae el EXIF (f/, tiempo, ISO).
      if (!hold && ui.source === 'camera' && (camState !== 'live' || (reading?.kind === 'rel' && ui.relBase == null))) {
        $('[data-native]', main).click();
        return;
      }
      setHold(!hold);
    }
    if (a === 'cal') {
      cal.hidden = !cal.hidden;
      e.target.closest('[data-action]').setAttribute('aria-expanded', String(!cal.hidden));
      if (!cal.hidden) drawCal();
    }
    if (a === 'cal-close') {
      cal.hidden = true;
      $('[data-action="cal"]', main).setAttribute('aria-expanded', 'false');
    }
    if (a === 'cal-set' && reading) {
      ui.relBase = Number($('[data-ref]', main).value) - reading.raw;
      save();
      drawCal();
    }
    if (a === 'cal-clear') {
      ui.relBase = null;
      save();
      drawCal();
    }
    if (a === 'use-roll' && roll) applyRoll(roll);
    const step = e.target.closest('[data-step]');
    if (step) stepDial(step.closest('[data-dial]').dataset.dial, Number(step.dataset.step));
  });

  // ======================= Calibración y foto sin EXIF =======================
  function drawCal() {
    const abs = reading?.kind === 'abs';
    const s = ui.source === 'camera' && stream ? sensorExposure(stream.getVideoTracks()[0]) : null;
    cal.innerHTML = `
      <div class="panel-head"><h2 class="t-heading">Calibración</h2>
        <button type="button" class="icon-btn" data-action="cal-close" aria-label="Cerrar">${icon('x', 20)}</button></div>
      ${ui.source === 'camera' ? `
        <label class="field"><span class="hx-label">Apertura del lente del móvil</span>
          <input class="input hx-num" type="number" inputmode="decimal" step="0.1" min="0.9" max="4" value="${ui.phoneN}" data-in="phoneN">
          <span class="t-caption muted">La mayoría: f/1.5 a f/2.2. Solo cuenta si el sensor reporta tiempo e ISO.</span></label>
        <label class="field"><span class="hx-label">Focal equivalente del móvil (mm)</span>
          <input class="input hx-num" type="number" inputmode="numeric" step="1" min="10" max="200" value="${ui.phoneEq}" data-in="phoneEq">
          <span class="t-caption muted">Sirve para dibujar el encuadre del lente analógico. Cámara principal: 23–28 mm.</span></label>` : ''}
      ${abs ? `
        <label class="field"><span class="hx-label">Ajuste fino · <span class="hx-num" data-trimv>${ui.trim > 0 ? '+' : ''}${ui.trim.toFixed(1)}</span> EV</span>
          <input class="range" type="range" min="-3" max="3" step="0.1" value="${ui.trim}" data-in="trim">
          <span class="t-caption muted">Compara con un fotómetro de confianza y corrige la diferencia.</span></label>` : `
        <p class="t-caption muted">Apunta a una escena de EV conocido y fija la referencia. Vale mientras la exposición automática de la cámara no cambie mucho: úsalo para comparar zonas.</p>
        <select class="input" data-ref aria-label="Referencia">${REFS.map(([ev, l]) => `<option value="${ev}">EV ${ev} · ${esc(l)}</option>`).join('')}</select>
        <div class="row row--fill">
          <button type="button" class="key key--primary" data-action="cal-set" ${reading ? '' : 'disabled'}>${icon('lock', 18)} Fijar</button>
          ${ui.relBase != null ? `<button type="button" class="key" data-action="cal-clear">${icon('lock-open', 18)} Borrar</button>` : ''}
        </div>`}
      ${ui.source === 'camera' ? `<p class="t-caption faint hx-num">sensor: ${s ? `t=${s.t.toExponential(2)} s · iso=${s.iso}` : 'no reporta exposureTime/iso'}</p>` : ''}`;
  }

  function drawManual() {
    manualEl.innerHTML = `
      <h2 class="t-heading">${photo?.exif ? 'EXIF incompleto' : 'Foto sin EXIF'}</h2>
      <p class="t-caption muted">Escribe con qué se tomó la foto para convertirla en lectura absoluta.</p>
      <div class="manual-grid">
        <label class="field"><span class="hx-label">f/</span><input class="input hx-num" type="number" inputmode="decimal" step="0.1" value="${ui.manual.N}" data-in="m.N"></label>
        <label class="field"><span class="hx-label">Tiempo (s)</span><input class="input hx-num" type="number" inputmode="decimal" step="0.0001" value="${ui.manual.t}" data-in="m.t"></label>
        <label class="field"><span class="hx-label">ISO</span><input class="input hx-num" type="number" inputmode="numeric" value="${ui.manual.iso}" data-in="m.iso"></label>
      </div>`;
  }

  main.addEventListener('input', (e) => {
    const k = e.target.dataset.in;
    if (!k) return;
    const v = Number(e.target.value);
    if (k === 'trim') {
      ui.trim = v;
      $('[data-trimv]', main).textContent = `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
    } else if (k === 'phoneN' && v > 0) ui.phoneN = v;
    else if (k === 'phoneEq' && v >= 10) {
      ui.phoneEq = v;
      drawOverlay();
    }
    else if (k.startsWith('m.') && v > 0) ui.manual = { ...ui.manual, [k.slice(2)]: v };
    ema = null;
    save();
  });

  // ======================= Rollo activo =======================
  async function loadRoll() {
    roll = (await getRoll(settings.get().activeRollId)) || null;
    if (!alive) return;
    if (roll && ui.rollApplied !== roll.id) applyRoll(roll);
    drawRoll();
  }
  function applyRoll(r) {
    const f = matchFilm(r.film);
    if (f) ui.filmId = f.id;
    if (r.shotIso) ui.iso = ISO_SCALE[nearestIndex(ISO_SCALE, r.shotIso)];
    ui.rollApplied = r.id;
    save();
    drawRoll();
    drawTri(true);
  }
  function drawRoll() {
    const el = $('[data-roll]', main);
    el.hidden = !roll;
    if (!roll) return;
    const f = FILMS.find((x) => x.id === ui.filmId);
    const synced = matchFilm(roll.film)?.id === ui.filmId && ISO_SCALE[nearestIndex(ISO_SCALE, roll.shotIso)] === ui.iso;
    el.innerHTML = `
      <div class="panel-head">
        <div class="truncate"><p class="hx-label">Rollo activo</p>
          <p class="t-body truncate">${esc(roll.name)} · <span class="hx-num">${esc(roll.film)} @${roll.shotIso}</span></p></div>
        ${synced ? '' : `<button type="button" class="key" data-action="use-roll">Usar</button>`}
      </div>
      ${!matchFilm(roll.film) ? `<p class="t-caption muted">No hay datos de reciprocidad para «${esc(roll.film)}»; se usa ${esc(f?.name || '')}.</p>` : ''}`;
  }
  const onSettings = () => loadRoll();
  const unsub = settings.subscribe(onSettings);
  changes.addEventListener('change', onSettings);

  // ======================= Diales del triángulo =======================
  const dialDefs = () => {
    const sol = solved();
    return [
      { key: 'iso', label: 'ISO', scale: ISO_SCALE, value: ui.iso, fmt: String },
      { key: 'N', label: 'Apertura', scale: rangeScale(F_SCALE, kit().fMax, kit().fMin), prefix: 'f/', fmt: fmtF, solved: ui.prio === 'S', exact: sol?.N, value: ui.prio === 'S' ? sol?.N ?? ui.N : ui.N },
      { key: 't', label: 'Tiempo', scale: rangeScale(T_SCALE, kit().tFast, kit().tSlow), fmt: fmtTime, solved: ui.prio === 'A', exact: sol?.t, value: ui.prio === 'A' ? sol?.t ?? ui.t : ui.t },
      { key: 'comp', label: 'Compensación', scale: COMP_SCALE, value: ui.comp, fmt: (v) => `${fmtStops(v)} EV`, tick: fmtStops },
    ];
  };
  /** Compensación total: la que elige el usuario más la luz que se comen filtros y fuelle. */
  const extraStops = () => filterStops({ ...ui.filters, focal: kit().focal }).total;
  const compTotal = () => ui.comp + extraStops();
  const solved = () => (reading?.ev == null ? null : solve({ ev100: reading.ev, iso: ui.iso, comp: compTotal(), mode: ui.prio, N: ui.N, t: ui.t }));

  function dialHTML(d) {
    const has = d.solved && d.exact != null && isFinite(d.exact) && d.exact > 0;
    const idx = nearestIndex(d.scale, has ? d.exact : d.value ?? 0);
    const tick = d.tick || d.fmt;
    const off = has ? log2(d.exact / d.scale[idx]) : 0;
    const shown = has ? d.exact : d.scale[idx];
    const ticks = [-2, -1, 0, 1, 2].map((k) => d.scale[idx + k]);
    const pos = Math.max(-2.4, Math.min(2.4, off * 3)) * 20;
    return `
      <div class="dial" data-dial="${d.key}" ${d.solved ? 'data-solved' : ''}>
        <div class="dial-head">
          <span class="hx-label">${d.label}</span>
          <span class="t-readout-md hx-num ${d.solved ? 'dial-solved' : ''}">${d.prefix || ''}${d.fmt(shown)}</span>
          ${has && Math.abs(off) > 0.02 ? `<span class="t-caption muted hx-num">≈ ${d.prefix || ''}${d.fmt(d.scale[idx])}${Math.abs(off) >= 1 / 6 ? ` ${fmtStops(off)}` : ''}</span>` : ''}
        </div>
        <div class="dial-row">
          ${d.solved ? '' : `<button type="button" class="key dial-key" data-step="-1" aria-label="${d.label}: anterior">${icon('chevron-left', 20)}</button>`}
          <div class="dial-strip" ${d.solved ? '' : `tabindex="0" role="slider" aria-label="${d.label}" aria-valuetext="${esc((d.prefix || '') + d.fmt(d.scale[idx]))}"`}>
            ${ticks.map((v, i) => `<span class="hx-num ${i === 2 ? 'is-on' : ''}">${v != null ? tick(v) : ''}</span>`).join('')}
            <i class="dial-mark" style="left:calc(50% + ${pos}%)" aria-hidden="true"></i>
          </div>
          ${d.solved ? '' : `<button type="button" class="key dial-key" data-step="1" aria-label="${d.label}: siguiente">${icon('chevron-right', 20)}</button>`}
        </div>
      </div>`;
  }

  function stepDial(key, delta, fromIdx) {
    const d = dialDefs().find((x) => x.key === key);
    if (!d || d.solved) return;
    const i0 = fromIdx ?? nearestIndex(d.scale, d.value ?? 0);
    const i = Math.max(0, Math.min(d.scale.length - 1, i0 + delta));
    if (d.scale[i] === ui[key]) return;
    ui[key] = d.scale[i];
    save();
    drawTri(true);
    if (key === 'iso') drawRoll();
  }

  tri.addEventListener('keydown', (e) => {
    const dial = e.target.closest('.dial-strip') && e.target.closest('[data-dial]');
    if (!dial) return;
    const k = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!k) return;
    e.preventDefault();
    stepDial(dial.dataset.dial, k);
    $(`[data-dial="${dial.dataset.dial}"] .dial-strip`, tri)?.focus();
  });
  // Arrastre horizontal: un tercio de paso cada 28 px. Escucha en window porque el dial se redibuja.
  tri.addEventListener('pointerdown', (e) => {
    const dial = e.target.closest('.dial-strip') && e.target.closest('[data-dial]:not([data-solved])');
    if (!dial) return;
    const d = dialDefs().find((x) => x.key === dial.dataset.dial);
    drag = { key: d.key, x: e.clientX, idx: nearestIndex(d.scale, d.value ?? 0) };
  });
  const onMove = (e) => {
    if (!drag) return;
    e.preventDefault();
    stepDial(drag.key, Math.round((drag.x - e.clientX) / 28), drag.idx);
  };
  const onUp = () => {
    drag = null;
  };
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  function drawTri(force) {
    const sol = solved();
    const key = `${ui.prio}|${ui.iso}|${ui.N}|${ui.t}|${compTotal()}|${ui.filmId}|${sol ? Math.round(sol.evs * 30) : '-'}`;
    if (!force && key === lastTriKey) return;
    lastTriKey = key;
    // Conserva el foco del teclado al redibujar.
    const act = document.activeElement;
    const focusSel = tri.contains(act)
      ? act.matches('.dial-strip') ? `[data-dial="${act.closest('[data-dial]').dataset.dial}"] .dial-strip`
      : act.dataset.step ? `[data-dial="${act.closest('[data-dial]').dataset.dial}"] [data-step="${act.dataset.step}"]`
      : act.dataset.value ? `[data-segment="prio"] [data-value="${act.dataset.value}"]` : null
      : null;
    tri.innerHTML = `
      <div class="panel-head"><h2 class="t-heading">Triángulo de exposición</h2></div>
      ${segment('prio', ui.prio, [['A', 'Fijar f/'], ['S', 'Fijar tiempo']])}
      <div class="divided">${dialDefs().map(dialHTML).join('')}</div>
      <p class="t-caption muted">${sol ? `EV a ISO ${ui.iso}: <span class="hx-num">${fmtEV(sol.evs)}</span>. El valor en color se calcula; el otro lo fijas tú.` :
        'Sin lectura todavía: apunta la cámara, sube una foto o calibra el modo relativo.'}</p>
      ${kitNotes(sol)}`;
    if (focusSel) $(focusSel, tri)?.focus();
    drawShot(false);
    drawRec(sol ? sol.t : ui.t);
  }

  function kitNotes(sol) {
    const k = kit();
    const notes = checkKit(sol, k, ui.prio).map((n) => `<p class="note ${n.kind === 'bulb' ? '' : 'note--warn'}">${esc(n.text)}</p>`);
    const t = sol ? sol.t : ui.t;
    const lim = handheldLimit(k);
    if (t > lim * 2 ** (1 / 6)) notes.push(`<p class="note">Más lento que ${fmtTime(lim)} (regla 1/focal para ${k.focal} mm en ${esc(formatById(k.format).name)}): usa trípode o apoyo.</p>`);
    return notes.join('');
  }

  // ======================= Equipo =======================
  const kitEl = $('[data-kit]', main);
  let editingKit = false;
  const kitSummary = (k) => `${k.focal} mm · f/${fmtF(k.fMax)}–${fmtF(k.fMin)} · ${fmtTime(k.tFast)}–${fmtTime(k.tSlow)}${k.bulb ? ' + B' : ''}`;
  const opt = (scale, sel, fmt) => scale.map((v) => `<option value="${v}" ${Math.abs(log2(v / sel)) < 0.05 ? 'selected' : ''}>${fmt(v)}</option>`).join('');

  function drawKit() {
    const k = kit();
    kitEl.innerHTML = `
      <div class="panel-head">
        <div class="truncate"><p class="hx-label">Cámara y lente</p></div>
        <div class="row">
          <button type="button" class="key" data-action="kit-edit" aria-expanded="${editingKit}">${icon('pencil', 18)} ${editingKit ? 'Listo' : 'Editar'}</button>
          <button type="button" class="key" data-action="kit-new" aria-label="Nuevo equipo">${icon('plus', 18)}</button>
        </div>
      </div>
      ${ui.kits.length > 1 ? `<select class="input" data-kit-pick aria-label="Equipo">${ui.kits.map((x) => `<option value="${esc(x.id)}" ${x.id === k.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : `<p class="t-heading">${esc(k.name)}</p>`}
      <p class="hx-num t-data muted">${esc(formatById(k.format).name)} · ${kitSummary(k)}</p>
      ${editingKit ? `
        <div class="kit-form">
          <label class="field span-2"><span class="hx-label">Nombre</span><input class="input" data-kf="name" value="${esc(k.name)}" maxlength="40"></label>
          <label class="field"><span class="hx-label">Formato</span><select class="input" data-kf="format">${FORMATS.map((f) => `<option value="${f.id}" ${f.id === k.format ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
          <label class="field"><span class="hx-label">Focal (mm)</span><input class="input hx-num" type="number" inputmode="numeric" min="4" max="1200" step="1" data-kf="focal" value="${k.focal}"></label>
          <label class="field"><span class="hx-label">f/ más abierta</span><select class="input hx-num" data-kf="fMax">${opt(F_SCALE, k.fMax, fmtF)}</select></label>
          <label class="field"><span class="hx-label">f/ más cerrada</span><select class="input hx-num" data-kf="fMin">${opt(F_SCALE, k.fMin, fmtF)}</select></label>
          <label class="field"><span class="hx-label">Obturador más rápido</span><select class="input hx-num" data-kf="tFast">${opt(T_SCALE, k.tFast, fmtTime)}</select></label>
          <label class="field"><span class="hx-label">Obturador más lento</span><select class="input hx-num" data-kf="tSlow">${opt(T_SCALE, k.tSlow, fmtTime)}</select></label>
          <div class="span-2">${toggleB(k.bulb)}</div>
          <p class="t-caption muted span-2">Equivale a ${Math.round(equivFocal(k.focal, k.format))} mm en 35 mm. El recuadro del visor muestra lo que ve este lente.</p>
          ${ui.kits.length > 1 ? `<button type="button" class="key key--danger span-2" data-action="kit-del">${icon('trash', 18)} Borrar este equipo</button>` : ''}
        </div>` : ''}`;
  }
  const toggleB = (on) => `<button type="button" class="toggle" role="switch" data-action="kit-bulb" aria-checked="${on}">
    <span class="toggle-text"><span class="t-body" style="display:block">Tiene posición B</span><span class="t-caption muted" style="display:block">Para exposiciones más largas que el dial.</span></span>
    <span class="toggle-state hx-num t-data muted">${on ? 'SÍ' : 'NO'}</span><span class="toggle-track" aria-hidden="true"></span></button>`;

  /** Ajusta f/ y tiempo fijados al rango del equipo. */
  function clampToKit() {
    const k = kit();
    const fs = rangeScale(F_SCALE, k.fMax, k.fMin);
    const ts = rangeScale(T_SCALE, k.tFast, k.tSlow);
    ui.N = fs[nearestIndex(fs, ui.N)];
    ui.t = ts[nearestIndex(ts, ui.t)];
  }
  function updateKit(patch) {
    const k = kit();
    Object.assign(k, patch);
    if (k.fMin < k.fMax) [k.fMin, k.fMax] = [k.fMax, k.fMin];
    if (k.tSlow < k.tFast) [k.tSlow, k.tFast] = [k.tFast, k.tSlow];
    clampToKit();
    save();
    ema = null;
    drawOverlay();
    drawTri(true);
  }
  kitEl.addEventListener('change', (e) => {
    if (e.target.matches('[data-kit-pick]')) {
      ui.kitId = e.target.value;
      clampToKit();
      save();
      drawKit();
      drawOverlay();
      drawTri(true);
      return;
    }
    const f = e.target.dataset.kf;
    if (!f) return;
    const v = f === 'name' || f === 'format' ? e.target.value : Number(e.target.value);
    if (f === 'name') updateKit({ name: v.trim() || 'Cámara' });
    else if (f === 'focal') v > 0 && updateKit({ focal: Math.round(v) });
    else updateKit({ [f]: v });
    drawKit();
  });
  kitEl.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]')?.dataset.action;
    if (a === 'kit-edit') editingKit = !editingKit;
    else if (a === 'kit-new') {
      const id = `kit-${Date.now().toString(36)}`;
      ui.kits.push({ ...kit(), id, name: `Cámara ${ui.kits.length + 1}` });
      ui.kitId = id;
      editingKit = true;
      save();
    } else if (a === 'kit-del' && ui.kits.length > 1) {
      ui.kits = ui.kits.filter((k) => k.id !== ui.kitId);
      ui.kitId = ui.kits[0].id;
      editingKit = false;
      clampToKit();
      save();
      drawOverlay();
      drawTri(true);
    } else if (a === 'kit-bulb') {
      updateKit({ bulb: !kit().bulb });
    } else return;
    drawKit();
  });

  // ======================= Disparo: qué poner en la cámara =======================
  const shotEl = $('[data-shot]', main);
  let pick = null; // f/ elegida por el usuario en la lista de pares
  let lastShotKey = '';

  /**
   * Todos los pares f/ · tiempo que el equipo puede hacer con la luz medida.
   * Para cada f/ marcada del lente: t = N² / 2^EVs, redondeado a la velocidad marcada más cercana.
   * Si pasa del dial y hay B, se da el tiempo ya corregido por reciprocidad.
   */
  function shotPairs(ev100) {
    const k = kit();
    const film = FILMS.find((f) => f.id === ui.filmId) || FILMS[0];
    const evs = ev100 + log2(ui.iso / 100) - compTotal();
    const ts = rangeScale(T_SCALE, k.tFast, k.tSlow);
    const tol = 2 ** (1 / 6);
    const out = [];
    for (const N of rangeScale(F_SCALE, k.fMax, k.fMin)) {
      const t = (N * N) / 2 ** evs;
      if (t < k.tFast / tol) continue;
      if (t > k.tSlow * tol) {
        if (!k.bulb) continue;
        out.push({ N, t, set: reciprocity(film, t).tc, bulb: true, err: 0 });
      } else {
        const tm = ts[nearestIndex(ts, t)];
        const r = reciprocity(film, tm);
        out.push({ N, t, set: r.tc, marked: tm, bulb: false, err: log2(tm / t), recStops: r.stops });
      }
    }
    return out;
  }

  /** Tres sugerencias: equilibrada (a pulso, cerca de f/8), congelar (la más rápida) y profundidad (la más cerrada a pulso). */
  function shotPicks(pairs) {
    const lim = handheldLimit(kit()) * 2 ** (1 / 6);
    const hand = pairs.filter((p) => !p.bulb && p.set <= lim);
    const pool = hand.length ? hand : pairs;
    const freeze = pairs[0];
    const deep = hand.length ? hand[hand.length - 1] : pairs[pairs.length - 1];
    const best = pool.reduce((a, p) => (Math.abs(log2(p.N / 8)) < Math.abs(log2(a.N / 8)) ? p : a), pool[0]);
    return { best, freeze, deep, handheld: hand.length > 0 };
  }

  const tShow = (p) => (p.bulb ? `B · ${fmtTime(p.set)}` : fmtTime(p.marked));

  function drawShot(force) {
    const ev = reading?.ev;
    const k = kit();
    const key = `${ev == null ? '-' : Math.round(ev * 30)}|${ui.iso}|${compTotal()}|${roll?.id}|${(roll?.frames || []).length}|${ui.filmId}|${ui.kitId}|${JSON.stringify(k)}|${pick}|${hold}|${ui.source}|${reading ? reading.kind : 0}`;
    const state = hold ? '· capturado' : ui.source === 'photo' ? '· foto' : '· en vivo';
    if (!force && key === lastShotKey) return;
    lastShotKey = key;
    if (ev == null) {
      shotEl.innerHTML = `<p class="hx-label">Disparo</p><p class="muted">${reading && ui.source === 'camera'
        ? 'Este navegador no da la exposición del vídeo en vivo. Pulsa Capturar: se abre la cámara del teléfono y su foto trae los datos para calcular el disparo.'
        : 'Apunta al sujeto y pulsa Capturar.'}</p>`;
      return;
    }
    const pairs = shotPairs(ev);
    if (!pairs.length) {
      const notes = checkKit(solve({ ev100: ev, iso: ui.iso, comp: compTotal(), mode: 'A', N: k.fMax, t: 0 }), k, 'A');
      shotEl.innerHTML = `<p class="hx-label">Disparo ${state}</p>
        <p class="t-heading">Con este equipo no hay combinación posible</p>${notes.map((n) => `<p class="note note--warn">${esc(n.text)}</p>`).join('')}`;
      return;
    }
    const picks = shotPicks(pairs);
    const chosen = pairs.find((p) => p.N === pick) || picks.best;
    const tag = (p) => [p === picks.best && 'Equilibrada', p === picks.freeze && 'Congelar movimiento', p === picks.deep && 'Más profundidad'].filter(Boolean);
    shotEl.innerHTML = `
      <div class="panel-head">
        <p class="hx-label">Disparo ${state}</p>
        <p class="hx-num t-caption muted truncate">${esc(k.name)} · ISO ${ui.iso}${ui.comp ? ` · ${fmtStops(ui.comp)} EV` : ''}${extraStops() > 0.05 ? ` · filtros ${fmtStops(extraStops())}` : ''}</p>
      </div>
      <div class="shot-main">
        <div><p class="hx-label">Velocidad</p><p class="t-readout-lg hx-num">${tShow(chosen)}</p></div>
        <div><p class="hx-label">Diafragma</p><p class="t-readout-lg hx-num">f/${fmtF(chosen.N)}</p></div>
      </div>
      ${chosen.bulb ? `<p class="note">Pon B y cronometra ${fmtTime(chosen.set)} (medido ${fmtTime(chosen.t)}, corregido por reciprocidad).</p>` :
        chosen.recStops > 0.05 ? `<p class="note">Con la reciprocidad, expón ${fmtTime(chosen.set)} en lugar de ${fmtTime(chosen.marked)}.</p>` : ''}
      ${!picks.handheld ? '<p class="note note--warn">Ninguna combinación es segura a pulso: usa trípode.</p>' : ''}
      <ul class="pairs" aria-label="Combinaciones equivalentes">
        ${pairs.map((p) => `<li><button type="button" class="pair" data-pick="${p.N}" aria-pressed="${p === chosen}">
          <span class="hx-num pair-n">f/${fmtF(p.N)}</span>
          <span class="hx-num pair-t">${tShow(p)}</span>
          <span class="t-caption pair-tag">${tag(p).join(' · ')}${Math.abs(p.err) >= 1 / 6 ? `${tag(p).length ? ' · ' : ''}${fmtStops(p.err)}` : ''}</span>
        </button></li>`).join('')}
      </ul>
      ${hold || ui.source === 'photo' ? (roll
        ? `<button type="button" class="key key--primary key--block" data-action="save-frame">${icon('check', 18)} Guardar fotograma ${(roll.frames?.length || 0) + 1} en «${esc(roll.name)}»</button>`
        : '<p class="t-caption muted">Activa un rollo en Archivo para guardar esta toma en su hoja de tomas.</p>') : ''}`;
    lastChosen = chosen;
  }
  let lastChosen = null;

  /** Miniatura del fotograma (160 px, JPEG) para la hoja de tomas. */
  function thumb() {
    const src = ui.source === 'camera' ? video : img;
    const w0 = ui.source === 'camera' ? video.videoWidth : img.naturalWidth;
    const h0 = ui.source === 'camera' ? video.videoHeight : img.naturalHeight;
    if (!w0 || !h0) return null;
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = Math.round((160 * h0) / w0);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    try {
      return c.toDataURL('image/jpeg', 0.7);
    } catch {
      return null;
    }
  }

  async function saveFrame() {
    if (!roll || !lastChosen || reading?.ev == null) return;
    const fresh = await getRoll(roll.id);
    const frames = [...(fresh?.frames || [])];
    const k = kit();
    const z = reading.zone?.place;
    frames.push({
      n: frames.length + 1,
      at: Date.now(),
      N: lastChosen.N,
      t: lastChosen.bulb ? lastChosen.set : lastChosen.marked,
      bulb: lastChosen.bulb,
      ev: reading.ev,
      base: reading.base,
      iso: ui.iso,
      comp: ui.comp,
      filters: { ...ui.filters },
      kit: { name: k.name, focal: k.focal, format: k.format, id: k.id },
      film: ui.filmId,
      mode: ui.mode,
      spot: { ...spot },
      zones: { shadow: zones.shadow, high: zones.high },
      dev: z?.dev || null,
      thumb: thumb(),
    });
    const patch = { frames };
    if (z?.dev) patch.devHint = z.dev;
    await updateRoll(roll.id, patch);
    roll = await getRoll(roll.id);
    vibrate([20, 40, 20]);
    setHold(false);
  }
  shotEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="save-frame"]')) {
      e.stopPropagation();
      saveFrame();
      return;
    }
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    pick = Number(b.dataset.pick);
    // La elección pasa al triángulo: queda fijada esa f/ y se calcula el tiempo.
    ui.prio = 'A';
    ui.N = pick;
    save();
    drawShot(true);
    drawTri(true);
  });

  // ======================= Filtros y fuelle =======================
  const filtEl = $('[data-filters]', main);
  function drawFilters() {
    const f = ui.filters;
    const st = filterStops({ ...f, focal: kit().focal });
    filtEl.innerHTML = `
      <div class="panel-head"><h2 class="t-heading">Filtros y fuelle</h2>
        <span class="hx-num t-data ${st.total > 0.05 ? 'dial-solved' : 'muted'}">${st.total > 0.05 ? `${fmtStops(st.total)} pasos` : 'sin pérdida'}</span></div>
      <div class="kit-form" style="border:0;padding:0">
        <label class="field span-2"><span class="hx-label">Filtro de color</span>
          <select class="input" data-ff="color">${COLOR_FILTERS.map((c) => `<option value="${c.id}" ${c.id === f.color ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <div class="field"><span class="hx-label">ND (pasos)</span>
          <div class="stepper"><button type="button" class="key" data-nd="-1" aria-label="Menos ND">${icon('minus', 18)}</button>
            <output class="hx-num t-readout-md">${f.nd}</output>
            <button type="button" class="key" data-nd="1" aria-label="Más ND">${icon('plus', 18)}</button></div></div>
        <label class="field"><span class="hx-label">Extensión de fuelle (mm)</span>
          <input class="input hx-num" type="number" inputmode="numeric" min="0" max="2000" step="1" value="${f.ext}" data-ff="ext"></label>
        <div class="span-2"><button type="button" class="toggle" role="switch" data-ff-pol aria-checked="${f.pol}">
          <span class="toggle-text"><span class="t-body" style="display:block">Polarizador</span><span class="t-caption muted" style="display:block">Suma 1½ pasos.</span></span>
          <span class="toggle-state hx-num t-data muted">${f.pol ? 'SÍ' : 'NO'}</span><span class="toggle-track" aria-hidden="true"></span></button></div>
        ${st.bellows > 0.05 ? `<p class="t-caption muted span-2">Fuelle: factor ((${kit().focal} + ${f.ext}) / ${kit().focal})² = ${fmtStops(st.bellows)} pasos.</p>` : ''}
      </div>`;
  }
  const setFilters = (patch) => {
    ui.filters = { ...ui.filters, ...patch };
    save();
    drawFilters();
    drawTri(true);
  };
  filtEl.addEventListener('change', (e) => {
    const k = e.target.dataset.ff;
    if (k === 'color') setFilters({ color: e.target.value });
    if (k === 'ext') setFilters({ ext: Math.max(0, Number(e.target.value) || 0) });
  });
  filtEl.addEventListener('click', (e) => {
    const nd = e.target.closest('[data-nd]');
    if (nd) setFilters({ nd: Math.max(0, Math.min(13, ui.filters.nd + Number(nd.dataset.nd))) });
    if (e.target.closest('[data-ff-pol]')) setFilters({ pol: !ui.filters.pol });
  });

  // ======================= Reciprocidad =======================
  function drawRec(tm) {
    const film = FILMS.find((f) => f.id === ui.filmId) || FILMS[0];
    const r = reciprocity(film, tm);
    const active = tm >= 1 && film.model.type !== 'none';
    const pos = (x) => Math.max(0, Math.min(100, (log2(Math.max(x, 1)) / log2(3600)) * 100));
    const sel = $('[data-film]', rec);
    if (sel.value !== film.id) sel.value = film.id;
    $('[data-rec-body]', rec).innerHTML = `
      <div class="rec-row">
        <div><p class="hx-label">Medido</p><p class="t-readout-md hx-num">${fmtTime(tm)}</p></div>
        <span class="faint" aria-hidden="true">${icon('chevron-right', 20)}</span>
        <div><p class="hx-label">Exponer</p><p class="t-readout-md hx-num ${active && r.stops > 0.05 ? 'dial-solved' : ''}">${fmtTime(r.tc)}</p></div>
      </div>
      <div>
        <div class="rec-bar"><span style="width:${pos(tm)}%"></span><b style="left:${pos(tm)}%;width:${Math.max(0, pos(r.tc) - pos(tm))}%"></b></div>
        <div class="rec-scale hx-num t-caption faint"><span>1"</span><span>10"</span><span>1′</span><span>10′</span><span>1h</span></div>
      </div>
      <p class="t-caption muted">${active ? `Añade <span class="hx-num">${fmtStops(r.stops)}</span> paso(s).${r.dev ? ` Kodak recomienda <span class="hx-num">${r.dev}%</span> de tiempo de revelado.` : ''}` :
        'Por debajo de 1 s no hace falta corregir.'}</p>
      ${film.src ? `<p class="${film.est ? 'note note--warn' : 't-caption faint'}">Fuente: ${esc(film.src)}${film.est ? '. Haz horquillado de +1 paso.' : '.'}</p>` : ''}`;
  }
  rec.innerHTML = `
    <div class="panel-head"><h2 class="t-heading">Reciprocidad</h2>${icon('hourglass', 20)}</div>
    <select class="input" data-film aria-label="Película">
      ${FILMS.map((f) => `<option value="${f.id}">${esc(f.name)}${f.iso ? ` · ISO ${f.iso}` : ''}</option>`).join('')}
    </select>
    <div class="rec-body" data-rec-body></div>`;
  rec.addEventListener('change', (e) => {
    if (!e.target.matches('[data-film]')) return;
    ui.filmId = e.target.value;
    const f = FILMS.find((x) => x.id === ui.filmId);
    if (f?.iso && !roll) ui.iso = f.iso;
    save();
    drawRoll();
    drawTri(true);
  });

  // ======================= Lectura =======================
  function drawReadout() {
    const ev = reading?.ev;
    const has = ev != null && isFinite(ev);
    $('[data-ev]', main).textContent = has ? fmtEV(ev) : '––.–';
    $('[data-lum]', main).textContent = has ? `${fmtLum(luminanceFromEV(ev))} cd/m²` : '—';
    $('[data-dk]', main).textContent = ui.mode === 'spot' ? 'Zona (vs. promedio)' : ui.mode === 'zones' ? 'Sombra · Luz (EV)' : 'Δ gris medio';
    const zEl = $('[data-zone]', main);
    zEl.hidden = ui.mode !== 'zones';
    if (ui.mode === 'zones') {
      const z = reading?.zone;
      const p = z?.place;
      zEl.textContent = !zones.shadow ? 'Toca la sombra donde quieres conservar detalle.'
        : !zones.high ? 'Ahora toca la luz más alta donde quieres conservar detalle.'
        : p ? `Sombra en Zona III, luces en Zona ${zoneName(p.highZone)}: rango de ${fmtStops(p.range).replace('+', '')} pasos. ${p.note}`
        : 'Calibra o usa una foto para ubicar las zonas.';
    }
    if (reading) {
      const zone = Math.max(0, Math.min(10, Math.round(5 + reading.zoneDelta)));
      $('[data-delta]', main).textContent = ui.mode === 'spot' ? `${ZONES[zone]}  ${fmtStops(reading.zoneDelta)}`
        : ui.mode === 'zones' ? `${reading.zone?.shEV != null ? fmtEV(reading.zone.shEV) : '—'} · ${reading.zone?.hiEV != null ? fmtEV(reading.zone.hiEV) : '—'}`
        : `${fmtStops(reading.raw)} EV`;
    } else $('[data-delta]', main).textContent = '—';
    let status = 'Esperando imagen';
    if (reading?.kind === 'abs') status = ui.source === 'photo' ? (photo?.exif && !photo.exif.partial ? 'Absoluta · EXIF' : 'Absoluta · datos manuales') : `Absoluta · sensor ${fmtTime(reading.sensor.t)} ISO ${Math.round(reading.sensor.iso)}`;
    else if (reading) status = has ? 'Relativa · calibrada' : 'Relativa · sin calibrar';
    $('[data-status]', main).textContent = status;
    const clip = $('[data-clip]', main);
    clip.hidden = !(reading && (reading.clipHi > 0.08 || reading.clipLo > 0.08));
    if (!clip.hidden) clip.textContent = reading.clipHi > 0.08 ? 'Zona quemada en la imagen: la lectura real es más alta de lo que marca.' : 'Zona en negro puro: la lectura real es más baja de lo que marca.';
    $('[data-relhint]', main).hidden = !(reading?.kind === 'rel' && !has);
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    if (hold || drag || now - lastTick < 120) return;
    lastTick = now;
    let px = null;
    let base = null;
    let kind = 'rel';
    let sensor = null;
    if (ui.source === 'camera' && camState === 'live') {
      if (video.readyState < 2) return;
      px = grab(video, video.videoWidth, video.videoHeight, canvas);
      sensor = sensorExposure(stream?.getVideoTracks()[0]);
      if (sensor) {
        base = evFromSettings(ui.phoneN, sensor.t, sensor.iso);
        kind = 'abs';
      }
    } else if (ui.source === 'photo' && photo && img.complete && img.naturalWidth) {
      px = grab(img, img.naturalWidth, img.naturalHeight, canvas);
      const e = photo.exif && !photo.exif.partial ? photo.exif : ui.manual;
      base = evFromSettings(e.N, e.t, e.iso);
      kind = 'abs';
    }
    if (!px) return;
    const frame = frameFrac(px.width, px.height);
    const m = meter(px, { mode: ui.mode === 'zones' ? 'center' : ui.mode, spot, frame });
    if (!m) return;
    const avg = ui.mode === 'spot' ? meter(px, { mode: 'center', spot, frame }) : m;
    const off = kind === 'abs' ? base + ui.trim : ui.relBase; // EV de la imagen: EV_zona = off + Δ
    let ev = off == null ? null : off + m.stops;
    let zone = null;
    if (ui.mode === 'zones') {
      const sh = zones.shadow && meter(px, { mode: 'spot', spot: zones.shadow, frame });
      const hi = zones.high && meter(px, { mode: 'spot', spot: zones.high, frame });
      zone = { shEV: sh && off != null ? off + sh.stops : null, hiEV: hi && off != null ? off + hi.stops : null };
      if (zone.shEV != null && zone.hiEV != null) {
        zone.place = zonePlacement(zone.shEV, zone.hiEV, filmKind());
        ev = zone.place.settingsEV;
      } else if (zone.shEV != null) ev = zone.shEV + 2;
    }
    // Suavizado exponencial en vivo: la lectura no baila con el ruido del sensor.
    ema = ev == null ? null : ema == null || ui.source === 'photo' ? ev : ema + 0.35 * (ev - ema);
    const prevKind = reading?.kind;
    reading = { ev: ema, raw: m.stops, base: off, kind, sensor, zone, clipHi: m.clipHi, clipLo: m.clipLo, zoneDelta: m.stops - avg.stops };
    drawReadout();
    if (ui.mode === 'spot') drawOverlay();
    if (recallPending) {
      recallPending = false;
      setHold(true);
    }
    drawTri(false);
    drawShot(false);
    if (!cal.hidden && prevKind !== kind) drawCal();
  }

  /** B/N o color: manda el proceso del rollo activo; si no, el tipo de la película elegida. */
  function filmKind() {
    if (roll?.process === 'bn') return 'bn';
    if (roll?.process === 'c41' || roll?.process === 'e6') return 'color';
    return FILMS.find((f) => f.id === ui.filmId)?.kind || 'bn';
  }

  // ======================= Retomar un fotograma guardado (desde Archivo) =======================
  let recallPending = false;
  async function recall() {
    let req = null;
    try {
      req = JSON.parse(sessionStorage.getItem('haluro.medir.recall') || 'null');
      sessionStorage.removeItem('haluro.medir.recall');
    } catch {
      return;
    }
    if (!req) return;
    const r = await getRoll(req.rollId);
    const f = r?.frames?.[req.index];
    if (!f || !f.thumb || f.base == null) return;
    if (ui.kits.some((k) => k.id === f.kit?.id)) ui.kitId = f.kit.id;
    Object.assign(ui, { iso: f.iso, comp: f.comp || 0, filters: { ...DEFAULT_UI.filters, ...f.filters }, filmId: f.film || ui.filmId, mode: f.mode || 'center' });
    if (f.spot) spot = f.spot;
    if (f.zones) Object.assign(zones, f.zones, { next: 'shadow' });
    save();
    // La miniatura se mide con la misma exposición de base que tenía la toma original.
    photo = { url: f.thumb, exif: { N: 1, t: 2 ** -f.base, iso: 100 }, recalled: true };
    img.src = f.thumb;
    await img.decode().catch(() => {});
    pick = f.N;
    setSegment($('[data-segment="mode"]', main), ui.mode);
    setSource('photo');
    clampToKit();
    drawKit();
    drawFilters();
    drawTri(true);
    recallPending = true;
  }

  // ======================= Inicio =======================
  clampToKit();
  drawKit();
  drawFilters();
  drawTri(true);
  drawVF();
  loadRoll();
  if (ui.source === 'camera') startCam();
  raf = requestAnimationFrame(tick);
  recall();

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    ro.disconnect();
    stopCam();
    if (photo?.url) URL.revokeObjectURL(photo.url);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    changes.removeEventListener('change', onSettings);
    unsub();
  };
}

function formulas() {
  const f = (t, eq, p) => `<div class="field"><p class="t-body"><strong>${t}</strong></p><p class="formula hx-num t-data">${eq}</p><p>${p}</p></div>`;
  return `
    <details class="panel explain">
      <summary class="t-heading">${icon('sigma', 18)} Fórmulas</summary>
      ${f('Valor de exposición', 'EV = log₂(N² / t) · EV_ISO = EV₁₀₀ + log₂(ISO/100)', 'Cada +1 EV es la mitad de luz admitida. Fijado el EV de la escena, cualquier par f/–tiempo con el mismo N²/t da la misma exposición.')}
      ${f('Luminancia de la escena', 'L = K · 2^EV₁₀₀ / 100, K = 12,5 cd/m²', 'K es la constante de calibración de los fotómetros de luz reflejada (ISO 2720). El fotómetro supone que lo medido es gris medio (≈ 18 % de reflectancia).')}
      ${f('De píxeles a pasos', 'Y = 0,2126 R + 0,7152 G + 0,0722 B (lineal) · Δ = log₂(Y / 0,18)', 'Los píxeles se pasan de sRGB a luz lineal antes de promediar. La ponderada usa un peso gaussiano centrado (σ = ¼ del lado menor); la puntual promedia un círculo de radio 3 % de la diagonal.')}
      ${f('Lectura absoluta', 'EV_zona = log₂(N_cam² / t_cam) − log₂(ISO_cam/100) + Δ', 'Si se sabe con qué exposición se capturó la imagen (EXIF o metadatos del sensor), el brillo de cada zona respecto al gris medio da su EV real.')}
      ${f('Fallo de reciprocidad', 'Tc = Tm^p (Ilford) · tablas log–log (Kodak)', 'En exposiciones largas la emulsión pierde sensibilidad. Ilford publica el exponente p por película; Kodak publica tablas a 1, 10 y 100 s, que aquí se interpolan en escala logarítmica.')}
    </details>`;
}
