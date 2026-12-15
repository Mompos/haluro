// Lector EXIF mínimo para JPEG: tiempo de exposición, número f e ISO.
// Con esos tres datos la foto se convierte en una medición absoluta:
//   EV100 de la cámara = log2(N²/t) − log2(ISO/100)

export async function readExif(file) {
  try {
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xffd8) return null;
    let off = 2;
    while (off + 4 < v.byteLength) {
      const marker = v.getUint16(off);
      const len = v.getUint16(off + 2);
      if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) return parseTiff(v, off + 10);
      if ((marker & 0xff00) !== 0xff00) break;
      off += 2 + len;
    }
  } catch (e) {
    /* sin EXIF */
  }
  return null;
}

function parseTiff(v, base) {
  const le = v.getUint16(base) === 0x4949;
  const u16 = (o) => v.getUint16(base + o, le);
  const u32 = (o) => v.getUint32(base + o, le);
  const rat = (o) => {
    const d = u32(o + 4);
    return d ? u32(o) / d : null;
  };
  const srat = (o) => {
    const d = v.getInt32(base + o + 4, le);
    return d ? v.getInt32(base + o, le) / d : null;
  };

  const readIfd = (o) => {
    const out = {};
    const n = u16(o);
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      const tag = u16(e);
      const type = u16(e + 2);
      const valOff = u32(e + 8);
      if (type === 3) out[tag] = u16(e + 8);
      else if (type === 4) out[tag] = u32(e + 8);
      else if (type === 5) out[tag] = rat(valOff);
      else if (type === 10) out[tag] = srat(valOff);
    }
    return out;
  };

  const ifd0 = readIfd(u32(4));
  if (!ifd0[0x8769]) return null;
  const ex = readIfd(ifd0[0x8769]);
  let t = ex[0x829a];
  let N = ex[0x829d];
  const iso = ex[0x8827] || ex[0x8833] || null;
  if (!t && ex[0x9201] != null) t = 2 ** -ex[0x9201]; // APEX Tv
  if (!N && ex[0x9202] != null) N = Math.sqrt(2 ** ex[0x9202]); // APEX Av
  const f35 = ex[0xa405] || null; // focal equivalente a 35 mm del móvil o cámara que tomó la foto
  if (!t || !N || !iso) return { t, N, iso, f35, partial: true };
  return { t, N, iso, f35 };
}
