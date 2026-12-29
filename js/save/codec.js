// Makes the saved file small without a visible change.
// JPG: tries quality levels on several parts of the photo and keeps the lowest one
//      that still looks the same. PNG: lossless.
import jpegEncoder from '../../vendor/jpeg/mozjpeg_enc.js';
import jpegDecoder from '../../vendor/jpeg/mozjpeg_dec.js';
import oxipng, { optimise_raw } from '../../vendor/oxipng/squoosh_oxipng.js';
import { tagJpeg, tagPng } from './icc.js';

const OPTIONS = { baseline: false, arithmetic: false, progressive: true, optimize_coding: true, smoothing: 0, color_space: 3, quant_table: 3, trellis_multipass: false, trellis_opt_zero: false, trellis_opt_table: false, trellis_loops: 1, auto_subsample: false, chroma_subsample: 2, separate_chroma_quality: false, chroma_quality: 75 };
let enc, dec, png;
/** Tests pass the wasm files directly; browsers load them by themselves. */
export function init({ encWasm, decWasm, pngWasm } = {}) {
  enc = jpegEncoder({ noInitialRun: true, ...(encWasm && { wasmBinary: encWasm }) });
  dec = jpegDecoder({ noInitialRun: true, ...(decWasm && { wasmBinary: decWasm }) });
  png = pngWasm ? oxipng(pngWasm) : null;
}

export async function jpeg(img, quality, chroma = quality >= 88 ? 1 : 2) {
  if (!enc) init();
  const m = await enc, r = m.encode(img.data, img.width, img.height, { ...OPTIONS, quality, chroma_subsample: chroma });
  return new Uint8Array(r);
}

/** How alike two pictures look, 0..1 (SSIM, on brightness). Returns the mean and the worst areas. */
export function likeness(a, b, w, h) {
  const Y = (d) => { const o = new Float32Array(w * h); for (let i = 0, j = 0; j < o.length; i += 4, j++) o[j] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; return o; };
  const A = Y(a), B = Y(b), vals = [];
  for (let y = 0; y + 8 <= h; y += 4) for (let x = 0; x + 8 <= w; x += 4) {
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const p = A[(y + j) * w + x + i], q = B[(y + j) * w + x + i]; sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q; }
    const ma = sa / 64, mb = sb / 64, va = saa / 64 - ma * ma, vb = sbb / 64 - mb * mb, c = sab / 64 - ma * mb;
    vals.push(((2 * ma * mb + 6.5) * (2 * c + 58.5)) / ((ma * ma + mb * mb + 6.5) * (va + vb + 58.5)));
  }
  vals.sort((p, q) => p - q);
  return { mean: vals.reduce((p, q) => p + q, 0) / (vals.length || 1), low: vals[Math.floor(vals.length * 0.05)] ?? 1 };
}

function part(img, x, y, w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let r = 0; r < h; r++) { const i = ((y + r) * img.width + x) * 4; data.set(img.data.subarray(i, i + w * 4), r * w * 4); }
  return { data, width: w, height: h };
}

/** Lowest quality that still looks the same, judged on up to 5 parts of the photo. */
export async function smartQuality(img) {
  if (!enc) init();
  const d = await dec, n = 384, w = Math.min(n, img.width), h = Math.min(n, img.height), parts = [];
  const spots = img.width <= n * 1.5 && img.height <= n * 1.5 ? [[0.5, 0.5]] : [[0.5, 0.5], [0.12, 0.15], [0.88, 0.2], [0.2, 0.85], [0.85, 0.88]];
  for (const [u, v] of spots) parts.push(part(img, Math.floor((img.width - w) * u), Math.floor((img.height - h) * v), w, h));
  const fine = async (q) => {
    let mean = 0, low = 0;
    for (const p of parts) {
      const back = d.decode(await jpeg(p, q), false), s = likeness(p.data, back.data, w, h);
      if (s.mean < 0.94) return false; // one part that clearly suffers is enough
      mean += s.mean / parts.length; low += s.low / parts.length;
    }
    return mean >= 0.975 && low >= 0.945;
  };
  let lo = 78, hi = 90; // above 90 only the size still grows
  if (await fine(lo)) return lo;
  while (hi - lo > 1) { const q = (lo + hi) >> 1; if (await fine(q)) hi = q; else lo = q; }
  return hi;
}

/** @returns {Promise<{bytes: Uint8Array, type: string, quality?: number}>} */
export async function encode(img, { format = 'jpg', smart = true, quality = 95 } = {}) {
  if (format === 'png') {
    png ??= oxipng(); await png;
    const bytes = optimise_raw(img.data, img.width, img.height, smart ? 2 : 1, false, false);
    return { bytes: tagPng(new Uint8Array(bytes)), type: 'image/png' };
  }
  const q = smart ? await smartQuality(img) : quality;
  return { bytes: tagJpeg(await jpeg(img, q)), type: 'image/jpeg', quality: q };
}
