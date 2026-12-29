// Masking: the list of masks, their sliders, and the handles and brush on the photo.
import { KINDS, MASK_SLIDERS, MAX_MASKS, blankAdj, newMask, newPart } from '../masks.js';
import { clone } from '../settings.js';
import { h, icon, iconButton, chip, toast, menu, ask } from './dom.js';
import { range, TRACK } from './panels.js';

const AI = ['subject', 'sky', 'background', 'object', 'depth'];
const ORDER = ['subject', 'sky', 'background', 'object', 'brush', 'linear', 'radial', 'color', 'lum', 'depth'];
const ICON = (t) => (t === 'color' ? 'picker' : t);
const SIGN = { add: '+', subtract: '−', intersect: '∩' };
const TIPS = {
  brush: 'Paint on the photo. Two fingers zoom and move.', object: 'Draw a box around something, or tap it.', color: 'Tap a color in the photo. Up to 5 colors.',
  linear: 'Drag the dots or the line. Full effect starts at the filled dot.', radial: 'Drag the middle to move, the dots to change size and angle.',
};
const brush = { size: 40, feather: 60, flow: 100, erase: false };
const round = (v) => Math.round(v * 1e4) / 1e4;

export const currentMask = (ed) => ed.s?.masks.find((m) => m.id === ed.maskId) || null;
export const currentPart = (ed) => { const m = currentMask(ed); return m && (m.parts.find((p) => p.id === ed.partId) || m.parts.at(-1)); };
const quiet = (m) => !Object.values(m.adj).some(Boolean);
/** The mask to show in red, if any. */
export const overlayOf = (ed) => (ed.mode === 'mask' && ed.showMask && currentMask(ed)?.id) || null;

function open(ed, mask, part) { ed.maskId = mask?.id; ed.partId = part?.id; ed.showMask = !!mask && quiet(mask); ed.panel.scrollTop = 0; ed.render(); ed.redraw(); }
const done = (ed) => { ed.commit(); ed.render(); ed.redraw(); };

async function add(ed, type) {
  if (ed.s.masks.length >= MAX_MASKS) return toast(`${MAX_MASKS} masks is the most for one photo`);
  const m = newMask(type, ed.s.masks); if (KINDS[type] && !['brush', 'linear', 'radial'].includes(type)) m.name = uniqueName(ed, KINDS[type]);
  ed.failed.clear(); ed.s.masks = [...ed.s.masks, m]; ed.commit(); open(ed, m, m.parts[0]); tip(type);
}
const uniqueName = (ed, name) => { let n = name, i = 2; while (ed.s.masks.some((m) => m.name === n)) n = `${name} ${i++}`; return n; };
const tip = (type) => { if (TIPS[type] && !AI.slice(0, 3).includes(type)) toast(TIPS[type], 3200); };

function addPart(ed, op) {
  menu({ add: 'Add to mask', subtract: 'Subtract from mask', intersect: 'Intersect mask with' }[op], ORDER.map((type) => ({
    icon: ICON(type), name: KINDS[type], run: () => { const m = currentMask(ed); if (!m) return; if (m.parts.length >= 12) return toast('12 parts is the most for one mask'); const p = newPart(type, op); ed.failed.clear(); m.parts.push(p); ed.partId = p.id; ed.showMask = true; done(ed); tip(type); },
  })));
}

function maskMenu(ed, m) {
  const put = (masks, sel) => { ed.s.masks = masks; ed.commit(); open(ed, sel); }, all = () => ed.s.masks;
  const copy = (change = {}) => ({ ...clone(m), ...change, id: newMask('sky').id, parts: clone(m.parts).map((p) => ({ ...p, id: newPart('sky').id })) });
  const room = all().length < MAX_MASKS;
  menu(m.name, [
    { icon: 'pencil', name: 'Rename', run: async () => { const n = await ask('Rename mask', m.name); const now = ed.s.masks.find((x) => x.id === m.id); if (n && now) { now.name = n; done(ed); } } },
    { icon: 'swap', name: m.invert ? 'Undo invert' : 'Invert mask', run: () => { m.invert = !m.invert; ed.showMask = true; done(ed); } },
    { icon: 'copy', name: 'Duplicate', disabled: !room, run: () => { const c = copy({ name: uniqueName(ed, m.name) }); put([...all(), c], c); } },
    { icon: 'copy', name: 'Duplicate and invert', disabled: !room, run: () => { const c = copy({ name: uniqueName(ed, m.name + ' inverted'), invert: !m.invert, adj: blankAdj() }); put([...all(), c], c); } },
    { icon: 'reset', name: 'Reset sliders', disabled: quiet(m) && m.amount === 100, run: () => { m.adj = blankAdj(); m.amount = 100; done(ed); } },
    { icon: 'trash', name: 'Delete mask', danger: true, run: () => put(all().filter((x) => x.id !== m.id), null) },
  ]);
}

function partControls(ed, m, p) {
  const row = (label, key, min, max, obj = p, after) => range({ label, min, max, step: 1, value: obj[key], start: { feather: obj === brush ? 60 : 50, size: 40, flow: 100, range: 50, lo: 0, hi: 100 }[key], sub: true, live: (v) => { obj[key] = v; after?.(); ed.redraw(); }, done: () => ed.commit() });
  if (p.type === 'brush') return [
    h('div', { class: 'chips flat' }, chip('Paint', !brush.erase, () => { brush.erase = false; ed.render(); }), chip('Erase', brush.erase, () => { brush.erase = true; ed.render(); })),
    row('Size', 'size', 1, 100, brush, () => ed.ring?.()), row('Feather', 'feather', 0, 100, brush), row('Flow', 'flow', 1, 100, brush)];
  if (p.type === 'radial') return row('Feather', 'feather', 0, 100);
  if (p.type === 'lum' || p.type === 'depth') {
    const dark = p.type === 'lum' ? ['Darkest', 'Brightest'] : ['Farthest', 'Nearest'];
    return [row(dark[0], 'lo', 0, 100, p, () => { p.hi = Math.max(p.lo, p.hi); }), row(dark[1], 'hi', 0, 100, p, () => { p.lo = Math.min(p.lo, p.hi); }), row('Feather', 'feather', 0, 100)];
  }
  if (p.type === 'color') return [
    h('div', { class: 'inline' }, p.samples.map((c, i) => h('button', { type: 'button', class: 'swatch', title: 'Remove this color', 'aria-label': 'Remove this color', style: { background: `rgb(${c.join()})` }, onclick: () => { p.samples.splice(i, 1); done(ed); } })), h('span', { class: 'note' }, p.samples.length < 5 ? 'Tap a color in the photo.' : 'Tap a color above to remove it.')),
    row('Range', 'range', 0, 100)];
  if (p.type === 'object') return h('div', { class: 'inline' }, h('span', { class: 'note', style: { flex: '1' } }, 'Draw a box around something, or tap it. Tap again to add more.'), h('button', { type: 'button', class: 'plain', onclick: () => { p.box = null; p.points = []; done(ed); } }, 'Clear'));
  return null;
}

export function maskPanel(ed) {
  const m = currentMask(ed);
  if (!m) return [
    ed.s.masks.length > 0 && h('div', {}, ed.s.masks.map((x) => h('div', { class: 'check' },
      h('button', { type: 'button', class: 'maskrow', onclick: () => open(ed, x, x.parts.at(-1)) }, icon(ICON(x.parts[0].type)), h('span', {}, x.name, h('div', { class: 'note', style: { margin: '0' } }, [...new Set(x.parts.map((p) => KINDS[p.type]))].join(', ')))),
      iconButton(x.on ? 'eye' : 'eyeoff', x.on ? 'Hide this mask' : 'Show this mask', () => { x.on = !x.on; done(ed); }), iconButton('more', 'Options for ' + x.name, () => maskMenu(ed, x))))),
    h('div', { class: 'head' }, ed.s.masks.length ? 'Create new mask' : 'Choose what you want to change'),
    h('div', { class: 'kinds' }, ORDER.map((t) => h('button', { type: 'button', onclick: () => add(ed, t) }, icon(ICON(t)), KINDS[t])))];

  const p = currentPart(ed);
  const partMenu = () => menu(KINDS[p.type], [
    { icon: 'swap', name: p.invert ? 'Undo invert' : 'Invert this part', run: () => { p.invert = !p.invert; ed.showMask = true; done(ed); } },
    m.parts.length > 1 && m.parts[0] !== p && { icon: 'edit', name: p.op === 'subtract' ? 'Change to Add' : 'Change to Subtract', run: () => { p.op = p.op === 'subtract' ? 'add' : 'subtract'; done(ed); } },
    { icon: 'trash', name: m.parts.length > 1 ? 'Delete this part' : 'Delete mask', danger: true, run: () => { if (m.parts.length > 1) { m.parts = m.parts.filter((x) => x !== p); m.parts[0].op = 'add'; ed.partId = null; } else { ed.s.masks = ed.s.masks.filter((x) => x !== m); ed.maskId = null; } done(ed); } },
  ]);
  const sliders = MASK_SLIDERS.map(([k, label, min, max, step, group]) => [
    group && h('div', { class: 'head' }, group),
    range({ label, min, max, step, value: m.adj[k], start: 0, track: TRACK[k], begin: () => { ed.showMask = false; eye(); }, live: (v) => { m.adj[k] = v; ed.redraw(); }, done: () => ed.commit() })]);
  const see = iconButton('mask', 'Show the mask in red', () => { ed.showMask = !ed.showMask; eye(); ed.redraw(); }), eye = () => { see.classList.toggle('lit', ed.showMask); see.setAttribute('aria-pressed', String(!!ed.showMask)); }; eye();
  return [
    h('div', { class: 'maskhead' }, iconButton('back', 'All masks', () => open(ed, null)), h('b', {}, m.name), see, iconButton(m.on ? 'eye' : 'eyeoff', m.on ? 'Hide this mask' : 'Show this mask', () => { m.on = !m.on; done(ed); }), iconButton('more', 'Mask options', () => maskMenu(ed, m))),
    h('div', { class: 'chips flat' }, m.parts.map((x, i) => chip((i ? SIGN[x.op] + ' ' : '') + KINDS[x.type] + (x.invert ? ' (inverted)' : ''), x === p, () => { if (x === p) partMenu(); else { ed.partId = x.id; ed.render(); ed.redraw(); } }))),
    h('div', { class: 'chips flat' }, chip('+ Add', false, () => addPart(ed, 'add')), chip('− Subtract', false, () => addPart(ed, 'subtract')), chip('∩ Intersect', false, () => addPart(ed, 'intersect')), chip('Part options', false, partMenu)),
    partControls(ed, m, p),
    range({ label: 'Amount', min: 0, max: 200, step: 1, value: m.amount, start: 100, begin: () => { ed.showMask = false; eye(); }, live: (v) => { m.amount = v; ed.redraw(); }, done: () => ed.commit() }),
    sliders];
}

// ---- on the photo
const NS = 'http://www.w3.org/2000/svg';
const el = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
const aspect = (ed) => ed.bitmap.width / ed.bitmap.height;
const brushSize = (ed) => (brush.size / 100) ** 2 * 0.22 / ed.zoom + 0.002;

function radialPoint(ed, p, t, k = 1) { // a point on the oval, in photo coordinates
  const a = p.angle * Math.PI / 180, x = Math.cos(t) * p.rx * k, y = Math.sin(t) * p.ry * k;
  return [p.cx + (x * Math.cos(a) - y * Math.sin(a)) / aspect(ed), p.cy + x * Math.sin(a) + y * Math.cos(a)];
}
function handles(ed, p) {
  const at = ([x, y]) => ed.toScreen(x, y);
  if (p.type === 'linear') return { a: at([p.x1, p.y1]), b: at([p.x2, p.y2]), move: at([(p.x1 + p.x2) / 2, (p.y1 + p.y2) / 2]) };
  if (p.type === 'radial') return { rx: at(radialPoint(ed, p, 0)), ry: at(radialPoint(ed, p, Math.PI / 2)), rx2: at(radialPoint(ed, p, Math.PI)), ry2: at(radialPoint(ed, p, -Math.PI / 2)), move: at([p.cx, p.cy]) };
  return {};
}

/** Lines and dots over the photo. Called after every drawing of the photo. */
export function drawHandles(ed) {
  const p = ed.mode === 'mask' && !ed.compare && currentPart(ed), box = ed.maskBox; ed.ring = null;
  ed.stage.classList.toggle('aim', !!ed.picking || !!(p && ['brush', 'color', 'object'].includes(p.type)));
  if (!p || !['linear', 'radial', 'brush', 'object'].includes(p.type)) { box?.remove(); ed.maskBox = null; return; }
  const svg = box || (ed.maskBox = el('svg', { class: 'handles' })); if (!box) ed.stage.append(svg);
  const q = handles(ed, p), out = [], dot = (c, full) => out.push(el('circle', { cx: c[0], cy: c[1], r: 7, class: full ? 'full' : '' }));
  if (p.type === 'linear') {
    const dx = q.b[0] - q.a[0], dy = q.b[1] - q.a[1], n = Math.hypot(dx, dy) || 1, [nx, ny] = [-dy / n * 3000, dx / n * 3000];
    for (const c of [q.a, q.move, q.b]) out.push(el('line', { x1: c[0] - nx, y1: c[1] - ny, x2: c[0] + nx, y2: c[1] + ny, class: c === q.move ? 'mid' : '' }));
    dot(q.a, true); dot(q.move); dot(q.b);
  } else if (p.type === 'radial') {
    const path = (k) => Array.from({ length: 73 }, (_, i) => ed.toScreen(...radialPoint(ed, p, i / 36 * Math.PI, k)).map((v) => v.toFixed(1)).join(' ')).join('L');
    out.push(el('path', { d: 'M' + path(1) }), el('path', { d: 'M' + path(1 - Math.max(1, p.feather) / 100), class: 'mid' }));
    dot(q.move, true); for (const k of ['rx', 'ry', 'rx2', 'ry2']) dot(q[k]);
  } else if (p.type === 'object') {
    if (p.box) { const [a, b, c, d] = p.box, pts = [[a, b], [c, b], [c, d], [a, d], [a, b]].map((v) => ed.toScreen(...v).join(' ')); out.push(el('path', { d: 'M' + pts.join('L') })); }
    for (const v of p.points) dot(ed.toScreen(v[0], v[1]), v[2]);
  } else {
    const ring = el('circle', { class: 'ring', r: 0 }); out.push(ring);
    ed.ring = (e) => {
      if (e) ed.ringAt = [e.clientX, e.clientY];
      const r = ed.stage.getBoundingClientRect(), long = Math.max(ed.bitmap.width, ed.bitmap.height), [c, d] = ed.ringAt || [r.left + r.width / 2, r.top + r.height / 2];
      ring.setAttribute('cx', c - r.left); ring.setAttribute('cy', d - r.top); ring.setAttribute('r', Math.max(2, brushSize(ed) * long * ed.scale()));
    }; ed.ring();
  }
  svg.replaceChildren(...out);
}

/** What one finger does on the photo in Masking. Returns null when it should move the photo instead. */
export function maskTool(ed, e) {
  const m = currentMask(ed), p = currentPart(ed); if (!p) return null;
  const start = clone(p), at = (ev) => ed.toPhoto(ev.clientX, ev.clientY), back = () => { Object.assign(p, start); ed.redraw(); };
  if (p.type === 'brush') {
    const size = brushSize(ed), stroke = { size: round(size) || 0.001, feather: brush.feather, flow: brush.flow, erase: brush.erase, pts: [at(e).map(round)] }, gap = size * 0.12, A = aspect(ed), long = Math.max(A, 1), before = p.strokes;
    before.push(stroke); ed.showMask = quiet(m) || ed.showMask; ed.ring?.(e); ed.redraw();
    return {
      move: (ev) => {
        for (const c of ev.getCoalescedEvents?.().length ? ev.getCoalescedEvents() : [ev]) { const [x, y] = at(c).map(round), l = stroke.pts.at(-1); if (Math.hypot((x - l[0]) * A, y - l[1]) / long > gap) { stroke.pts.push([x, y]); } }
        ed.ring?.(ev); ed.redraw();
      },
      up: () => ed.commit(), cancel: () => { p.strokes = before.slice(0, -1); ed.redraw(); },
    };
  }
  if (p.type === 'color') return { up: (ev) => { if (p.samples.length >= 5) return toast('Five colors is the most'); const c = ed.sample(...at(ev)); if (!c) return; p.samples.push(c); ed.showMask = quiet(m) || ed.showMask; done(ed); } };
  if (p.type === 'object') {
    const [x, y] = at(e), lim = (v) => Math.max(0, Math.min(1, v)); let box = null;
    return {
      move: (ev) => { const [u, v] = at(ev); box = [lim(Math.min(x, u)), lim(Math.min(y, v)), lim(Math.max(x, u)), lim(Math.max(y, v))].map(round); p.box = box; drawHandles(ed); },
      up: () => {
        if (box && box[2] - box[0] > 0.02 && box[3] - box[1] > 0.02) p.points = [];
        else { p.box = start.box; if (x >= 0 && x <= 1 && y >= 0 && y <= 1) p.points = [...start.points, [round(x), round(y), 1]].slice(-12); }
        ed.showMask = quiet(m) || ed.showMask; done(ed);
      }, cancel: back,
    };
  }
  const r = ed.stage.getBoundingClientRect(), fx = e.clientX - r.left, fy = e.clientY - r.top, q = handles(ed, p); let hit = null, best = e.pointerType === 'mouse' ? 18 : 30;
  for (const k in q) { const d = Math.hypot(q[k][0] - fx, q[k][1] - fy) + (k === 'move' ? 4 : 0); if (d < best) { best = d; hit = k; } }
  if (!hit && p.type === 'linear') { // anywhere on the middle line moves it
    const dx = q.b[0] - q.a[0], dy = q.b[1] - q.a[1], n = Math.hypot(dx, dy) || 1; if (Math.abs((fx - q.move[0]) * dx + (fy - q.move[1]) * dy) / n < 12) hit = 'move';
  }
  if (!hit) return null;
  const [sx, sy] = at(e), A = aspect(ed);
  return {
    move: (ev) => {
      const [x, y] = at(ev), dx = x - sx, dy = y - sy;
      if (p.type === 'linear') {
        if (hit !== 'b') { p.x1 = round(start.x1 + dx); p.y1 = round(start.y1 + dy); }
        if (hit !== 'a') { p.x2 = round(start.x2 + dx); p.y2 = round(start.y2 + dy); }
      } else if (hit === 'move') { p.cx = round(start.cx + dx); p.cy = round(start.cy + dy); } else {
        const ux = (x - p.cx) * A, uy = y - p.cy, d = Math.max(0.01, Math.hypot(ux, uy)), turned = { rx: 0, ry: 90, rx2: 180, ry2: -90 }[hit];
        if (hit.startsWith('rx')) p.rx = round(d); else p.ry = round(d);
        p.angle = Math.round((Math.atan2(uy, ux) * 180 / Math.PI - turned + 540) % 360 - 180);
      }
      ed.redraw();
    },
    up: () => ed.commit(), cancel: back,
  };
}

export const brushKeys = (ed, k) => {
  if (ed.mode !== 'mask' || !currentMask(ed)) return false;
  if (k === 'o') ed.showMask = !ed.showMask;
  else if (k === '[' || k === ']') brush.size = Math.max(1, Math.min(100, brush.size + (k === ']' ? 5 : -5)));
  else if (k === 'e') brush.erase = !brush.erase; else return false;
  ed.render(); ed.redraw(); return true;
};
