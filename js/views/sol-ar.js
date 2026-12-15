// Vista de cámara de Sol: la trayectoria del sol (y la luna) dibujada sobre la imagen en vivo,
// para ver dónde saldrá o se pondrá detrás de un edificio o una montaña.
// Proyección en ../lib/sol.js (project); la orientación la da el sensor de la vista Sol.
import { $, esc } from '../dom.js';
import { icon } from '../icons.js';
import { moonPosition } from '../lib/luna.js';
import { cardinal, clock, focalPx, H, project, smoothAngle, sunPosition } from '../lib/sol.js';
import { keepAwake } from '../wakelock.js';

const MIN = 60000;
const CARD = [[0, 'N'], [45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SO'], [270, 'O'], [315, 'NO']];

/**
 * Abre la vista a pantalla completa. ctx da el estado vivo de la vista Sol:
 * getOrient() → { alpha, beta, gamma } absoluta o null; getState() → { loc, day, selMs, tz, offset };
 * eq / setEq: focal equivalente del móvil (mm) para el campo de visión.
 */
export function openAR(ctx) {
  const root = document.createElement('div');
  root.className = 'ar';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Vista de cámara con la trayectoria del sol');
  root.innerHTML = `
    <video playsinline muted autoplay></video>
    <canvas></canvas>
    <div class="ar-top">
      <button type="button" class="round-btn ar-btn" data-close aria-label="Cerrar">${icon('x', 22)}</button>
      <p class="ar-read hx-num t-data" data-read></p>
    </div>
    <p class="ar-msg t-body" data-msg hidden></p>
    <div class="ar-bottom">
      <button type="button" class="key ar-btn" data-eq="-2" aria-label="Campo más ancho">${icon('minus', 18)}</button>
      <span class="hx-num t-data" data-eqv></span>
      <button type="button" class="key ar-btn" data-eq="2" aria-label="Campo más estrecho">${icon('plus', 18)}</button>
    </div>`;
  document.body.append(root);
  document.documentElement.classList.add('ar-open');
  const video = $('video', root);
  const canvas = $('canvas', root);
  const g = canvas.getContext('2d');
  const msg = $('[data-msg]', root);
  let stream = null;
  let raf = 0;
  let alive = true;
  let o = null; // orientación suavizada

  const css = getComputedStyle(document.documentElement);
  const C = {
    sun: css.getPropertyValue('--signal').trim() || '#ff6b1a',
    gold: css.getPropertyValue('--sun-golden').trim() || '#f2b33d',
    line: '#ffffff',
  };
  const safelight = document.documentElement.dataset.theme === 'safelight';
  if (safelight) C.line = C.gold = C.sun = '#ff0000';

  const showEq = () => ($('[data-eqv]', root).textContent = `${ctx.eq()} mm eq. · campo`);
  showEq();

  function say(text) {
    msg.hidden = !text;
    msg.textContent = text || '';
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) return say('Este navegador no da acceso a la cámara (hace falta HTTPS).');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (!alive) return stream.getTracks().forEach((t) => t.stop());
      video.srcObject = stream;
      await video.play().catch(() => {});
      keepAwake(true);
    } catch (e) {
      say(e?.name === 'NotAllowedError' ? 'Permiso de cámara denegado.' : 'No se pudo abrir la cámara.');
    }
  }

  function close() {
    if (!alive) return;
    alive = false;
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach((t) => t.stop());
    keepAwake(false);
    root.remove();
    document.documentElement.classList.remove('ar-open');
    window.removeEventListener('keydown', onKey);
  }
  const onKey = (e) => e.key === 'Escape' && close();
  window.addEventListener('keydown', onKey);

  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();
    const b = e.target.closest('[data-eq]');
    if (b) {
      ctx.setEq(Math.min(80, Math.max(12, ctx.eq() + Number(b.dataset.eq))));
      showEq();
    }
  });

  function label(text, x, y, color, align = 'center') {
    g.font = `500 ${13 * devicePixelRatio}px "JetBrains Mono", monospace`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.lineWidth = 3 * devicePixelRatio;
    g.strokeStyle = 'rgba(0,0,0,0.75)';
    g.strokeText(text, x, y);
    g.fillStyle = color;
    g.fillText(text, x, y);
  }

  function frame() {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    const dpr = devicePixelRatio || 1;
    const W = Math.round(root.clientWidth * dpr);
    const Hh = Math.round(root.clientHeight * dpr);
    if (canvas.width !== W || canvas.height !== Hh) {
      canvas.width = W;
      canvas.height = Hh;
    }
    g.clearRect(0, 0, W, Hh);
    const st = ctx.getState();
    const raw = ctx.getOrient();
    if (!st.loc || !st.day) return;
    const read = $('[data-read]', root);
    const s = sunPosition(st.selMs, st.loc.lat, st.loc.lon);
    read.textContent = `${clock(st.selMs, st.tz)} · sol ${Math.round(s.az)}° ${cardinal(s.az)} · ${s.altApp.toFixed(1)}°`;
    if (!raw) {
      say('Activa la brújula en Sol para alinear el dibujo con la imagen.');
      return;
    }
    say('');
    o = o
      ? {
          alpha: smoothAngle(o.alpha, raw.alpha, 0.25),
          beta: o.beta + (raw.beta - o.beta) * 0.25,
          gamma: Math.abs(raw.gamma - o.gamma) > 90 ? raw.gamma : o.gamma + (raw.gamma - o.gamma) * 0.25,
        }
      : { ...raw };

    // Campo de visión: la imagen llena la pantalla (object-fit: cover).
    const vw = video.videoWidth || W;
    const vh = video.videoHeight || Hh;
    const cover = Math.max(W / vw, Hh / vh);
    const f = focalPx(ctx.eq(), Math.max(vw, vh)) * cover;
    const angle = screen.orientation?.angle ?? window.orientation ?? 0;
    const cx = W / 2;
    const cy = Hh / 2;
    const P = (az, alt) => {
      const p = project(az - st.offset, alt, o, f, angle);
      return { ...p, x: cx + p.x, y: cy + p.y };
    };
    const onScreen = (p) => p.front && p.x > -W && p.x < 2 * W && p.y > -Hh && p.y < 2 * Hh;

    // Horizonte con rumbos.
    g.lineWidth = 1.5 * dpr;
    g.strokeStyle = C.line;
    g.globalAlpha = 0.55;
    g.setLineDash([6 * dpr, 6 * dpr]);
    g.beginPath();
    let pen = false;
    for (let az = 0; az <= 360; az += 2) {
      const p = P(az, 0);
      if (!onScreen(p)) {
        pen = false;
        continue;
      }
      pen ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y);
      pen = true;
    }
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
    for (const [az, t] of CARD) {
      const p = P(az, 0);
      if (p.front && p.x > 0 && p.x < W && p.y > 0 && p.y < Hh) label(t, p.x, p.y + 14 * dpr, C.line);
    }

    // Trayectoria del día: dorado por debajo de 6°; marcas por hora.
    const { start, end } = st.day;
    let prev = null;
    g.lineCap = 'round';
    for (let ms = start; ms <= end; ms += 5 * MIN) {
      const q = sunPosition(ms, st.loc.lat, st.loc.lon);
      const p = q.altApp > -3 ? P(q.az, q.altApp) : null;
      const ok = p && onScreen(p);
      if (ok && prev) {
        g.strokeStyle = q.alt < H.golden ? C.gold : C.line;
        g.lineWidth = (q.alt < H.golden ? 4 : 2.5) * dpr;
        g.beginPath();
        g.moveTo(prev.x, prev.y);
        g.lineTo(p.x, p.y);
        g.stroke();
      }
      prev = ok ? p : null;
      const local = clock(ms, st.tz);
      if (ok && local.endsWith(':00') && q.altApp > -1) {
        g.fillStyle = C.line;
        g.beginPath();
        g.arc(p.x, p.y, 3.5 * dpr, 0, 2 * Math.PI);
        g.fill();
        label(local.slice(0, 2), p.x, p.y - 14 * dpr, C.line);
      }
    }
    for (const e of [st.day.rise, st.day.set]) {
      if (!e) continue;
      const p = P(e.az, 0);
      if (p.front && p.x > 0 && p.x < W && p.y > 0 && p.y < Hh) {
        g.strokeStyle = C.gold;
        g.lineWidth = 3 * dpr;
        g.beginPath();
        g.moveTo(p.x, p.y - 18 * dpr);
        g.lineTo(p.x, p.y + 4 * dpr);
        g.stroke();
        label(`${e === st.day.rise ? '↑' : '↓'} ${clock(e.ms, st.tz)}`, p.x, p.y - 30 * dpr, C.gold);
      }
    }

    // Luna, si está sobre el horizonte.
    const m = moonPosition(st.selMs, st.loc.lat, st.loc.lon);
    if (m.alt > -1) {
      const p = P(m.az, m.alt);
      if (p.front && p.x > 0 && p.x < W && p.y > 0 && p.y < Hh) {
        g.strokeStyle = C.line;
        g.lineWidth = 2 * dpr;
        g.beginPath();
        g.arc(p.x, p.y, 10 * dpr, 0, 2 * Math.PI);
        g.stroke();
        label('Luna', p.x, p.y + 22 * dpr, C.line);
      }
    }

    // Sol en la hora elegida, o flecha hacia él si queda fuera del encuadre.
    const sp = P(s.az, s.altApp);
    const r = Math.max(12 * dpr, f * Math.tan((0.27 * Math.PI) / 180));
    if (sp.front && sp.x > 0 && sp.x < W && sp.y > 0 && sp.y < Hh) {
      g.fillStyle = C.sun;
      g.strokeStyle = '#000000';
      g.lineWidth = 2 * dpr;
      g.beginPath();
      g.arc(sp.x, sp.y, r, 0, 2 * Math.PI);
      g.fill();
      g.stroke();
      if (s.altApp > 0) label('Sol en el encuadre: cuidado con el destello', W / 2, Hh - 90 * dpr, C.sun);
    } else {
      const [dx, dy] = sp.dir;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const k = Math.min((W / 2 - 40 * dpr) / Math.abs(ux || 1e-6), (Hh / 2 - 90 * dpr) / Math.abs(uy || 1e-6));
      const ax = cx + ux * k;
      const ay = cy + uy * k;
      g.save();
      g.translate(ax, ay);
      g.rotate(Math.atan2(uy, ux));
      g.fillStyle = C.sun;
      g.beginPath();
      g.moveTo(16 * dpr, 0);
      g.lineTo(-8 * dpr, -10 * dpr);
      g.lineTo(-8 * dpr, 10 * dpr);
      g.closePath();
      g.fill();
      g.restore();
      label('Sol', ax - ux * 30 * dpr, ay - uy * 30 * dpr, C.sun);
    }
  }

  start();
  frame();
  return close;
}

export const arHint = (sensorOn) =>
  sensorOn
    ? 'Sostén el teléfono vertical y apunta la cámara: verás la trayectoria del sol sobre el paisaje.'
    : esc('Necesita la brújula del teléfono: actívala arriba.');
