// Crop and perspective maths, shared by the screen, the shaders and the tests.
// "Frame" is the photo after quarter turns, before cropping, as 0..1 coordinates.
// frameToSource() gives one 3x3 matrix from frame coordinates to photo coordinates.

export const mul = (a, b) => { // row-major 3x3, a*b
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6];
  return o;
};
export const inv = (m) => {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
};
export const apply = (m, x, y) => {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w, w];
};

/** Size of the photo after quarter turns. */
export const turned = (s, W, H) => (s.rot90 & 1 ? [H, W] : [W, H]);

/** Matrix from the turned photo to the frame, in centred units (long side = 2). */
export function warpMatrix(s) {
  const t = ((s.angle || 0) + (s.geoRotate || 0)) * Math.PI / 180, c = Math.cos(t), n = Math.sin(t);
  const k = (s.geoScale ?? 100) / 100, a = Math.pow(2, (s.geoAspect || 0) / 200);
  const stretch = [a, 0, 0, 0, 1 / a, 0, 0, 0, 1];
  const persp = [1, 0, 0, 0, 1, 0, (s.geoHorizontal || 0) / 100 * 0.45, (s.geoVertical || 0) / 100 * -0.45, 1];
  const rot = [c, -n, 0, n, c, 0, 0, 0, 1];
  const place = [k, 0, (s.geoX || 0) / 200, 0, k, (s.geoY || 0) / 200, 0, 0, 1];
  return mul(place, mul(rot, mul(persp, stretch)));
}

const TURNS = [
  [1, 0, 0, 0, 1, 0, 0, 0, 1],
  [0, 1, 0, -1, 0, 1, 0, 0, 1],
  [-1, 0, 1, 0, -1, 1, 0, 0, 1],
  [0, -1, 1, 1, 0, 0, 0, 0, 1],
];

export function frameToSource(s, W, H) {
  const [OW, OH] = turned(s, W, H), L = Math.max(OW, OH), sx = 2 * OW / L, sy = 2 * OH / L;
  const toCentre = [sx, 0, -sx / 2, 0, sy, -sy / 2, 0, 0, 1];
  const toUv = [1 / sx, 0, 0.5, 0, 1 / sy, 0.5, 0, 0, 1];
  return mul(TURNS[((s.rot90 % 4) + 4) % 4], mul(toUv, mul(inv(warpMatrix(s)), toCentre)));
}

const EDGE = [0, 0.25, 0.5, 0.75, 1];
/** True when every edge of the crop lies on the photo, so no empty corners show. */
export function cropInside(crop, m) {
  const e = 1e-4;
  for (const t of EDGE) for (const [x, y] of [[t, 0], [t, 1], [0, t], [1, t]]) {
    const [u, v, w] = apply(m, crop.x + crop.w * x, crop.y + crop.h * y);
    if (!(w > 0) || u < -e || u > 1 + e || v < -e || v > 1 + e) return false;
  }
  return true;
}

/** Shrinks the crop around its centre until it fits on the photo. */
export function fitCrop(crop, s, W, H) {
  const m = frameToSource(s, W, H);
  const c = { ...crop, w: Math.min(1, crop.w), h: Math.min(1, crop.h) };
  c.x = Math.max(0, Math.min(1 - c.w, c.x)); c.y = Math.max(0, Math.min(1 - c.h, c.y));
  if (cropInside(c, m)) return c;
  let cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  const at = (k) => ({ ...c, w: c.w * k, h: c.h * k, x: cx - c.w * k / 2, y: cy - c.h * k / 2 });
  if (!cropInside(at(0.05), m)) { // the centre is off the photo: use the photo's own centre
    const [px, py] = apply(inv(m), 0.5, 0.5);
    cx = Math.max(0.02, Math.min(0.98, px)); cy = Math.max(0.02, Math.min(0.98, py));
  }
  const max = Math.max(0.02, Math.min(1, 2 * Math.min(cx, 1 - cx) / c.w, 2 * Math.min(cy, 1 - cy) / c.h));
  if (cropInside(at(max), m)) return at(max);
  let lo = 0.02, hi = max;
  for (let i = 0; i < 24; i++) { const k = (lo + hi) / 2; if (cropInside(at(k), m)) lo = k; else hi = k; }
  return at(lo);
}

export const RATIOS = { '1:1': 1, '4:5': 4 / 5, '5:4': 5 / 4, '3:2': 3 / 2, '2:3': 2 / 3, '16:9': 16 / 9, '9:16': 9 / 16 };

/** Biggest crop with the chosen shape. `keep` keeps the centre of a present crop. */
export function cropForAspect(s, W, H, aspect = s.aspect, keep = null) {
  const [OW, OH] = turned(s, W, H), frame = OW / OH;
  const r = (RATIOS[aspect] || frame) / frame;
  const w = r >= 1 ? 1 : r, h = r >= 1 ? 1 / r : 1;
  const cx = keep ? keep.x + keep.w / 2 : 0.5, cy = keep ? keep.y + keep.h / 2 : 0.5;
  return fitCrop({ x: cx - w / 2, y: cy - h / 2, w, h }, s, W, H);
}

/** Pixel size of the finished photo at full resolution. */
export function outputSize(s, W, H) {
  const [OW, OH] = turned(s, W, H);
  return [Math.max(1, Math.round(OW * s.crop.w)), Math.max(1, Math.round(OH * s.crop.h))];
}

/** Between the frame and the original photo, lens distortion included. Used by masks and pickers. */
export function photoMap(s, W, H) {
  const m = frameToSource(s, W, H), back = inv(m), A = W / H, D = -(s.distortion || 0) / 100 * 0.28;
  const bend = (x, y) => { const k = 1 + D * ((((x - 0.5) * A) ** 2 + (y - 0.5) ** 2) * 4 / (A * A + 1) - (D > 0 ? 1 : 0)); return [0.5 + (x - 0.5) * k, 0.5 + (y - 0.5) * k]; };
  return {
    toPhoto: (u, v) => { const [x, y] = apply(m, u, v); return bend(x, y); },
    toFrame: (x, y) => { let p = x, q = y; for (let i = 0; D && i < 12; i++) { const [a, b] = bend(p, q); p += x - a; q += y - b; } return apply(back, p, q).slice(0, 2); },
  };
}
