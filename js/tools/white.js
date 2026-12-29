// White balance: named settings, Auto, and the picker that makes a tapped spot neutral.
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lim = (v) => Math.round(Math.max(-100, Math.min(100, v)));

/** Relative to the photo as it was taken, because a finished JPG has no Kelvin value. */
export const WHITES = [['As Shot', 0, 0], ['Daylight', 8, 2], ['Cloudy', 18, 4], ['Shade', 30, 6], ['Tungsten', -45, -2], ['Fluorescent', -25, 14], ['Flash', 12, 0]];

/** Temp and Tint that make this linear colour grey. The exact opposite of whiteGains() in the engine. */
export function solveWhite(r, g, b) {
  const e = 0.002, t = Math.log2((b + e) / (r + e)) / 1.25;
  return { temp: lim(t * 100), tint: lim((Math.log2((g + e) ** 2 / ((r + e) * (b + e))) + 0.21 * t) / 0.92 * 100) };
}
export const whiteFrom = ([r, g, b]) => solveWhite(lin(r), lin(g), lin(b));

/** Auto: bright, not clipped areas count most. Goes most of the way, so a sunset stays warm. */
export function autoWhite({ data }) {
  const s = [0, 0, 0], p = 4; let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const c = [data[i], data[i + 1], data[i + 2]], hi = Math.max(...c), lo = Math.min(...c); if (hi > 248 || hi < 12 || hi - lo > hi * 0.6) continue;
    c.forEach((v, k) => { s[k] += lin(v) ** p; }); n++;
  }
  if (n < 50) return { temp: 0, tint: 0 };
  const w = solveWhite(...s.map((v) => (v / n) ** (1 / p)));
  return { temp: lim(Math.max(-45, Math.min(45, w.temp * 0.75))), tint: lim(Math.max(-35, Math.min(35, w.tint * 0.75))) };
}
