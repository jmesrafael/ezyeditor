// Upright: finds straight edges in a photo and works out the Geometry settings
// that make them level and vertical. Lines are always 0..1 of the TURNED photo
// (after quarter turns, before angle, geometry and crop).
import { warpMatrix, apply } from '../engine/geometry.js';

const DEG = 180 / Math.PI;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sum = (list, f) => list.reduce((t, v) => t + f(v), 0);

// ---------- Finding lines ----------

const MIN_LENGTH = 0.05;  // shortest line, as a part of the long side
const MIN_EDGE = 6;       // weakest edge, in grey levels per pixel
const MAX_LINES = 80;

/** Grey image, softened with a 1-4-6-4-1 blur against noise and JPEG blocks. */
function softGrey(data, w, h) {
  const g = new Float32Array(w * h), t = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114;
  for (let y = 0; y < h; y++) for (let x = 2, i = y * w + 2; x < w - 2; x++, i++) t[i] = (g[i - 2] + g[i + 2] + 4 * (g[i - 1] + g[i + 1]) + 6 * g[i]) / 16;
  const a = w, b = 2 * w;
  for (let y = 2; y < h - 2; y++) for (let x = 0, i = y * w; x < w; x++, i++) g[i] = (t[i - b] + t[i + b] + 4 * (t[i - a] + t[i + a]) + 6 * t[i]) / 16;
  return g;
}

/**
 * Follows edges that run mostly along v (within 45 degrees). With across = 1 and
 * along = w these are the vertical edges; swapped, the horizontal ones.
 * Returns chains of points { u: [], v: [] } where u is measured to a part of a pixel.
 */
function followEdges(g, nu, nv, across, along, minLen) {
  const chains = [], tail = [new Int32Array(nu).fill(-1), new Int32Array(nu).fill(-1)];
  const mag = new Float32Array(nu), dir = new Float32Array(nu), M = 4;
  for (let v = M; v < nv - M; v++) {
    for (let u = M - 1; u <= nu - M; u++) {
      const i = v * along + u * across;
      const a = g[i - along - across], b = g[i - along + across], c = g[i + along - across], d = g[i + along + across];
      const du = (b + d - a - c + 2 * (g[i + across] - g[i - across])) / 8;
      const dv = (c + d - a - b + 2 * (g[i + along] - g[i - along])) / 8;
      mag[u] = Math.abs(dv) <= Math.abs(du) * 1.05 ? du : 0;
      dir[u] = du ? -dv / du : 0; // how far u moves per step of v
    }
    for (let u = M; u < nu - M; u++) {
      const s = mag[u], p = Math.abs(s);
      if (p < MIN_EDGE) continue;
      const l = Math.abs(mag[u - 1]), r = Math.abs(mag[u + 1]);
      if (p < l || p <= r) continue;
      const q = l - 2 * p + r, at = u + (q < 0 ? clamp((l - r) / (2 * q), -0.5, 0.5) : 0);
      const tails = tail[s > 0 ? 0 : 1];
      let best = null, bestD = 1.1;
      for (let k = Math.max(0, u - 3); k <= Math.min(nu - 1, u + 3); k++) {
        const c = tails[k] >= 0 ? chains[tails[k]] : null;
        if (!c) continue;
        const gap = v - c.lastV;
        if (gap < 1 || gap > 3) continue;
        const off = Math.abs(at - c.lastU - c.slope * gap);
        if (off < bestD) { bestD = off; best = c; }
      }
      if (!best) {
        best = { id: chains.length, u: [], v: [], slope: clamp(dir[u], -1, 1) };
        chains.push(best);
      } else {
        const old = Math.round(best.lastU);
        if (tails[old] === best.id) tails[old] = -1;
        best.slope += 0.2 * (clamp(dir[u], -1.1, 1.1) - best.slope);
      }
      best.u.push(at); best.v.push(v); best.lastU = at; best.lastV = v;
      tails[Math.round(at)] = best.id;
    }
  }
  return chains.filter((c) => c.v[c.v.length - 1] - c.v[0] >= minLen * 0.7);
}

/** Least squares line u = m*v + b from sums, so that two pieces can be joined later. */
function fit(s) {
  const mu = s.su / s.n, mv = s.sv / s.n, vv = s.svv / s.n - mv * mv, uv = s.suv / s.n - mu * mv, uu = s.suu / s.n - mu * mu;
  s.m = vv > 0 ? uv / vv : 0; s.b = mu - s.m * mv;
  s.rms = Math.sqrt(Math.max(0, uu - s.m * uv) / (1 + s.m * s.m));
  s.len = (s.v1 - s.v0) * Math.hypot(1, s.m);
  return s;
}

/** Cuts a chain where it bends and keeps the long, straight pieces. */
function straightPieces(c, from, to, minLen, out) {
  const { u, v } = c;
  if (v[to] - v[from] < minLen * 0.7) return;
  const m = (u[to] - u[from]) / (v[to] - v[from]), k = 1 / Math.hypot(1, m);
  let worst = 0, at = -1;
  for (let i = from + 1; i < to; i++) {
    const d = Math.abs(u[i] - u[from] - m * (v[i] - v[from])) * k;
    if (d > worst) { worst = d; at = i; }
  }
  if (worst > 1.3) { straightPieces(c, from, at, minLen, out); straightPieces(c, at, to, minLen, out); return; }
  const s = { n: 0, su: 0, sv: 0, suu: 0, svv: 0, suv: 0, v0: v[from], v1: v[to] };
  for (let i = from; i <= to; i++) { s.n++; s.su += u[i]; s.sv += v[i]; s.suu += u[i] * u[i]; s.svv += v[i] * v[i]; s.suv += u[i] * v[i]; }
  fit(s);
  if (s.len >= minLen && s.rms < 0.6) out.push(s);
}

/** Joins pieces of one straight edge, for example the tops of a row of windows. */
function joinPieces(list) {
  const pieces = list.sort((a, b) => b.len - a.len).slice(0, 400);
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i], b = pieces[j];
      if (Math.abs(a.m - b.m) > 0.035) continue;
      const gap = Math.max(a.v0, b.v0) - Math.min(a.v1, b.v1);
      if (gap < -3 || gap > Math.max(12, a.len * 0.5)) continue;
      if (Math.abs(b.m * b.v0 + b.b - a.m * b.v0 - a.b) > 2 || Math.abs(b.m * b.v1 + b.b - a.m * b.v1 - a.b) > 2) continue;
      const s = { v0: Math.min(a.v0, b.v0), v1: Math.max(a.v1, b.v1) };
      for (const k of ['n', 'su', 'sv', 'suu', 'svv', 'suv']) s[k] = a[k] + b[k];
      if (fit(s).rms > 0.6) continue;
      pieces[i] = s; pieces.splice(j, 1); j = i; // look again with the longer line
    }
  }
  return pieces;
}

/**
 * Long straight edges of an RGBA image (about 700 px on the long side).
 * Returns at most 80 lines, strongest first. weight = length (long side = 1) x straightness.
 */
export function detectLines({ data, width: w, height: h }) {
  if (w < 32 || h < 32) return [];
  const g = softGrey(data, w, h), L = Math.max(w, h), minLen = Math.max(14, L * MIN_LENGTH), found = [];
  for (const vertical of [true, false]) {
    const nu = vertical ? w : h, nv = vertical ? h : w, pieces = [];
    for (const c of followEdges(g, nu, nv, vertical ? 1 : w, vertical ? w : 1, minLen)) straightPieces(c, 0, c.v.length - 1, minLen, pieces);
    const lines = [], rim = Math.max(5, L * 0.012);
    for (const s of joinPieces(pieces)) {
      const u0 = s.m * s.v0 + s.b, u1 = s.m * s.v1 + s.b;
      if ((u0 < rim && u1 < rim) || (u0 > nu - rim && u1 > nu - rim)) continue; // the edge of the photo
      const cover = Math.min(1, s.n / (s.v1 - s.v0 + 1)), weight = s.len / L * cover / (1 + (s.rms / 0.4) ** 2);
      const a = (u0 + 0.5) / nu, b = (s.v0 + 0.5) / nv, c = (u1 + 0.5) / nu, d = (s.v1 + 0.5) / nv;
      lines.push(vertical ? { x1: a, y1: b, x2: c, y2: d, weight } : { x1: b, y1: a, x2: d, y2: c, weight });
    }
    found.push(lines.sort((p, q) => q.weight - p.weight));
  }
  // Both directions keep a fair share, so many brick rows cannot push out the few verticals.
  const half = MAX_LINES / 2, [V, H] = found;
  return [...V.slice(0, Math.max(half, MAX_LINES - H.length)), ...H.slice(0, Math.max(half, MAX_LINES - V.length))].sort((p, q) => q.weight - p.weight);
}

// ---------- Solving ----------

const LIMIT = [10, 100, 100];          // geoRotate, geoVertical, geoHorizontal
const ROT = 0, VER = 1, HOR = 2;
const NEAR = 25;                        // degrees from an axis to count as a candidate
const INLIER = 1.5;                     // degrees a line may be off and still agree

/** How many degrees a line is off its axis after the warp m. */
function off(l, m) {
  const a = apply(m, l.ax, l.ay), b = apply(m, l.bx, l.by), dx = b[0] - a[0], dy = b[1] - a[1];
  const d = l.vertical ? Math.atan2(-dx, dy) : Math.atan2(dy, dx);
  return (d > Math.PI / 2 ? d - Math.PI : d < -Math.PI / 2 ? d + Math.PI : d) * DEG;
}

/** Loss for one residual r: value and IRLS weight. Tukey ignores outliers, Huber softens them. */
const LOSS = {
  square: (r) => [r * r, 1],
  huber: (r, c) => { const a = Math.abs(r); return a <= c ? [r * r, 1] : [2 * c * a - c * c, c / a]; },
  tukey: (r, c) => { const t = 1 - (r / c) ** 2; return t <= 0 ? [c * c / 3, 0] : [c * c / 3 * (1 - t ** 3), t * t]; },
};

function solver(base) {
  const matrix = (p) => warpMatrix({ ...base, geoRotate: p[ROT], geoVertical: p[VER], geoHorizontal: p[HOR] });
  const cost = (lines, p, loss, c, pen) => {
    const m = matrix(p), W = sum(lines, (l) => l.w);
    return sum(lines, (l) => l.w * loss(off(l, m), c)[0]) / W + sum([0, 1, 2], (i) => pen[i] * p[i] * p[i]);
  };

  /** Levenberg-Marquardt over the parameters in `free`, kept inside the slider ranges. */
  function refine(lines, start, free, loss, c, pen) {
    let p = [...start], now = cost(lines, p, loss, c, pen), damp = 1e-3;
    const W = sum(lines, (l) => l.w);
    for (let round = 0; round < 40; round++) {
      const m = matrix(p), step = [0.02, 0.2, 0.2];
      const J = free.map((k) => { const a = [...p], b = [...p]; a[k] -= step[k]; b[k] += step[k]; const ma = matrix(a), mb = matrix(b); return lines.map((l) => (off(l, mb) - off(l, ma)) / (2 * step[k])); });
      const r = lines.map((l) => off(l, m)), w = lines.map((l, i) => l.w / W * loss(r[i], c)[1]);
      const grad = free.map((k, a) => r.reduce((t, v, i) => t + w[i] * J[a][i] * v, 0) + pen[k] * p[k]);
      // A slider at its end that would go further is left out of this step.
      const act = free.map((_, a) => a).filter((a) => !(Math.abs(p[free[a]]) >= LIMIT[free[a]] && grad[a] * p[free[a]] < 0));
      if (!act.length) break;
      const A = act.map((a) => act.map((b) => r.reduce((t, _, i) => t + w[i] * J[a][i] * J[b][i], 0) + (a === b ? pen[free[a]] : 0)));
      let moved = 0;
      while (damp < 1e6) {
        const d = linear(A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damp) + 1e-12 : v))), act.map((a) => -grad[a]));
        const q = [...p];
        act.forEach((a, i) => { const k = free[a]; q[k] = clamp(p[k] + d[i], -LIMIT[k], LIMIT[k]); });
        const next = cost(lines, q, loss, c, pen);
        if (next <= now) { moved = Math.max(...q.map((v, i) => Math.abs(v - p[i]) / LIMIT[i])); p = q; now = next; damp = Math.max(1e-7, damp / 5); break; }
        damp *= 5;
      }
      if (moved < 1e-6) break;
    }
    return p;
  }

  /** Tries the whole range first, because lines that do not belong create false optima. */
  function search(lines, free, pen) {
    const strongest = [...lines].sort((a, b) => b.w - a.w).slice(0, 40), persp = free.find((k) => k !== ROT), tries = [];
    for (let r = -10; r <= 10; r++) for (let v = persp ? -100 : 0; v <= (persp ? 100 : 0); v += 10) {
      const p = [r, 0, 0]; if (persp) p[persp] = v;
      tries.push({ p, e: cost(strongest, p, LOSS.tukey, 5, pen) });
    }
    tries.sort((a, b) => a.e - b.e);
    let best = null;
    for (const t of tries.slice(0, 4)) {
      const p = refine(lines, refine(lines, t.p, free, LOSS.tukey, 5, pen), free, LOSS.tukey, 3, pen), e = cost(lines, p, LOSS.tukey, 3, pen);
      if (!best || e < best.e) best = { p, e };
    }
    return best.p;
  }
  return { matrix, refine, search };
}

/** Small linear system (1 to 3 unknowns) by elimination. */
function linear(A, b) {
  const n = b.length, m = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]];
    if (!m[i][i]) return b.map(() => 0);
    for (let r = 0; r < n; r++) if (r !== i) { const k = m[r][i] / m[i][i]; for (let c = i; c <= n; c++) m[r][c] -= k * m[i][c]; }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/**
 * Geometry settings that straighten the lines, or null when the photo gives too little evidence.
 * mode: 'level' | 'vertical' | 'auto' | 'full' | 'guided'. W, H = size of the turned photo.
 * All three values replace the present ones; angle, geoAspect and geoScale of `current` are respected.
 */
export function solveUpright(lines, mode, W, H, current = {}) {
  const base = { ...current, geoRotate: 0, geoVertical: 0, geoHorizontal: 0 }, L = Math.max(W, H);
  const { matrix, refine, search } = solver(base), start = matrix([0, 0, 0]), guided = mode === 'guided';
  const all = [];
  for (const l of lines || []) {
    const o = { ax: (l.x1 - 0.5) * 2 * W / L, ay: (l.y1 - 0.5) * 2 * H / L, bx: (l.x2 - 0.5) * 2 * W / L, by: (l.y2 - 0.5) * 2 * H / L };
    const len = Math.hypot(o.bx - o.ax, o.by - o.ay) / 2;
    o.w = guided ? 1 : l.weight ?? len;
    if (!(len > 0.01) || !(o.w > 0)) continue;
    o.vertical = true;
    const tilt = Math.abs(off(o, start));
    if (tilt > 45) o.vertical = false;
    if (guided || Math.min(tilt, 90 - tilt) <= NEAR) all.push(o);
  }
  const V = all.filter((l) => l.vertical), Z = all.filter((l) => !l.vertical);

  // V and H only come in whole steps, so the rotation is fitted once more after rounding them.
  const finish = (p, use, loss, pen) => {
    const q = [p[ROT], Math.round(p[VER]), Math.round(p[HOR])], r = use ? refine(use, q, [ROT], loss, 1, pen) : q;
    return { geoRotate: Math.round(r[ROT] * 10) / 10 || 0, geoVertical: q[VER] || 0, geoHorizontal: q[HOR] || 0 };
  };

  if (guided) {
    if (!all.length) return null;
    const pen = [2e-6, 1e-7, 1e-7], free = [ROT];
    if (all.length > 1) { if (V.length) free.push(VER); if (Z.length) free.push(HOR); }
    return finish(refine(all, [0, 0, 0], free, LOSS.square, 1, pen), all, LOSS.square, pen);
  }

  const pen = [2e-3, 6e-5, 6e-5]; // a small price for big corrections

  /** Fits one direction and says whether enough lines agree. persp = VER, HOR or 0 for rotation only. */
  function evidence(list, persp) {
    if (!list.length) return null;
    const p = search(list, persp ? [ROT, persp] : [ROT], pen), m = matrix(p);
    const good = list.filter((l) => Math.abs(off(l, m)) <= INLIER), w = sum(good, (l) => l.w);
    // The fewer lines there are, the more of them must agree: a few random ones always do.
    const total = sum(list, (l) => l.w), n = total * total / sum(list, (l) => l.w * l.w), dof = persp ? 2 : 1;
    if (w < (persp === HOR ? 0.6 : persp ? 0.4 : 0.25) || w < total * (0.4 + 0.8 * dof / (n + dof))) return null;
    if (persp) {
      // Two lines always fit some perspective, so ask for a third or for two really long ones,
      // and for some distance between them.
      const mid = good.map((l) => (persp === VER ? l.ax + l.bx : l.ay + l.by) / 2);
      if (good.length < 2 || (good.length < 3 && w < 0.6) || Math.max(...mid) - Math.min(...mid) < 0.3) return null;
    }
    return { p: refine(good, p, persp ? [ROT, persp] : [ROT], LOSS.huber, 1, pen), good };
  }
  const done = (e) => finish(e.p, e.good, LOSS.huber, pen);

  if (mode === 'level') {
    const flat = evidence(Z, 0);
    if (flat) return done(flat);
    const up = evidence(V, VER); // converging verticals still tell the roll at the centre
    if (up) return finish([up.p[ROT], 0, 0]);
    const single = evidence(V, 0);
    return single && done(single);
  }

  const up = evidence(V, VER) || evidence(V, 0);
  if (mode === 'vertical') return up && done(up);

  if (mode !== 'full' && mode !== 'auto') return null;
  const flat = evidence(Z, HOR);
  if (!up) { // no verticals to trust: 'auto' then only levels
    const only = (mode === 'full' && flat) || evidence(Z, 0);
    return only && done(only);
  }

  let p = up.p, use = up.good;
  if (flat) {
    // Only lines that already agree within their own direction; both directions count, verticals double.
    const share = (e, k) => { const w = sum(e.good, (l) => l.w); return e.good.map((l) => ({ ...l, w: k * l.w / w })); };
    use = [...share(up, 2), ...share(flat, 1)];
    p = refine(use, [up.p[ROT], up.p[VER], flat.p[HOR]], [ROT, VER, HOR], LOSS.huber, 1, pen);
  }
  if (mode === 'full') return finish(p, use, LOSS.huber, pen);

  // Auto: verticals almost straight, horizontals only a little. The roll at the centre stays right
  // when the perspective is reduced, because the warp does not turn anything at the centre.
  const h = clamp(p[HOR] * 0.5, -30, 30), q = refine(up.good, [p[ROT], p[VER], h], up.p[VER] ? [ROT, VER] : [ROT], LOSS.huber, 1, pen);
  return finish([q[ROT], q[VER] * 0.8, h]);
}
