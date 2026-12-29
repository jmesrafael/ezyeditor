// Masks: a mask is a list of parts (brush, gradients, ranges, subject...) that are
// added, subtracted or intersected, plus its own sliders. All places are stored as
// 0..1 coordinates of the original photo, so cropping never moves a mask.

export const MAX_MASKS = 8;
const MAX_PARTS = 12;

/** Sliders of a mask: [setting, label, min, max, step, group]. exposure is in stops, hue in degrees. */
export const MASK_SLIDERS = [
  ['exposure', 'Exposure', -4, 4, 0.05, 'Light'], ['contrast', 'Contrast', -100, 100, 1], ['highlights', 'Highlights', -100, 100, 1], ['shadows', 'Shadows', -100, 100, 1], ['whites', 'Whites', -100, 100, 1], ['blacks', 'Blacks', -100, 100, 1],
  ['temp', 'Temp', -100, 100, 1, 'Color'], ['tint', 'Tint', -100, 100, 1], ['saturation', 'Saturation', -100, 100, 1], ['hue', 'Hue', -180, 180, 1],
  ['texture', 'Texture', -100, 100, 1, 'Effects'], ['clarity', 'Clarity', -100, 100, 1], ['dehaze', 'Dehaze', -100, 100, 1],
  ['sharpen', 'Sharpness', -100, 100, 1, 'Detail'], ['noise', 'Noise Reduction', -100, 100, 1],
];
export const blankAdj = () => Object.fromEntries(MASK_SLIDERS.map(([k]) => [k, 0]));

export const KINDS = {
  subject: 'Subject', background: 'Background', sky: 'Sky', object: 'Object', brush: 'Brush',
  linear: 'Linear Gradient', radial: 'Radial Gradient', color: 'Color Range', lum: 'Luminance Range', depth: 'Depth Range',
};
const START = {
  subject: () => ({}), background: () => ({}), sky: () => ({}), object: () => ({ box: null, points: [] }),
  brush: () => ({ strokes: [] }),
  linear: () => ({ x1: 0.5, y1: 0.15, x2: 0.5, y2: 0.55 }),
  // rx and ry are in photo heights
  radial: () => ({ cx: 0.5, cy: 0.5, rx: 0.3, ry: 0.3, angle: 0, feather: 50 }),
  color: () => ({ samples: [], range: 50 }),
  lum: () => ({ lo: 60, hi: 100, feather: 20 }), depth: () => ({ lo: 60, hi: 100, feather: 20 }),
};
let n = 0;
const newId = () => Date.now().toString(36) + (n++).toString(36) + Math.random().toString(36).slice(2, 5);
export const newPart = (type, op = 'add', extra = {}) => ({ id: newId(), type, op, invert: false, ...START[type](), ...extra });
export function newMask(type, masks = [], extra = {}) {
  let i = 1; while (masks.some((m) => m.name === `Mask ${i}`)) i++;
  return { id: newId(), name: `Mask ${i}`, on: true, invert: false, amount: 100, parts: [newPart(type, 'add', extra)], adj: blankAdj() };
}

/** Masks that change something in the photo. */
export const activeMasks = (masks) => (masks || []).filter((m) => m.on && m.parts.length && m.amount > 0 && Object.values(m.adj).some(Boolean));

/** Name of the stored picture a part needs (made by the on-device AI), or null. */
export function rasterKey(p) {
  if (p.type === 'subject' || p.type === 'background') return 'subject';
  if (p.type === 'sky' || p.type === 'depth') return p.type;
  if (p.type === 'object' && (p.box || p.points.length)) return 'object:' + JSON.stringify([p.box, p.points]);
  return null;
}
/** Every stored picture these settings need. `all` also counts masks without slider changes. */
export function rastersFor(s, all = false) {
  const out = new Map();
  for (const m of all ? s.masks || [] : activeMasks(s.masks)) for (const p of m.parts) { const k = rasterKey(p); if (k) out.set(k, p); }
  if (s.lensBlur > 0) out.set('depth', { type: 'depth' });
  return out;
}

/** Masks for a photo that was turned by quarter turns (the DNG stores the photo upright). */
export function turnMasks(masks, turns, W, H) {
  turns = ((turns % 4) + 4) % 4; if (!turns) return masks;
  const at = (x, y) => (turns === 1 ? [1 - y, x] : turns === 2 ? [1 - x, 1 - y] : [y, 1 - x]), k = turns & 1 ? H / W : 1;
  const part = (p) => {
    const o = { ...p };
    if (p.type === 'linear') { [o.x1, o.y1] = at(p.x1, p.y1); [o.x2, o.y2] = at(p.x2, p.y2); }
    if (p.type === 'radial') { [o.cx, o.cy] = at(p.cx, p.cy); o.rx = p.rx * k; o.ry = p.ry * k; o.angle = (p.angle + turns * 90) % 360; }
    if (p.type === 'brush') o.strokes = p.strokes.map((s) => ({ ...s, pts: s.pts.map(([x, y]) => at(x, y)) }));
    if (p.type === 'object') {
      o.points = p.points.map(([x, y, v]) => [...at(x, y), v]);
      if (p.box) { const [a, b] = at(p.box[0], p.box[1]), [c, d] = at(p.box[2], p.box[3]); o.box = [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)]; }
    }
    return o;
  };
  return masks.map((m) => ({ ...m, parts: m.parts.map(part) }));
}

// ---- reading masks from files: only known fields and sane numbers get through
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const text = (v, d) => (typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f]/g, '').slice(0, 60) : d);
const idOf = (v) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : newId());
const pair = (p, lo, hi) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [num(p[0], lo, hi), num(p[1], lo, hi)] : null;

function cleanPart(p, first) {
  if (!p || typeof p !== 'object' || !Object.hasOwn(START, p.type)) return null;
  const d = newPart(p.type), out = { ...d, id: idOf(p.id), op: !first && ['subtract', 'intersect'].includes(p.op) ? p.op : 'add', invert: p.invert === true };
  switch (p.type) {
    case 'linear': for (const k of ['x1', 'y1', 'x2', 'y2']) out[k] = num(p[k], -3, 4, d[k]); break;
    case 'radial':
      for (const k of ['cx', 'cy']) out[k] = num(p[k], -3, 4, d[k]);
      for (const k of ['rx', 'ry']) out[k] = num(p[k], 0.005, 6, d[k]);
      out.angle = num(p.angle, -360, 360, 0); out.feather = num(p.feather, 0, 100, 50); break;
    case 'lum': case 'depth': out.lo = num(p.lo, 0, 100, 0); out.hi = Math.max(out.lo, num(p.hi, 0, 100, 100)); out.feather = num(p.feather, 0, 100, 20); break;
    case 'color':
      out.range = num(p.range, 0, 100, 50);
      out.samples = (Array.isArray(p.samples) ? p.samples : []).slice(0, 5).filter((c) => Array.isArray(c) && c.length === 3 && c.every(Number.isFinite)).map((c) => c.map((v) => num(v, 0, 255)));
      break;
    case 'object': {
      const b = Array.isArray(p.box) && p.box.length === 4 && p.box.every(Number.isFinite) ? p.box.map((v) => num(v, 0, 1)) : null;
      out.box = b; out.points = (Array.isArray(p.points) ? p.points : []).slice(0, 20).map((q) => { const a = pair(q, 0, 1); return a && [...a, q[2] ? 1 : 0]; }).filter(Boolean); break;
    }
    case 'brush': {
      let left = 60000;
      out.strokes = (Array.isArray(p.strokes) ? p.strokes : []).slice(0, 2000).map((s) => {
        const pts = (Array.isArray(s?.pts) ? s.pts : []).slice(0, left).map((q) => pair(q, -1, 2)).filter(Boolean); left -= pts.length;
        return pts.length ? { size: num(s.size, 0.001, 1, 0.05), feather: num(s.feather, 0, 100, 50), flow: num(s.flow, 1, 100, 100), erase: s.erase === true, pts } : null;
      }).filter(Boolean); break;
    }
  }
  return out;
}
export function cleanMasks(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_MASKS).map((m, i) => {
    if (!m || typeof m !== 'object' || !Array.isArray(m.parts)) return null;
    const parts = []; for (const p of m.parts.slice(0, MAX_PARTS)) { const c = cleanPart(p, !parts.length); if (c) parts.push(c); }
    if (!parts.length) return null;
    const adj = blankAdj(); for (const [k, , lo, hi] of MASK_SLIDERS) adj[k] = num(m.adj?.[k], lo, hi, 0);
    return { id: idOf(m.id), name: text(m.name, `Mask ${i + 1}`), on: m.on !== false, invert: m.invert === true, amount: num(m.amount, 0, 200, 100), parts, adj };
  }).filter(Boolean);
}
