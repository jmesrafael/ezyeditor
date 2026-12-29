// High quality resize (Lanczos) in linear light, so fine detail keeps its brightness.
const LIN = new Float32Array(256).map((_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
const OUT = new Uint8Array(4097).map((_, i) => { const l = i / 4096; return Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055)); });
const toByte = (l) => { if (l <= 0) return 0; if (l >= 1) return 255; return l < 0.02 ? Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055)) : OUT[Math.round(l * 4096)]; };

function weights(from, to) {
  const scale = from / to, f = Math.max(1, scale), rad = 3 * f, list = [];
  for (let i = 0; i < to; i++) {
    const c = (i + 0.5) * scale - 0.5, a = Math.max(0, Math.ceil(c - rad)), b = Math.min(from - 1, Math.floor(c + rad)), w = new Float32Array(b - a + 1); let sum = 0;
    for (let j = a; j <= b; j++) { const x = (j - c) / f, p = Math.PI * x; const v = Math.abs(x) < 1e-6 ? 1 : Math.abs(x) >= 3 ? 0 : 3 * Math.sin(p) * Math.sin(p / 3) / (p * p); w[j - a] = v; sum += v; }
    for (let j = 0; j < w.length; j++) w[j] /= sum; list.push([a, w]);
  }
  return list;
}

export function resize({ data, width: W, height: H }, w, h) {
  if (w === W && h === H) return { data, width: W, height: H };
  const wx = weights(W, w), wy = weights(H, h), mid = new Float32Array(w * H * 3), out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < H; y++) for (let x = 0, o = y * w * 3; x < w; x++, o += 3) {
    const [a, k] = wx[x]; let r = 0, g = 0, b = 0;
    for (let j = 0, i = (y * W + a) * 4; j < k.length; j++, i += 4) { const v = k[j]; r += v * LIN[data[i]]; g += v * LIN[data[i + 1]]; b += v * LIN[data[i + 2]]; }
    mid[o] = r; mid[o + 1] = g; mid[o + 2] = b;
  }
  const row = new Float32Array(w * 3);
  for (let y = 0; y < h; y++) {
    const [a, k] = wy[y]; row.fill(0);
    for (let j = 0; j < k.length; j++) { const v = k[j]; for (let x = 0, i = (a + j) * w * 3; x < row.length; x++, i++) row[x] += v * mid[i]; }
    for (let x = 0, o = y * w * 4; x < w; x++, o += 4) { out[o] = toByte(row[x * 3]); out[o + 1] = toByte(row[x * 3 + 1]); out[o + 2] = toByte(row[x * 3 + 2]); out[o + 3] = 255; }
  }
  return { data: out, width: w, height: h };
}

/** Light sharpening after making a photo smaller, as screens and social apps soften it. */
export function sharpenForScreen(img, amount = 0.22) {
  const { data, width: w, height: h } = img, src = new Uint8ClampedArray(data);
  const L = (i) => src[i] * 0.2126 + src[i + 1] * 0.7152 + src[i + 2] * 0.0722;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4, s = w * 4, c = L(i), n = L(i - 4), e = L(i + 4), u = L(i - s), d = L(i + s);
    const lo = Math.min(c, n, e, u, d), hi = Math.max(c, n, e, u, d), v = c + (c - (n + e + u + d) / 4) * amount * 2, diff = Math.max(lo - 4, Math.min(hi + 4, v)) - c;
    data[i] = src[i] + diff; data[i + 1] = src[i + 1] + diff; data[i + 2] = src[i + 2] + diff;
  }
  return img;
}
