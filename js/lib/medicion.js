// Exposímetro: medición de luminancia sobre los píxeles de la cámara o de una foto.
// ─────────────────────────────────────────────────────────────
// Medición sobre píxeles.
//
// 1. Se decodifica sRGB → luz lineal (la cámara entrega valores
//    con curva gamma; un fotómetro integra luz, no valores gamma).
// 2. Luminancia relativa Y = 0.2126 R + 0.7152 G + 0.0722 B (Rec.709).
// 3. Ponderado al centro: peso gaussiano w = exp(−d² / 2σ²),
//    σ = 0.25 · lado menor  (≈ 60 % del peso dentro del círculo central).
//    Puntual: círculo de radio 3 % de la diagonal alrededor del toque.
// 4. Se compara con el gris medio: Δ = log2(Y / 0.18) pasos.
// ─────────────────────────────────────────────────────────────

const LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LUT[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export const MID_GRAY = 0.18;
export const SAMPLE_W = 160;

// `frame` = fracción de la imagen que cubre el encuadre del lente analógico ({ w, h }, 0–1):
// la ponderada se concentra en ese encuadre, no en todo el campo del móvil.
export function meter(imageData, { mode, spot, frame = { w: 1, h: 1 } }) {
  const { data, width: W, height: H } = imageData;
  const cx = mode === 'spot' ? spot.x * W : W / 2;
  const cy = mode === 'spot' ? spot.y * H : H / 2;
  const sigma = Math.max(1, 0.25 * Math.min(frame.w * W, frame.h * H));
  const r = 0.03 * Math.hypot(W, H);
  const r2 = Math.max(r * r, 4);
  const inv2s2 = 1 / (2 * sigma * sigma);

  let sum = 0;
  let wsum = 0;
  let clipHi = 0;
  let clipLo = 0;
  let n = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d2 = dx * dx + dy * dy;
      let w;
      if (mode === 'spot') {
        if (d2 > r2) continue;
        w = 1;
      } else w = Math.exp(-d2 * inv2s2);
      const i = (y * W + x) * 4;
      const R = data[i], G = data[i + 1], B = data[i + 2];
      const Y = 0.2126 * LUT[R] + 0.7152 * LUT[G] + 0.0722 * LUT[B];
      sum += Y * w;
      wsum += w;
      if (Math.max(R, G, B) >= 250) clipHi += w;
      if (Math.max(R, G, B) <= 4) clipLo += w;
      n++;
    }
  }
  if (!wsum) return null;
  const Y = Math.max(sum / wsum, 1e-5);
  return {
    Y,
    stops: Math.log2(Y / MID_GRAY),
    clipHi: clipHi / wsum,
    clipLo: clipLo / wsum,
    n,
  };
}

// Dibuja una fuente (video o imagen) reducida y devuelve sus píxeles.
export function grab(source, srcW, srcH, canvas) {
  if (!srcW || !srcH) return null;
  const w = SAMPLE_W;
  const h = Math.round((SAMPLE_W * srcH) / srcW);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}
