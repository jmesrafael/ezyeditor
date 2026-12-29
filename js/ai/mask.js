// Turns raw network output into clean masks. Pure functions, no browser needed. Images are RGBA bytes, planes are Float32 0..1.

/** Size with the same shape and at most `long` pixels on the long side (never larger than the photo). */
export function fitSize(w, h, long = 1024) {
  const k = Math.min(1, long / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/** RGBA bytes -> [3, h, w] floats, normalised the way the networks were trained (ImageNet). */
export function toTensor(rgba, w, h) {
  const n = w * h, out = new Float32Array(n * 3), mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  for (let c = 0; c < 3; c++) {
    const lut = Float32Array.from({ length: 256 }, (_, v) => (v / 255 - mean[c]) / std[c]);
    for (let i = 0, o = c * n; i < n; i++) out[o + i] = lut[rgba[i * 4 + c]];
  }
  return out;
}

/** Bilinear resize of one plane, pixel centres aligned. */
export function resizePlane(src, sw, sh, dw, dh) {
  if (sw === dw && sh === dh) return Float32Array.from(src);
  const out = new Float32Array(dw * dh), x0 = new Int32Array(dw), x1 = new Int32Array(dw), fx = new Float32Array(dw);
  for (let x = 0; x < dw; x++) {
    const s = Math.min(sw - 1, Math.max(0, (x + 0.5) * sw / dw - 0.5));
    x0[x] = s; x1[x] = Math.min(sw - 1, x0[x] + 1); fx[x] = s - x0[x];
  }
  for (let y = 0, o = 0; y < dh; y++) {
    const s = Math.min(sh - 1, Math.max(0, (y + 0.5) * sh / dh - 0.5)), ya = Math.floor(s), fy = s - ya, a = ya * sw, b = Math.min(sh - 1, ya + 1) * sw;
    for (let x = 0; x < dw; x++, o++) {
      const t = src[a + x0[x]] + (src[a + x1[x]] - src[a + x0[x]]) * fx[x], u = src[b + x0[x]] + (src[b + x1[x]] - src[b + x0[x]]) * fx[x];
      out[o] = t + (u - t) * fy;
    }
  }
  return out;
}

export const sigmoid = (p) => { const out = new Float32Array(p.length); for (let i = 0; i < p.length; i++) out[i] = 1 / (1 + Math.exp(-p[i])); return out; };

/** True when a network returned NaN or Infinity (seen with faulty GPU drivers). */
export const isBroken = (p) => { for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i])) return true; return false; };

/** Share of one class out of class scores [classes, n] (softmax). */
export function classShare(logits, classes, wanted) {
  const n = logits.length / classes, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let max = -Infinity, sum = 0;
    for (let c = 0; c < classes; c++) max = Math.max(max, logits[c * n + i]);
    for (let c = 0; c < classes; c++) sum += Math.exp(logits[c * n + i] - max);
    out[i] = Math.exp(logits[wanted * n + i] - max) / sum;
  }
  return out;
}

/** Mean over a (2r+1) square, windows cut off at the border. Time does not depend on r. */
export function boxMean(src, w, h, r, out = new Float32Array(w * h), tmp = new Float32Array(w * h)) {
  for (let y = 0; y < h; y++) {
    const o = y * w; let sum = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) sum += src[o + x];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = sum / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1);
      if (x + r + 1 < w) sum += src[o + x + r + 1];
      if (x - r >= 0) sum -= src[o + x - r];
    }
  }
  const sums = new Float64Array(w);
  for (let y = 0; y <= Math.min(r, h - 1); y++) for (let x = 0; x < w; x++) sums[x] += tmp[y * w + x];
  for (let y = 0; y < h; y++) {
    const c = 1 / (Math.min(h - 1, y + r) - Math.max(0, y - r) + 1), o = y * w, add = y + r + 1 < h ? (y + r + 1) * w : -1, sub = y - r >= 0 ? (y - r) * w : -1;
    for (let x = 0; x < w; x++) {
      out[o + x] = sums[x] * c;
      if (add >= 0) sums[x] += tmp[add + x];
      if (sub >= 0) sums[x] -= tmp[sub + x];
    }
  }
  return out;
}

/** Colour guided filter (He, Sun, Tang): p takes over the edges of the photo within r pixels. Small eps = sharper. */
export function guidedFilter(rgba, p, w, h, r, eps) {
  const n = w * h, tmp = new Float32Array(n), prod = new Float32Array(n), box = (s, o) => boxMean(s, w, h, r, o, tmp);
  const I = [0, 1, 2].map((c) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = rgba[i * 4 + c] / 255; return a; });
  const m = I.map((a) => box(a)), mp = box(p);
  const cov = (a, b, ma, mb, add) => { for (let i = 0; i < n; i++) prod[i] = a[i] * b[i]; const o = box(prod); for (let i = 0; i < n; i++) o[i] += add - ma[i] * mb[i]; return o; };
  const [rr, rg, rb, gg, gb, bb] = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].map(([a, b]) => cov(I[a], I[b], m[a], m[b], a === b ? eps : 0));
  const A = I.map((a, c) => cov(a, p, m[c], mp, 0)), b = mp;
  for (let i = 0; i < n; i++) {
    const a11 = gg[i] * bb[i] - gb[i] * gb[i], a12 = gb[i] * rb[i] - rg[i] * bb[i], a13 = rg[i] * gb[i] - gg[i] * rb[i];
    const a22 = rr[i] * bb[i] - rb[i] * rb[i], a23 = rg[i] * rb[i] - rr[i] * gb[i], a33 = rr[i] * gg[i] - rg[i] * rg[i];
    const d = 1 / (rr[i] * a11 + rg[i] * a12 + rb[i] * a13), x = A[0][i], y = A[1][i], z = A[2][i];
    const u = (a11 * x + a12 * y + a13 * z) * d, v = (a12 * x + a22 * y + a23 * z) * d, t = (a13 * x + a23 * y + a33 * z) * d;
    A[0][i] = u; A[1][i] = v; A[2][i] = t;
    b[i] -= u * m[0][i] + v * m[1][i] + t * m[2][i];
  }
  const out = box(b);
  for (let c = 0; c < 3; c++) { const a = box(A[c], prod), g = I[c]; for (let i = 0; i < n; i++) out[i] += a[i] * g[i]; }
  return out;
}

/** Soft mask -> bytes with the photo's edges: exactly 0 and 255 in sure areas, soft only where the photo is soft. */
export function refineMask(rgba, p, w, h, { radius = 8, eps = 1e-4, low = 0.1, high = 0.9, second = 0 } = {}) {
  const n = w * h, yes = new Float32Array(n), no = new Float32Array(n), out = new Uint8Array(n);
  for (let i = 0; i < n; i++) { yes[i] = p[i] > 0.9 ? 1 : 0; no[i] = p[i] < 0.1 ? 1 : 0; }
  const sureYes = boxMean(yes, w, h, radius), sureNo = boxMean(no, w, h, radius), levels = (q, a, b) => q.map((v) => Math.min(1, Math.max(0, (v - a) / (b - a))));
  let q = guidedFilter(rgba, p, w, h, radius, eps);
  if (second) { q = levels(q, 0.25, 0.75); q = guidedFilter(rgba, q, w, h, second, eps); } // a second, narrow round takes away the haze of a wide one
  q = levels(q, low, high);
  for (let i = 0; i < n; i++) out[i] = sureYes[i] > 0.9999 ? 255 : sureNo[i] > 0.9999 ? 0 : q[i] * 255 + 0.5;
  return out;
}

/** Removes areas the network was never sure about: a connected area (p > 0.3) stays only if enough of it is above `sure`. */
export function dropUnsure(p, w, h, { sure = 0.9, share = 0.35, minArea = 0.0005 } = {}) {
  const n = w * h, seen = new Uint8Array(n), stack = new Int32Array(n), out = Float32Array.from(p);
  for (let s = 0; s < n; s++) {
    if (seen[s] || p[s] <= 0.3) continue;
    const members = []; let top = 0, count = 0, good = 0; stack[top++] = s; seen[s] = 1;
    while (top) {
      const i = stack[--top], x = i % w; members.push(i); count++; if (p[i] > sure) good++;
      if (x > 0 && !seen[i - 1] && p[i - 1] > 0.3) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < w - 1 && !seen[i + 1] && p[i + 1] > 0.3) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (i >= w && !seen[i - w] && p[i - w] > 0.3) { seen[i - w] = 1; stack[top++] = i - w; }
      if (i < n - w && !seen[i + w] && p[i + w] > 0.3) { seen[i + w] = 1; stack[top++] = i + w; }
    }
    if (good < count * share || count < n * minArea) for (const i of members) out[i] = 0;
  }
  if (!out.some((v) => v > 0.3)) out.fill(0);
  return out;
}

/** Stretches a plane to 0..1, ignoring the outer 0.1 % on both sides. */
export function normalise(p) {
  const s = Float32Array.from(p).sort(), lo = s[Math.floor((s.length - 1) * 0.001)], hi = s[Math.ceil((s.length - 1) * 0.999)], k = hi > lo ? 1 / (hi - lo) : 0;
  return p.map((v) => Math.min(1, Math.max(0, (v - lo) * k)));
}

export const toBytes = (p) => { const out = new Uint8Array(p.length); for (let i = 0; i < p.length; i++) out[i] = Math.min(1, Math.max(0, p[i])) * 255 + 0.5; return out; };

/** Box and taps (0..1) as points for the decoder, for a photo of w x h: labels 1 = add, 0 = remove, 2 and 3 = corners of the box, -1 = no box. */
export function promptPoints({ box, points = [] } = {}, w, h) {
  const xy = [], labels = [], put = (x, y, l) => { xy.push(Math.min(1, Math.max(0, +x || 0)) * w, Math.min(1, Math.max(0, +y || 0)) * h); labels.push(l); };
  for (const [x, y, add = 1] of points || []) put(x, y, add ? 1 : 0);
  if (box) { const [a, b, c, d] = box; put(Math.min(a, c), Math.min(b, d), 2); put(Math.max(a, c), Math.max(b, d), 3); }
  if (!labels.some((l) => l > 0)) throw Object.assign(new Error('Tap the object or draw a box around it first.'), { code: 'prompt' });
  if (!box) put(0, 0, -1);
  return { xy: Float32Array.from(xy), labels };
}

/** Which of the three proposals to take. The first is the whole object, the others are parts: with a single tap people mostly mean the whole. */
export function pickMask(scores, labels) {
  const best = scores.indexOf(Math.max(...scores)), single = labels.filter((l) => l === 0 || l === 1).length === 1 && !labels.includes(2);
  return scores[0] >= scores[best] - (single ? 0.2 : 0) ? 0 : best;
}

/** Removes specks and fills pinholes smaller than `minArea` of the photo. */
export function removeSpecks(p, w, h, minArea = 0.0004) {
  const o = { sure: 0.5, share: 0, minArea }, flip = (a) => a.map((v) => 1 - v);
  return flip(dropUnsure(flip(dropUnsure(p, w, h, o)), w, h, o));
}

/** Quick fingerprint of a photo, to know if the prepared data still fits. */
export function fingerprint(bytes) {
  const v = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2); let a = 0x811c9dc5, b = v.length;
  for (let i = 0; i < v.length; i++) { a = Math.imul(a ^ v[i], 0x01000193); b = Math.imul(b ^ (v[i] >>> 7), 0x5bd1e995) + a | 0; }
  return `${a >>> 0}-${b >>> 0}-${v.length}`;
}
