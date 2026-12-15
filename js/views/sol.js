// Sol: brújula solar con la ubicación (GPS o manual), el magnetómetro del teléfono y la línea
// de tiempo del día. Fórmulas en ../lib/sol.js.
import { $, $$, esc, segment, setSegment } from '../dom.js';
import { icon } from '../icons.js';
import {
  addDays, angleDiff, cardinal, clock, dayInfo, dayStart, fmtOffset, H, headingFrom, isoDate, lightType,
  nauticalOffset, parseCoords, phaseOf, PHASES, shadow, smoothAngle, sunPosition, tzOffset,
} from '../lib/sol.js';
import { keepAwake } from '../wakelock.js';

const UI_KEY = 'haluro.sol.ui';
const MIN = 60000;
const hasOrientation = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
const touchDevice = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;

const DEFAULT_UI = {
  loc: null, // { lat, lon, src: 'gps' | 'manual', acc, ts }
  tz: 'auto', // 'auto' (zona del dispositivo) o desfase fijo en minutos
  mode: hasOrientation && touchDevice ? 'sensor' : 'north', // sensor · manual · north
  manualHeading: 0,
  offset: 0, // corrección de la brújula (declinación magnética + calibración), en grados
};

const readUI = () => {
  try {
    return { ...DEFAULT_UI, ...JSON.parse(localStorage.getItem(UI_KEY) || '{}') };
  } catch {
    return { ...DEFAULT_UI };
  }
};
const writeUI = (ui) => {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(ui));
  } catch {
    /* sin almacenamiento */
  }
};

const TZ_CHOICES = [
  ...Array.from({ length: 27 }, (_, i) => (i - 12) * 60),
  -570, -210, 210, 270, 330, 345, 390, 525, 570, 630, 765,
].sort((a, b) => a - b);

const n1 = (v) => v.toFixed(1).replace('-', '−');
const deg = (v) => `${Math.round(v) % 360}°`;
const fmtLat = (v) => `${Math.abs(v).toFixed(4)}° ${v >= 0 ? 'N' : 'S'}`;
const fmtLon = (v) => `${Math.abs(v).toFixed(4)}° ${v >= 0 ? 'E' : 'O'}`;
const fmtDur = (min) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min`;
const pt = (az, r) => {
  const a = (az * Math.PI) / 180;
  return [r * Math.sin(a), -r * Math.cos(a)];
};
const skyR = (alt) => (100 * (90 - Math.max(0, alt))) / 90;
const f1 = (v) => v.toFixed(1);

export function renderSol(main) {
  const ui = readUI();
  const save = () => writeUI(ui);
  const today = () => isoDate(Date.now(), ui.tz);
  let date = today();
  let follow = true; // la hora elegida sigue al reloj
  let selMs = Date.now();
  let day = null;
  let dayKey = '';
  let sensor = 'off'; // off · waiting · on · denied · none · insecure
  let raw = null; // rumbo del sensor sin corregir
  let smooth = null;
  let axis = 'top';
  let accuracy = null;
  let evName = null;
  let noAbsTimer = 0;
  let raf = 0;
  let geo = 'idle'; // idle · busy · error
  let geoMsg = '';
  let alive = true;
  let calOpen = false;

  main.innerHTML = `
    <div class="sol">
      <div class="sol-col">
        <section class="panel" data-noloc hidden></section>
        <section class="panel sol-dial" data-dialpanel>
          <dl class="sol-read" data-read></dl>
          <div class="sky" data-sky>
            <svg viewBox="-128 -128 256 256" role="img" aria-label="Brújula solar">
              <g data-rot></g>
              <g data-labels></g>
              <g class="sky-fixed">
                <path class="sky-lubber" d="M0 -101 L-6 -113 L6 -113 Z"/>
                <path class="sky-you" d="M-5 0H5M0 -5V5"/>
              </g>
            </svg>
          </div>
          <div class="sol-heading">
            <p class="t-data hx-num" data-head></p>
            <p class="t-caption" data-light></p>
          </div>
          ${segment('mode', ui.mode, [['sensor', 'Brújula'], ['manual', 'Manual'], ['north', 'Norte arriba']])}
          <div data-modebox></div>
        </section>
        <section class="panel" data-cal hidden></section>
      </div>
      <div class="sol-col">
        <section class="panel" data-time></section>
        <section class="panel" data-events></section>
        <section class="panel" data-loc></section>
        ${formulas()}
      </div>
    </div>`;

  const sky = $('[data-sky] svg', main);
  const rotG = $('[data-rot]', main);
  const labelsG = $('[data-labels]', main);
  const timeEl = $('[data-time]', main);
  const eventsEl = $('[data-events]', main);
  const locEl = $('[data-loc]', main);
  const calEl = $('[data-cal]', main);
  const modeBox = $('[data-modebox]', main);
  const noLoc = $('[data-noloc]', main);

  // ======================= Cálculo =======================
  const window_ = () => {
    const start = dayStart(date, ui.tz);
    return { start, end: dayStart(addDays(date, 1), ui.tz) };
  };

  function ensureDay() {
    if (!ui.loc) return (day = null);
    const key = `${date}|${ui.loc.lat}|${ui.loc.lon}|${ui.tz}`;
    if (key === dayKey && day) return day;
    const { start, end } = window_();
    day = dayInfo(start, end, ui.loc.lat, ui.loc.lon);
    dayKey = key;
    return day;
  }

  const sunAt = (ms) => sunPosition(ms, ui.loc.lat, ui.loc.lon);

  function heading() {
    if (ui.mode === 'north') return 0;
    if (ui.mode === 'manual') return ui.manualHeading;
    return smooth == null ? 0 : smooth;
  }

  // ======================= Brújula (SVG) =======================
  function drawSky() {
    if (!day) return;
    const parts = [];
    // Anillos de altura: horizonte, 30° y 60°.
    parts.push('<circle class="sky-ring sky-ring--horizon" r="100"/>');
    parts.push('<circle class="sky-ring" r="66.67"/><circle class="sky-ring" r="33.33"/>');
    for (let a = 0; a < 360; a += 5) {
      const long = a % 30 === 0;
      const [x1, y1] = pt(a, 100);
      const [x2, y2] = pt(a, long ? 110 : 105);
      parts.push(`<line class="sky-tick${a === 0 ? ' sky-tick--n' : ''}" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`);
    }
    // Trayectoria del día (cada 5 min); los tramos con el sol por debajo de 6° van en dorado.
    const { start, end } = day;
    let seg = [];
    let segCls = '';
    const flush = () => {
      if (seg.length > 1) parts.push(`<polyline class="sky-path sky-path--${segCls}" points="${seg.join(' ')}"/>`);
      seg = [];
    };
    for (let ms = start; ms <= end; ms += 5 * MIN) {
      const s = sunAt(ms);
      if (s.altApp <= 0) {
        flush();
        continue;
      }
      const cls = s.alt < H.golden ? 'golden' : 'day';
      const [x, y] = pt(s.az, skyR(s.altApp));
      if (cls !== segCls && seg.length) {
        seg.push(`${f1(x)},${f1(y)}`);
        flush();
      }
      segCls = cls;
      seg.push(`${f1(x)},${f1(y)}`);
    }
    flush();
    // Marcas de hora entera sobre la trayectoria.
    const firstHour = start + ((60 - (new Date(start + tzOffset(start, ui.tz) * MIN).getUTCMinutes())) % 60) * MIN;
    for (let ms = firstHour; ms < end; ms += 60 * MIN) {
      const s = sunAt(ms);
      if (s.altApp <= 0) continue;
      const [x, y] = pt(s.az, skyR(s.altApp));
      parts.push(`<circle class="sky-hour" cx="${f1(x)}" cy="${f1(y)}" r="1.6"/>`);
    }
    // Azimut de salida y puesta en el horizonte.
    for (const e of [day.rise, day.set]) {
      if (!e) continue;
      const [x1, y1] = pt(e.az, 92);
      const [x2, y2] = pt(e.az, 100);
      parts.push(`<line class="sky-riseset" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`);
    }
    // Sombra y sol en la hora elegida.
    const s = sunAt(selMs);
    const sh = shadow(s.altApp, s.az);
    if (sh) {
      const len = (Math.min(sh.ratio, 4) / 4) * 95;
      const [x, y] = pt(sh.dir, len);
      parts.push(`<line class="sky-shadow" x1="0" y1="0" x2="${f1(x)}" y2="${f1(y)}"/>`);
      if (sh.ratio > 4) parts.push(`<circle class="sky-shadow-end" cx="${f1(x)}" cy="${f1(y)}" r="2.5"/>`);
    }
    if (s.altApp > 0) {
      const [x, y] = pt(s.az, skyR(s.altApp));
      parts.push(`<line class="sky-ray" x1="0" y1="0" x2="${f1(x)}" y2="${f1(y)}"/>`);
      parts.push(`<circle class="sky-sun" cx="${f1(x)}" cy="${f1(y)}" r="7"/>`);
    } else {
      const [x, y] = pt(s.az, 100);
      parts.push(`<circle class="sky-sun sky-sun--below" cx="${f1(x)}" cy="${f1(y)}" r="6"/>`);
    }
    rotG.innerHTML = parts.join('');
    drawHeading();
  }

  /** Lo que depende del rumbo: giro del disco, letras (siempre derechas) y lectura relativa. */
  function drawHeading() {
    if (!day) return;
    const h = heading();
    rotG.setAttribute('transform', `rotate(${f1(-h)})`);
    const lab = [];
    for (const [a, t, cls] of [[0, 'N', 'n'], [90, 'E', ''], [180, 'S', ''], [270, 'O', '']]) {
      const [x, y] = pt(a - h, 119);
      lab.push(`<text class="sky-card${cls ? ' sky-card--n' : ''}" x="${f1(x)}" y="${f1(y)}">${t}</text>`);
    }
    for (let a = 30; a < 360; a += 30) {
      if (a % 90 === 0) continue;
      const [x, y] = pt(a - h, 119);
      lab.push(`<text class="sky-deg" x="${f1(x)}" y="${f1(y)}">${a}</text>`);
    }
    for (const e of [day.rise, day.set]) {
      if (!e) continue;
      const [x, y] = pt(e.az - h, 82);
      lab.push(`<text class="sky-time" x="${f1(x)}" y="${f1(y)}">${clock(e.ms, ui.tz)}</text>`);
    }
    const [x30, y30] = pt(45 - h, 66.67);
    lab.push(`<text class="sky-alt" x="${f1(x30 + 3)}" y="${f1(y30)}">30°</text>`);
    const [x60, y60] = pt(45 - h, 33.33);
    lab.push(`<text class="sky-alt" x="${f1(x60 + 3)}" y="${f1(y60)}">60°</text>`);
    labelsG.innerHTML = lab.join('');

    const s = sunAt(selMs);
    const head = $('[data-head]', main);
    const light = $('[data-light]', main);
    if (ui.mode === 'north') {
      head.textContent = 'Norte arriba · gira tú el mapa';
      light.textContent = 'Elige Brújula o Manual para ver la luz respecto a tu encuadre.';
      return;
    }
    if (ui.mode === 'sensor' && sensor !== 'on') {
      head.textContent = 'Brújula sin lectura';
      light.textContent = '';
      return;
    }
    const rel = angleDiff(h, s.az);
    const who = ui.mode === 'sensor' ? (axis === 'camera' ? 'La cámara apunta a' : 'El borde superior apunta a') : 'Encuadre hacia';
    head.textContent = `${who} ${deg(h)} ${cardinal(h)} · sol ${Math.abs(Math.round(rel))}° a la ${rel >= 0 ? 'derecha' : 'izquierda'}`;
    const lt = lightType(h, s.az, s.altApp);
    light.textContent = lt ? lt.text : 'El sol está bajo el horizonte.';
  }

  function drawRead() {
    const s = sunAt(selMs);
    const sh = shadow(s.altApp, s.az);
    const ph = phaseOf(s.alt);
    $('[data-read]', main).innerHTML = `
      <div><dt class="hx-label">Azimut</dt><dd class="t-readout-md hx-num">${deg(s.az)} <span class="t-data muted">${cardinal(s.az)}</span></dd></div>
      <div><dt class="hx-label">Altura</dt><dd class="t-readout-md hx-num">${n1(s.altApp)}°</dd></div>
      <div><dt class="hx-label">Sombra de 1 m</dt><dd class="t-readout-md hx-num">${
        sh ? (sh.ratio > 99 ? '>99 m' : `${sh.ratio.toFixed(sh.ratio < 10 ? 2 : 1)} m`) : '—'
      }</dd></div>
      <div><dt class="hx-label">Hacia</dt><dd class="t-readout-md hx-num">${sh ? `${deg(sh.dir)} <span class="t-data muted">${cardinal(sh.dir)}</span>` : '—'}</dd></div>
      <p class="sol-phase t-caption" data-phase="${ph}"><span class="lamp" aria-hidden="true"></span>${esc(PHASES[ph])} · ${clock(selMs, ui.tz)}${follow ? ' (ahora)' : ''}</p>`;
  }

  // ======================= Línea de tiempo =======================
  const TL = { w: 1440, top: 8, h: 120 };
  const yOf = (alt) => TL.top + ((90 - Math.max(-20, Math.min(90, alt))) / 110) * TL.h;
  const xOf = (ms) => ((ms - day.start) / (day.end - day.start)) * TL.w;

  function drawTime() {
    if (!day) {
      timeEl.innerHTML = '';
      return;
    }
    const isToday = date === today();
    // Bandas por fase de luz.
    const bands = [];
    const n = day.alts.length - 1;
    let from = 0;
    for (let i = 1; i <= n; i++) {
      const p = phaseOf(day.alts[from]);
      if (i === n || phaseOf(day.alts[i]) !== p) {
        bands.push(`<rect class="tl-band tl-band--${p}" x="${f1((from / n) * TL.w)}" y="0" width="${f1(((i - from) / n) * TL.w + 0.5)}" height="${TL.top * 2 + TL.h}"/>`);
        from = i;
      }
    }
    const curve = [];
    for (let i = 0; i <= n; i += 5) curve.push(`${f1((i / n) * TL.w)},${f1(yOf(day.alts[i]))}`);
    const ticks = [];
    for (let hr = 0; hr <= 24; hr += 3) {
      const x = (hr / 24) * TL.w;
      ticks.push(`<line class="tl-tick" x1="${x}" x2="${x}" y1="${TL.top + TL.h}" y2="${TL.top + TL.h + 8}"/>`);
    }
    const nowX = isToday ? xOf(Date.now()) : null;
    timeEl.innerHTML = `
      <div class="panel-head">
        <div class="sol-date">
          <button type="button" class="key dial-key" data-day="-1" aria-label="Día anterior">${icon('chevron-left', 18)}</button>
          <input type="date" class="input hx-num" value="${date}" data-date aria-label="Fecha">
          <button type="button" class="key dial-key" data-day="1" aria-label="Día siguiente">${icon('chevron-right', 18)}</button>
        </div>
        <button type="button" class="key" data-now ${follow ? 'aria-pressed="true"' : ''}>Ahora</button>
      </div>
      <div class="tl-wrap">
        <svg class="tl" viewBox="0 0 ${TL.w} ${TL.top * 2 + TL.h}" preserveAspectRatio="none" tabindex="0" role="slider"
          aria-label="Hora del día" aria-valuemin="0" aria-valuemax="1440" aria-valuenow="${Math.round((selMs - day.start) / MIN)}"
          aria-valuetext="${clock(selMs, ui.tz)}" data-tl>
          ${bands.join('')}
          <line class="tl-horizon" x1="0" x2="${TL.w}" y1="${f1(yOf(0))}" y2="${f1(yOf(0))}"/>
          ${ticks.join('')}
          <polyline class="tl-curve" points="${curve.join(' ')}"/>
          ${nowX != null ? `<line class="tl-now" x1="${f1(nowX)}" x2="${f1(nowX)}" y1="0" y2="${TL.top * 2 + TL.h}"/>` : ''}
          <line class="tl-cursor" data-cursor y1="0" y2="${TL.top * 2 + TL.h}"/>
        </svg>
        <div class="tl-hours hx-num t-caption faint" aria-hidden="true">${[0, 3, 6, 9, 12, 15, 18, 21, 24]
          .map((h) => `<span>${String(h).padStart(2, '0')}</span>`)
          .join('')}</div>
      </div>
      <div class="tl-legend t-caption muted">
        <span><i class="tl-key tl-band--azul"></i>Hora azul</span>
        <span><i class="tl-key tl-band--dorada"></i>Hora dorada</span>
        <span><i class="tl-key tl-band--dia"></i>Día</span>
        <span><i class="tl-key tl-band--nautico"></i>Crepúsculo</span>
      </div>`;
    placeCursor();
  }

  function placeCursor() {
    const c = $('[data-cursor]', timeEl);
    if (!c || !day) return;
    const x = f1(xOf(selMs));
    c.setAttribute('x1', x);
    c.setAttribute('x2', x);
    const svg = $('[data-tl]', timeEl);
    svg.setAttribute('aria-valuenow', String(Math.round((selMs - day.start) / MIN)));
    svg.setAttribute('aria-valuetext', clock(selMs, ui.tz));
  }

  function drawEvents() {
    if (!day) {
      eventsEl.innerHTML = '';
      return;
    }
    const now = Date.now();
    const isToday = date === today();
    const rows = day.events
      .map((e) => {
        const key = e.h === H.horizon || e.h == null;
        const past = isToday && e.ms < now;
        const extra = e.h === H.horizon ? `${deg(e.az)} ${cardinal(e.az)}` : e.h == null ? `${n1(e.alt)}° alt.` : '';
        return `<li class="ev${key ? ' ev--key' : ''}${past ? ' ev--past' : ''}" data-ms="${Math.round(e.ms)}">
          <button type="button" class="ev-btn">
            <span class="hx-num t-data ev-time">${clock(e.ms, ui.tz)}</span>
            <span class="ev-label">${esc(e.label)}</span>
            <span class="hx-num t-caption muted">${extra}</span>
          </button></li>`;
      })
      .join('');
    const polar = day.polar
      ? `<p class="note note--warn">${day.polar === 'dia' ? 'Sol de medianoche: el sol no se pone en todo el día.' : 'Noche polar: el sol no sale en todo el día.'}</p>`
      : '';
    eventsEl.innerHTML = `
      <div class="panel-head"><h2 class="t-heading">El sol hoy</h2>
        <span class="t-caption muted hx-num">Luz ${fmtDur(day.daylight)}</span></div>
      ${polar}
      <ol class="ev-list">${rows}</ol>
      <p class="t-caption faint">Toca un evento para ver la luz a esa hora. Horas en ${esc(tzLabel())}.</p>`;
  }

  // ======================= Ubicación =======================
  function tzLabel() {
    return ui.tz === 'auto' ? `hora del dispositivo (${fmtOffset(tzOffset(selMs, 'auto'))})` : fmtOffset(ui.tz);
  }

  function drawLoc() {
    const l = ui.loc;
    const tzWarn =
      l && Math.abs(nauticalOffset(l.lon) - tzOffset(selMs, ui.tz)) > 90
        ? `<p class="note note--warn">Esta ubicación parece estar en otro huso (${fmtOffset(nauticalOffset(l.lon))} aprox.). Elige su huso abajo para leer sus horas locales.</p>`
        : '';
    const src = l
      ? l.src === 'gps'
        ? `GPS${l.acc ? ` ±${Math.round(l.acc)} m` : ''} · ${new Date(l.ts).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}`
        : 'Escrita a mano'
      : '';
    locEl.innerHTML = `
      <div class="panel-head"><h2 class="t-heading">Ubicación</h2>${icon('map-pin', 20)}</div>
      ${l ? `<dl class="kv"><dt class="muted">Latitud</dt><dd class="hx-num t-data">${fmtLat(l.lat)}</dd>
        <dt class="muted">Longitud</dt><dd class="hx-num t-data">${fmtLon(l.lon)}</dd>
        <dt class="muted">Origen</dt><dd class="t-caption">${esc(src)}</dd></dl>` : ''}
      <button type="button" class="key key--block" data-gps ${geo === 'busy' ? 'disabled' : ''}>${icon('locate-fixed', 18)} ${
        geo === 'busy' ? 'Buscando…' : 'Usar mi ubicación'
      }</button>
      ${geoMsg ? `<p class="note${geo === 'error' ? ' note--warn' : ''}">${esc(geoMsg)}</p>` : ''}
      <form class="sol-coords" data-coords>
        <label class="field"><span class="hx-label">O escribe latitud, longitud</span>
          <input class="input hx-num" name="c" inputmode="text" autocomplete="off" placeholder="9.2417, -74.4264"
            value="${l ? `${l.lat.toFixed(4)}, ${l.lon.toFixed(4)}` : ''}"></label>
        <button type="submit" class="key">Fijar</button>
      </form>
      <label class="field"><span class="hx-label">Huso horario</span>
        <select class="input" data-tz>
          <option value="auto" ${ui.tz === 'auto' ? 'selected' : ''}>Dispositivo (${fmtOffset(tzOffset(Date.now(), 'auto'))})</option>
          ${TZ_CHOICES.map((m) => `<option value="${m}" ${ui.tz === m ? 'selected' : ''}>${fmtOffset(m)}</option>`).join('')}
        </select></label>
      ${tzWarn}`;
  }

  function locate() {
    if (!navigator.geolocation) {
      geo = 'error';
      geoMsg = window.isSecureContext ? 'Este navegador no ofrece geolocalización. Escribe las coordenadas.' : 'La ubicación solo funciona en HTTPS.';
      return drawLoc();
    }
    geo = 'busy';
    geoMsg = '';
    drawLoc();
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (!alive) return;
        geo = 'idle';
        ui.loc = { lat: p.coords.latitude, lon: p.coords.longitude, src: 'gps', acc: p.coords.accuracy, ts: Date.now() };
        save();
        all();
      },
      (e) => {
        if (!alive) return;
        geo = 'error';
        geoMsg =
          e.code === 1
            ? 'Permiso de ubicación denegado. Actívalo en el navegador o escribe las coordenadas.'
            : e.code === 3
              ? 'El GPS tardó demasiado. Prueba al aire libre o escribe las coordenadas.'
              : 'No se pudo obtener la ubicación. Escribe las coordenadas.';
        drawLoc();
        drawNoLoc();
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 5 * 60000 },
    );
  }

  function drawNoLoc() {
    noLoc.hidden = !!ui.loc;
    $('[data-dialpanel]', main).hidden = !ui.loc;
    timeEl.hidden = eventsEl.hidden = !ui.loc;
    if (ui.loc) return;
    noLoc.innerHTML = `
      <div class="module-head">${icon('compass', 28)}<div><p class="hx-label">Sol</p><h2 class="t-heading">¿Dónde vas a fotografiar?</h2></div></div>
      <p class="t-body muted">La posición del sol depende del lugar. Usa el GPS del teléfono o escribe las coordenadas en el panel Ubicación. Después todo se calcula sin conexión.</p>
      <button type="button" class="key key--primary key--block" data-gps>${icon('locate-fixed', 18)} Usar mi ubicación</button>
      ${geoMsg ? `<p class="note note--warn">${esc(geoMsg)}</p>` : ''}`;
  }

  // ======================= Sensor de orientación =======================
  function onOrient(e) {
    let h = null;
    let ax = 'top';
    if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
      // iOS: rumbo magnético ya calculado por el sistema.
      h = e.webkitCompassHeading;
      ax = Math.abs(e.beta ?? 0) > 55 ? 'camera' : 'top';
      accuracy = e.webkitCompassAccuracy;
    } else if ((e.absolute || e.type === 'deviceorientationabsolute') && e.alpha != null) {
      const r = headingFrom(e.alpha, e.beta ?? 0, e.gamma ?? 0);
      h = r.axis === 'top' ? r.heading + (screen.orientation?.angle || 0) : r.heading;
      ax = r.axis;
    }
    if (h == null) return;
    clearTimeout(noAbsTimer);
    if (sensor !== 'on') {
      sensor = 'on';
      drawMode();
      keepAwake(true);
    }
    raw = h;
    axis = ax;
    smooth = smoothAngle(smooth, (h + ui.offset + 360) % 360, 0.25);
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      if (alive) drawHeading();
    });
  }

  /** soft: arranque automático sin pedir permiso; si no llegan lecturas, queda a la espera de un toque. */
  async function startSensor(soft = false) {
    if (!hasOrientation) {
      sensor = 'none';
      return drawMode();
    }
    if (!window.isSecureContext) {
      sensor = 'insecure';
      return drawMode();
    }
    try {
      const req = window.DeviceOrientationEvent?.requestPermission;
      if (!soft && typeof req === 'function' && (await req.call(window.DeviceOrientationEvent)) !== 'granted') {
        sensor = 'denied';
        return drawMode();
      }
    } catch {
      sensor = 'denied';
      return drawMode();
    }
    if (!alive) return;
    stopSensor();
    evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    window.addEventListener(evName, onOrient);
    sensor = soft ? 'off' : 'waiting';
    noAbsTimer = setTimeout(() => {
      if (sensor === 'waiting') {
        sensor = 'none';
        drawMode();
      } else if (soft && sensor === 'off') stopSensor();
    }, 3000);
    drawMode();
  }

  function stopSensor() {
    if (evName) window.removeEventListener(evName, onOrient);
    evName = null;
    clearTimeout(noAbsTimer);
    if (sensor === 'on' || sensor === 'waiting') sensor = 'off';
    smooth = null;
    keepAwake(false);
  }

  function drawMode() {
    setSegment($('[data-segment="mode"]', main), ui.mode);
    calEl.hidden = ui.mode !== 'sensor' || !ui.loc;
    if (ui.mode === 'manual') {
      modeBox.innerHTML = `
        <label class="field"><span class="hx-label">Rumbo del encuadre <span class="hx-num" data-mh>${deg(ui.manualHeading)} ${cardinal(ui.manualHeading)}</span></span>
          <input type="range" class="range" min="0" max="359" step="1" value="${Math.round(ui.manualHeading)}" data-manual></label>
        <p class="t-caption muted">Arrastra el disco o el control hasta que la flecha superior apunte hacia tu motivo. Útil en computadoras sin magnetómetro.</p>`;
    } else if (ui.mode === 'north') {
      modeBox.innerHTML = '<p class="t-caption muted">El disco queda fijo con el norte arriba, como un mapa.</p>';
    } else {
      const msg = {
        off: 'Pulsa para leer el magnetómetro del teléfono.',
        waiting: 'Esperando al magnetómetro…',
        on: axis === 'camera' ? 'Teléfono vertical: se usa la dirección de la cámara trasera.' : 'Teléfono horizontal: se usa el borde superior.',
        denied: 'Permiso de orientación denegado. Usa el modo Manual.',
        none: 'Este dispositivo no da un rumbo absoluto (sin magnetómetro). Usa el modo Manual.',
        insecure: 'La brújula solo funciona en HTTPS.',
      }[sensor];
      const bad = accuracy != null && (accuracy < 0 || accuracy > 25);
      modeBox.innerHTML = `
        ${sensor === 'on' ? '' : `<button type="button" class="key key--primary key--block" data-sensor ${sensor === 'waiting' ? 'disabled' : ''}>${icon('compass', 18)} Activar brújula</button>`}
        <p class="t-caption ${sensor === 'denied' || sensor === 'none' ? '' : 'muted'}">${msg}</p>
        ${bad ? '<p class="note note--warn">Brújula imprecisa: mueve el teléfono en forma de 8 y aléjalo de metales e imanes.</p>' : ''}`;
    }
    drawCal();
    drawHeading();
  }

  function drawCal() {
    if (calEl.hidden || !ui.loc) return;
    const s = sunAt(Date.now());
    const can = sensor === 'on' && s.altApp > 2;
    calEl.innerHTML = `<details class="explain sol-cal" ${calOpen ? 'open' : ''}>
      <summary class="t-heading">${icon('sliders-horizontal', 18)} Corrección de la brújula
        <span class="hx-num t-data sol-cal-val">${ui.offset > 0 ? '+' : ui.offset < 0 ? '−' : ''}${Math.abs(ui.offset).toFixed(1)}°</span></summary>
      <p class="t-caption muted">El magnetómetro marca el norte magnético y se desvía cerca de metales. Corrige con la declinación de tu zona (en Colombia unos −7° a −9°: escribe el valor con su signo, oeste negativo) o, mejor, calibra con el sol.</p>
      <div class="row row--fill">
        <button type="button" class="key" data-off="-1">${icon('minus', 18)} 1°</button>
        <button type="button" class="key" data-off="1">${icon('plus', 18)} 1°</button>
        <button type="button" class="key" data-off="0">${icon('rotate-ccw', 18)} Cero</button>
      </div>
      <button type="button" class="key key--block" data-calsun ${can ? '' : 'disabled'}>${icon('sun', 18)} Calibrar con el sol</button>
      <p class="t-caption faint">${
        can
          ? 'Sostén el teléfono vertical y apunta la cámara hacia el sol sin mirarlo: cuando el sol quede en el centro de la pantalla de la cámara, pulsa.'
          : 'Disponible con la brújula activa y el sol sobre el horizonte.'
      }</p></details>`;
  }

  // ======================= Eventos de la interfaz =======================
  function setTime(ms, keepFollow = false) {
    if (!day) return;
    selMs = Math.min(day.end - MIN, Math.max(day.start, ms));
    follow = keepFollow;
    $('[data-now]', timeEl)?.setAttribute('aria-pressed', String(follow));
    placeCursor();
    drawRead();
    drawSky();
  }

  function setDate(iso) {
    if (!iso || iso === date) return;
    const off = selMs - (day ? day.start : dayStart(date, ui.tz));
    date = iso;
    dayKey = '';
    ensureDay();
    const isToday = date === today();
    if (isToday && follow) selMs = Date.now();
    else {
      follow = false;
      selMs = day ? Math.min(day.end - MIN, day.start + off) : selMs;
    }
    timeAll();
  }

  function goNow() {
    date = today();
    follow = true;
    selMs = Date.now();
    dayKey = '';
    ensureDay();
    timeAll();
  }

  function timeAll() {
    drawTime();
    drawEvents();
    drawRead();
    drawSky();
  }

  function all() {
    ensureDay();
    if (ui.loc && follow) {
      date = today();
      ensureDay();
      selMs = Date.now();
    }
    drawNoLoc();
    drawLoc();
    if (!ui.loc) return;
    drawMode();
    timeAll();
  }

  // Arrastre en la línea de tiempo.
  let tlDrag = false;
  const tlPick = (e) => {
    const svg = $('[data-tl]', timeEl);
    const r = svg.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    setTime(day.start + f * (day.end - day.start));
  };
  timeEl.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('[data-tl]')) return;
    tlDrag = true;
    e.target.closest('[data-tl]').setPointerCapture(e.pointerId);
    tlPick(e);
  });
  timeEl.addEventListener('pointermove', (e) => tlDrag && tlPick(e));
  timeEl.addEventListener('pointerup', () => (tlDrag = false));
  timeEl.addEventListener('pointercancel', () => (tlDrag = false));
  timeEl.addEventListener('keydown', (e) => {
    if (!e.target.closest('[data-tl]')) return;
    const step = (e.shiftKey ? 60 : 5) * MIN;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setTime(selMs + step);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setTime(selMs - step);
    else return;
    e.preventDefault();
  });
  timeEl.addEventListener('click', (e) => {
    const d = e.target.closest('[data-day]');
    if (d) return setDate(addDays(date, Number(d.dataset.day)));
    if (e.target.closest('[data-now]')) goNow();
  });
  timeEl.addEventListener('change', (e) => {
    if (e.target.matches('[data-date]')) setDate(e.target.value);
  });

  eventsEl.addEventListener('click', (e) => {
    const li = e.target.closest('[data-ms]');
    if (li) setTime(Number(li.dataset.ms));
  });

  main.addEventListener('click', (e) => {
    if (e.target.closest('[data-gps]')) return locate();
    const seg = e.target.closest('[data-segment="mode"] button');
    if (seg) {
      ui.mode = seg.dataset.value;
      save();
      if (ui.mode === 'sensor') startSensor();
      else stopSensor();
      return drawMode();
    }
    if (e.target.closest('[data-sensor]')) return startSensor();
    const off = e.target.closest('[data-off]');
    if (off) {
      const v = Number(off.dataset.off);
      const prev = ui.offset;
      ui.offset = v === 0 ? 0 : Math.round((ui.offset + v) * 10) / 10;
      if (smooth != null) smooth = (smooth + ui.offset - prev + 360) % 360;
      save();
      drawCal();
      return drawHeading();
    }
    if (e.target.closest('[data-calsun]') && raw != null) {
      const s = sunAt(Date.now());
      ui.offset = Math.round(angleDiff(raw, s.az) * 10) / 10;
      smooth = (raw + ui.offset + 360) % 360;
      save();
      drawCal();
      drawHeading();
    }
  });

  calEl.addEventListener('toggle', (e) => (calOpen = e.target.open), true);

  locEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const c = parseCoords(e.target.elements.c.value);
    if (!c) {
      geo = 'error';
      geoMsg = 'No entendí las coordenadas. Ejemplo: 9.2417, -74.4264 (sur y oeste en negativo).';
      return drawLoc();
    }
    geo = 'idle';
    geoMsg = '';
    ui.loc = { ...c, src: 'manual', ts: Date.now() };
    save();
    dayKey = '';
    all();
  });
  locEl.addEventListener('change', (e) => {
    if (!e.target.matches('[data-tz]')) return;
    ui.tz = e.target.value === 'auto' ? 'auto' : Number(e.target.value);
    save();
    dayKey = '';
    if (!follow) {
      // Conserva el instante elegido y muestra la fecha que le corresponde en el nuevo huso.
      date = isoDate(selMs, ui.tz);
    }
    all();
  });

  main.addEventListener('input', (e) => {
    if (!e.target.matches('[data-manual]')) return;
    ui.manualHeading = Number(e.target.value);
    $('[data-mh]', main).textContent = `${deg(ui.manualHeading)} ${cardinal(ui.manualHeading)}`;
    save();
    drawHeading();
  });

  // Girar el disco con el dedo o el ratón en modo Manual.
  let spin = null;
  const angleAt = (e) => {
    const r = sky.getBoundingClientRect();
    return (Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI;
  };
  sky.addEventListener('pointerdown', (e) => {
    if (ui.mode !== 'manual') return;
    spin = { a: angleAt(e), h: ui.manualHeading };
    sky.setPointerCapture(e.pointerId);
  });
  sky.addEventListener('pointermove', (e) => {
    if (!spin) return;
    // Girar el disco en sentido horario equivale a mirar más hacia el oeste.
    ui.manualHeading = Math.round((spin.h - angleDiff(spin.a, angleAt(e)) + 720) % 360);
    const range = $('[data-manual]', main);
    if (range) range.value = ui.manualHeading;
    const mh = $('[data-mh]', main);
    if (mh) mh.textContent = `${deg(ui.manualHeading)} ${cardinal(ui.manualHeading)}`;
    drawHeading();
  });
  const endSpin = () => {
    if (spin) save();
    spin = null;
  };
  sky.addEventListener('pointerup', endSpin);
  sky.addEventListener('pointercancel', endSpin);

  // Reloj: con "Ahora" la hora avanza sola; a medianoche cambia el día.
  const tick = setInterval(() => {
    if (!ui.loc) return;
    if (follow) {
      if (today() !== date) return goNow();
      setTime(Date.now(), true);
      drawEvents();
    }
    if (!calEl.hidden) drawCal();
  }, 15000);

  const onVisibility = () => {
    if (document.hidden) {
      if (ui.mode === 'sensor' && sensor === 'on') {
        stopSensor();
        sensor = 'off';
      }
    } else {
      if (ui.mode === 'sensor' && sensor === 'off') startSensor(true);
      if (follow && ui.loc) goNow();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  // Inicio: la brújula arranca sola donde no hace falta permiso (Android); en iOS espera un toque.
  all();
  if (ui.mode === 'sensor') startSensor(true);
  if (!ui.loc && navigator.permissions?.query) {
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((p) => alive && !ui.loc && p.state === 'granted' && locate())
      .catch(() => {});
  }

  return () => {
    alive = false;
    clearInterval(tick);
    cancelAnimationFrame(raf);
    stopSensor();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

function formulas() {
  return `
    <details class="panel explain">
      <summary class="t-heading">${icon('sigma', 18)} Cómo se calcula</summary>
      <p><strong>Posición del sol.</strong> Algoritmo de la NOAA (Meeus): con el día juliano se obtienen la longitud eclíptica del sol, la oblicuidad de la Tierra, la <strong>declinación δ</strong> y la <strong>ecuación del tiempo</strong>. El tiempo solar verdadero da el ángulo horario H (0° al mediodía solar). Luego: sen(altura) = sen φ·sen δ + cos φ·cos δ·cos H, y el azimut sale de atan2(sen H, cos H·sen φ − tan δ·cos φ). Error típico: 0,01° y ±1 min en salida y puesta.</p>
      <p><strong>Refracción.</strong> La atmósfera levanta el sol cerca del horizonte (unos 0,57°). La altura mostrada es la aparente. Amanecer y atardecer se toman cuando el borde superior del disco toca el horizonte: centro a −0,833°.</p>
      <p><strong>Horas de luz.</strong> Hora dorada: sol entre −4° y +6° (luz cálida, rasante, sombras largas). Hora azul: entre −6° y −4° (cielo azul profundo, sin sombras). Crepúsculo civil, náutico y astronómico terminan a −6°, −12° y −18°.</p>
      <p><strong>Sombra.</strong> Un objeto vertical de altura h proyecta una sombra de largo h / tan(altura), en dirección opuesta al sol (azimut + 180°). A 45° la sombra mide lo mismo que el objeto; a 10°, casi seis veces más.</p>
      <p><strong>Brújula.</strong> En Android se usa la orientación absoluta (alpha, beta, gamma): con el teléfono horizontal manda el borde superior; vertical, la dirección de la cámara trasera (fórmula de la especificación W3C). En iOS se usa webkitCompassHeading. El sensor da norte magnético: la corrección suma la declinación local o se calibra apuntando al sol, cuyo azimut se conoce con precisión.</p>
      <p><strong>Huso horario.</strong> Por defecto se usa el del dispositivo. Para planificar en otro lugar, elige su desfase UTC: el aviso compara con el huso teórico (longitud / 15°).</p>
    </details>`;
}
