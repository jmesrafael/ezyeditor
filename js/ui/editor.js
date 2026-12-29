// The editing screen: photo in the middle, tools like Lightroom Mobile around it.
import { Engine } from '../engine/engine.js';
import { frameToSource, photoMap, cropInside, cropForAspect, fitCrop, turned, RATIOS, apply, inv } from '../engine/geometry.js';
import { defaults, clone, same } from '../settings.js';
import { app, LIMIT, decode, db, savePhoto, refreshThumb, applyTo, rawPixels } from '../app.js';
import { h, iconButton, tool, toast, menu } from './dom.js';
import { PANELS, slider, curveEditor, mixer, grading, colorTools, lightTools, profilePanel } from './panels.js';
import { presetPanel } from './presets.js';
import { maskPanel, maskTool, drawHandles, overlayOf, brushKeys } from './masking.js';
import { autoWhite, whiteFrom } from '../tools/white.js';
import { copySheet, infoSheet, versionsSheet, presetSheet } from './sheets.js';
import { saveSheet } from './save.js';
import { detectLines, solveUpright } from '../tools/upright.js';

const EDIT = [['light', 'Light'], ['color', 'Color'], ['effects', 'Effects'], ['detail', 'Detail'], ['optics', 'Optics']];
const MAIN = [['presets', 'Presets'], ['crop', 'Crop'], ['edit', 'Edit'], ['mask', 'Masking']];
const SUB = { curve: ['light', 'Light Curve', ['curve']], profile: ['color', 'Profile', ['profile', 'profileAmount']], mix: ['color', 'Color Mix', ['mixHue', 'mixSat', 'mixLum']], grade: ['color', 'Color Grading', ['gradeShadowHue', 'gradeShadowSat', 'gradeShadowLum', 'gradeHighHue', 'gradeHighSat', 'gradeHighLum']] };
const wide = matchMedia('(min-width:860px)');
const ASPECTS = [['original', 'Original'], ['custom', 'Custom'], ['1:1', '1:1'], ['4:5', '4:5'], ['3:2', '3:2'], ['16:9', '16:9'], ['9:16', '9:16']];
const FLIP = { '4:5': '5:4', '5:4': '4:5', '3:2': '2:3', '2:3': '3:2', '16:9': '9:16', '9:16': '16:9' };

export class Editor {
  constructor(root) {
    Object.assign(this, { root, mode: 'edit', tab: 'light', sub: null, folded: false, cropTab: 'crop', mixColor: 0 });
    this.canvas = h('canvas', { class: 'photo', role: 'img', 'aria-label': 'Photo being edited' });
    this.engine = new Engine(this.canvas);
    this.engine.onlost = () => toast('The graphics chip stopped. Please reload the page; your edits are saved.', 8000);
    this.badge = h('div', { class: 'badge', hidden: true });
    this.stage = h('div', { class: 'stage' }, this.canvas, this.badge);
    this.undoB = iconButton('undo', 'Undo', () => this.step(-1));
    this.redoB = iconButton('redo', 'Redo', () => this.step(1));
    this.title = h('div', { class: 'grow' });
    this.panel = h('div', { class: 'panel' });
    this.tabs = h('div', { class: 'tabs', role: 'toolbar', 'aria-label': 'Edit panels' });
    this.main = h('nav', { class: 'mainbar', 'aria-label': 'Main tools' });
    root.append(
      h('div', { class: 'bar' }, iconButton('back', 'Back to photos', () => this.close()), iconButton('info', 'Info and rating', () => infoSheet(this)), this.title,
        this.undoB, this.redoB, iconButton('versions', 'Versions', () => versionsSheet(this)),
        iconButton('share', 'Save or share', () => this.ready && saveSheet([this.photo], this)), iconButton('more', 'More', () => this.more())),
      this.stage, h('div', { class: 'dock' }, this.panel, this.tabs), this.main);
    this.gestures();
    new ResizeObserver(() => { if (!root.hidden) this.redraw(); }).observe(this.stage);
    addEventListener('keydown', (e) => this.keys(e));
    addEventListener('pagehide', () => this.flush());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.flush(); });
  }

  async open(photo) {
    Object.assign(this, { photo, s: clone(photo.settings), at: 0, applied: null, guides: null, zoom: 1, pan: [0, 0], ready: false, dirty: false, maskId: null, partId: null, picking: null, small: null, mode: 'edit', tab: wide.matches ? 'light' : null, sub: null, folded: false });
    this.history = [clone(this.s)];
    this.title.textContent = photo.name; this.root.hidden = false; this.canvas.style.visibility = 'hidden'; this.render();
    try {
      const blob = await db.get('files', photo.id);
      if (!blob) throw new Error('The photo file is missing.');
      const b = await decode(blob, Math.min(LIMIT, this.engine.maxTex));
      if (this.photo !== photo) { b.close(); return; }
      this.bitmap?.close(); this.bitmap = b; this.engine.setImage(b);
      this.ready = true; this.canvas.style.visibility = ''; this.redraw(); this.render();
    } catch (e) { console.error(e); toast(e.message || 'This photo could not be opened.', 4000); this.close(); }
  }

  async close() {
    const p = this.photo, changed = this.dirty;
    this.root.hidden = true; this.photo = null; this.ready = false; this.bitmap?.close(); this.bitmap = null;
    if (p) await this.flush(p);
    app.screens.library.show();
    if (p && changed) { await refreshThumb(p); if (!app.screens.library.root.hidden) app.screens.library.render(); }
  }
  flush(p = this.photo) { clearTimeout(this.saver); return p ? savePhoto(p) : null; }

  // ---- changing the edit
  /** Finished change: goes into undo and is stored. Sliders change this.s live before that. */
  commit(from) {
    if (same(this.s, this.history[this.at])) return;
    if (from !== 'preset') this.applied = null;
    this.history = this.history.slice(0, this.at + 1); this.history.push(clone(this.s));
    if (this.history.length > 120) this.history.shift();
    this.at = this.history.length - 1; this.stored();
  }
  stored() {
    this.photo.settings = clone(this.s); this.dirty = true;
    clearTimeout(this.saver); this.saver = setTimeout(() => this.flush(), 700); this.buttons();
  }
  buttons() { this.undoB.disabled = this.at <= 0; this.redoB.disabled = this.at >= this.history.length - 1; }
  replace(s, from) { this.s = clone(s); this.commit(from); this.render(); this.redraw(); }
  step(d) {
    const n = this.at + d; if (n < 0 || n >= this.history.length) return;
    this.at = n; this.s = clone(this.history[n]); this.applied = null; this.stored(); this.render(); this.redraw();
  }

  /** Phone Back button: one step back inside the editor, then to the library. */
  back() {
    if (this.picking) this.pick(this.picking);
    else if (this.guides) { this.guides = null; this.render(); this.redraw(); }
    else if (this.mode === 'mask' && this.maskId) { this.maskId = null; this.render(); this.redraw(); }
    else if (this.sub) this.openSub(null);
    else this.close();
    return true;
  }
  /** Tools that open on top of a panel: Curve, Profile, Mix, Grading. */
  openSub(id) { this.sub = id; this.picking = null; this.panel.scrollTop = 0; this.render(); this.redraw(); }

  // ---- drawing
  redraw() { if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.paint(); }); }
  layout() {
    const sw = this.stage.clientWidth, sh = this.stage.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), crop = this.mode === 'crop', pad = crop ? 26 : 0;
    const [OW, OH] = turned(this.s, this.bitmap.width, this.bitmap.height), w = crop ? OW : OW * this.s.crop.w, ht = crop ? OH : OH * this.s.crop.h;
    const k = Math.min((sw - 2 * pad) / w, (sh - 2 * pad) / ht) * (crop ? 1 : this.zoom);
    const iw = Math.max(2, Math.round(w * k * dpr)), ih = Math.max(2, Math.round(ht * k * dpr));
    const lim = (size, room, v) => { const m = Math.max(0, (size - room) / 2); return Math.max(-m, Math.min(m, v)); };
    if (!crop) this.pan = [lim(iw / dpr, sw, this.pan[0]), lim(ih / dpr, sh, this.pan[1])];
    const [px, py] = crop ? [0, 0] : this.pan;
    return { sw, sh, dpr, iw, ih, x: Math.round((sw * dpr - iw) / 2 + px * dpr), y: Math.round((sh * dpr - ih) / 2 + py * dpr) };
  }
  paint() {
    if (!this.ready || !this.photo || !this.stage.clientWidth) return;
    const l = this.box = this.layout(), W = Math.round(l.sw * l.dpr), H = Math.round(l.sh * l.dpr);
    const x0 = Math.max(0, l.x), y0 = Math.max(0, l.y), x1 = Math.min(W, l.x + l.iw), y1 = Math.min(H, l.y + l.ih);
    if (x1 <= x0 || y1 <= y0) return;
    Object.assign(this.canvas.style, { left: x0 / l.dpr + 'px', top: y0 / l.dpr + 'px', width: (x1 - x0) / l.dpr + 'px', height: (y1 - y0) / l.dpr + 'px' });
    this.engine.draw(this.compare ? Engine.unedited(this.s) : this.s, [l.iw, l.ih], [x0 - l.x, y0 - l.y, x1 - x0, y1 - y0], { wholeFrame: this.mode === 'crop', overlay: this.compare ? null : overlayOf(this) });
    this.placeCrop(); drawHandles(this);
  }

  // ---- places on the photo
  map() { return photoMap(this.s, this.bitmap.width, this.bitmap.height); }
  /** Pixels on screen for one photo pixel. */
  scale() { return this.box.iw / this.box.dpr / (turned(this.s, this.bitmap.width, this.bitmap.height)[0] * (this.mode === 'crop' ? 1 : this.s.crop.w)); }
  toPhoto(x, y) {
    const r = this.stage.getBoundingClientRect(), l = this.box, c = this.s.crop;
    return this.map().toPhoto(c.x + ((x - r.left) * l.dpr - l.x) / l.iw * c.w, c.y + ((y - r.top) * l.dpr - l.y) / l.ih * c.h);
  }
  toScreen(x, y) { const [u, v] = this.map().toFrame(x, y), l = this.box, c = this.s.crop; return [(l.x + (u - c.x) / c.w * l.iw) / l.dpr, (l.y + (v - c.y) / c.h * l.ih) / l.dpr]; }
  pixelsSmall() { return this.small ??= rawPixels(this.bitmap, 0, 1200); }
  /** Color of the unedited photo around a place, as [r, g, b]. */
  sample(x, y) {
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
    const { data, width: w, height: ht } = this.pixelsSmall(), cx = Math.min(w - 1, x * w | 0), cy = Math.min(ht - 1, y * ht | 0), s = [0, 0, 0]; let n = 0;
    for (let j = Math.max(0, cy - 2); j <= Math.min(ht - 1, cy + 2); j++) for (let i = Math.max(0, cx - 2); i <= Math.min(w - 1, cx + 2); i++) { for (let k = 0; k < 3; k++) s[k] += data[(j * w + i) * 4 + k]; n++; }
    return s.map((v) => Math.round(v / n));
  }
  autoWhite() { return autoWhite(this.pixelsSmall()); }
  /** The next tap on the photo picks something: a neutral spot, or the depth that is in focus. */
  pick(what) {
    this.picking = this.picking === what ? null : what; this.render(); this.redraw();
    if (this.picking) toast(what === 'white' ? 'Tap something that should be grey or white' : 'Tap what should be sharp', 3500);
  }
  picked(e) {
    const [x, y] = this.toPhoto(e.clientX, e.clientY), what = this.picking, c = this.sample(x, y); if (!c) return;
    if (what === 'white') { if (Math.max(...c) > 252 || Math.max(...c) < 8) return toast('This spot is too bright or too dark. Try another one.', 3000); Object.assign(this.s, whiteFrom(c)); }
    else { this.s.lensX = Math.round(x * 1e3) / 1e3; this.s.lensY = Math.round(y * 1e3) / 1e3; }
    this.picking = null; this.commit(); this.render(); this.redraw();
  }

  // ---- crop frame
  placeCrop() {
    if (this.mode !== 'crop') this.guides = null;
    this.placeGuides();
    if (this.mode !== 'crop' || this.guides) { this.frameBox?.remove(); this.frameBox = null; return; }
    if (!this.frameBox) {
      const lines = [1, 2].map((n) => [
        h('i', { class: 'g', style: { left: n * 33.333 + '%', top: '0', width: '1px', height: '100%' } }),
        h('i', { class: 'g', style: { top: n * 33.333 + '%', left: '0', height: '1px', width: '100%' } })]);
      this.frameBox = h('div', { class: 'cropbox' }, lines, ['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se'].map((k) => h('div', { class: 'k ' + k, 'data-k': k })));
      this.frameBox.addEventListener('pointerdown', (e) => this.dragCrop(e));
      this.stage.append(this.frameBox);
    }
    const l = this.box, c = this.s.crop, w = l.iw / l.dpr, ht = l.ih / l.dpr;
    Object.assign(this.frameBox.style, { left: l.x / l.dpr + c.x * w + 'px', top: l.y / l.dpr + c.y * ht + 'px', width: c.w * w + 'px', height: c.h * ht + 'px' });
  }
  dragCrop(e) {
    e.preventDefault(); e.stopPropagation();
    const box = this.frameBox, k = e.target.dataset.k || '', a = { ...this.s.crop }, sx = e.clientX, sy = e.clientY, l = this.box, w = l.iw / l.dpr, ht = l.ih / l.dpr;
    const W = this.bitmap.width, H = this.bitmap.height, m = frameToSource(this.s, W, H), [OW, OH] = turned(this.s, W, H), frame = OW / OH;
    const lock = this.s.aspect === 'custom' ? 0 : (RATIOS[this.s.aspect] || frame) / frame;
    let last = a; box.setPointerCapture(e.pointerId);
    const ok = (c) => c.w >= 0.04 && c.h >= 0.04 && c.x >= -1e-6 && c.y >= -1e-6 && c.x + c.w <= 1 + 1e-6 && c.y + c.h <= 1 + 1e-6 && cropInside(c, m);
    // goes as far towards the wanted crop as the photo allows
    const toward = (c) => {
      if (ok(c)) return c;
      const at = (t) => ({ x: last.x + (c.x - last.x) * t, y: last.y + (c.y - last.y) * t, w: last.w + (c.w - last.w) * t, h: last.h + (c.h - last.h) * t });
      let lo = 0, hi = 1; for (let i = 0; i < 12; i++) { const t = (lo + hi) / 2; if (ok(at(t))) lo = t; else hi = t; } return at(lo);
    };
    const move = (ev) => {
      const dx = (ev.clientX - sx) / w, dy = (ev.clientY - sy) / ht; let c;
      if (!k) { last = toward({ ...last, x: a.x + dx }); c = { ...last, y: a.y + dy }; } else {
        let x0 = a.x, y0 = a.y, x1 = a.x + a.w, y1 = a.y + a.h;
        if (k.includes('w')) x0 = Math.min(x1 - 0.05, x0 + dx);
        if (k.includes('e')) x1 = Math.max(x0 + 0.05, x1 + dx);
        if (k.includes('n')) y0 = Math.min(y1 - 0.05, y0 + dy);
        if (k.includes('s')) y1 = Math.max(y0 + 0.05, y1 + dy);
        if (lock) {
          let nw = x1 - x0, nh = y1 - y0;
          if (k === 'n' || k === 's') nw = nh * lock; else if (k === 'w' || k === 'e') nh = nw / lock; else if (nw / nh > lock) nh = nw / lock; else nw = nh * lock;
          x0 = k.includes('w') ? a.x + a.w - nw : k.includes('e') ? a.x : a.x + (a.w - nw) / 2;
          y0 = k.includes('n') ? a.y + a.h - nh : k.includes('s') ? a.y : a.y + (a.h - nh) / 2;
          x1 = x0 + nw; y1 = y0 + nh;
        }
        c = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      }
      last = toward(c); this.s.crop = { ...last, manual: true }; this.placeCrop(); this.showSize();
    };
    const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up); this.commit(); };
    box.addEventListener('pointermove', move); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  }
  /** After turning or perspective changes: keep the crop on the photo. */
  recrop(start) {
    const W = this.bitmap.width, H = this.bitmap.height;
    this.s.crop = start?.manual ? fitCrop(start, this.s, W, H) : cropForAspect(this.s, W, H);
  }
  /** Auto, Level, Vertical and Full: finds straight lines in the photo and corrects them. */
  upright(mode) {
    const [W, H] = turned(this.s, this.bitmap.width, this.bitmap.height), key = this.photo.id + this.s.rot90;
    if (this.linesFor !== key) { this.lines = detectLines(rawPixels(this.bitmap, this.s.rot90, 700)); this.linesFor = key; }
    const r = solveUpright(this.lines, mode, W, H, this.s);
    if (!r) return toast('No clear straight lines found. Try Guided.', 3000);
    const start = clone(this.s.crop); Object.assign(this.s, r); this.recrop(start); this.commit(); this.render(); this.redraw();
  }
  /** Guided: draw 2 to 4 lines along edges that should be straight. */
  placeGuides() {
    if (!this.guides) { this.guideBox?.remove(); this.guideBox = null; return; }
    const NS = 'http://www.w3.org/2000/svg', l = this.box, w = l.iw / l.dpr, ht = l.ih / l.dpr, ox = l.x / l.dpr, oy = l.y / l.dpr;
    const [W, H] = turned(this.s, this.bitmap.width, this.bitmap.height), map = () => frameToSource({ ...this.s, rot90: 0 }, W, H);
    if (!this.guideBox) {
      const box = this.guideBox = document.createElementNS(NS, 'svg'); box.setAttribute('class', 'guides'); this.stage.append(box);
      box.addEventListener('pointerdown', (e) => {
        if (this.guides.length >= 4) { toast('Four lines is the most. Tap Clear lines to start again.', 3000); return; }
        e.preventDefault(); e.stopPropagation(); box.setPointerCapture(e.pointerId);
        const r = box.getBoundingClientRect(), q = this.box, at = (ev) => apply(map(), (ev.clientX - r.left - q.x / q.dpr) / (q.iw / q.dpr), (ev.clientY - r.top - q.y / q.dpr) / (q.ih / q.dpr));
        const [x, y] = at(e), line = { x1: x, y1: y, x2: x, y2: y, weight: 1 }; this.guides.push(line);
        const move = (ev) => { [line.x2, line.y2] = at(ev); this.placeGuides(); };
        const up = () => {
          box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up);
          if (Math.hypot(line.x2 - line.x1, line.y2 - line.y1) < 0.06) this.guides.pop();
          else { const g = solveUpright(this.guides, 'guided', W, H, this.s); if (g) { const start = clone(this.s.crop); Object.assign(this.s, g); this.recrop(start); this.commit(); } else { this.guides.pop(); toast('Draw along an edge that should be upright or level', 3000); } }
          this.render(); this.redraw();
        };
        box.addEventListener('pointermove', move); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
      });
    }
    const back = inv(map()), pt = (x, y) => { const [u, v] = apply(back, x, y); return [ox + u * w, oy + v * ht]; }, el = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
    this.guideBox.replaceChildren(...this.guides.flatMap((g) => { const [a, b] = pt(g.x1, g.y1), [c, d] = pt(g.x2, g.y2); return [el('line', { x1: a, y1: b, x2: c, y2: d }), el('circle', { cx: a, cy: b, r: 5 }), el('circle', { cx: c, cy: d, r: 5 })]; }));
  }
  uprightRow() {
    if (this.guides) return h('div', { class: 'inline' }, h('span', { class: 'note', style: { flex: '1' } }, 'Draw 2 to 4 lines along edges that should be straight.'), h('button', { type: 'button', class: 'plain', onclick: () => { this.guides = []; this.redraw(); } }, 'Clear lines'), h('button', { type: 'button', class: 'primary', onclick: () => { this.guides = null; this.render(); this.redraw(); } }, 'Done'));
    const b = (n, run) => h('button', { type: 'button', class: 'chip', onclick: run }, n);
    return h('div', { class: 'chips', style: { padding: '2px 0 8px' } }, ['Auto', 'Level', 'Vertical', 'Full'].map((n) => b(n, () => this.upright(n.toLowerCase()))), b('Guided', () => { this.guides = []; this.render(); this.redraw(); }));
  }
  setAspect(a) {
    this.s.aspect = a;
    this.s.crop = a === 'custom' ? { ...this.s.crop, manual: true } : cropForAspect(this.s, this.bitmap.width, this.bitmap.height, a);
    this.commit(); this.render(); this.redraw();
  }
  showSize() {
    if (!this.sizeText) return;
    const [OW, OH] = turned(this.s, this.bitmap.width, this.bitmap.height);
    this.sizeText.textContent = `${Math.round(OW * this.s.crop.w)} × ${Math.round(OH * this.s.crop.h)} px`;
  }

  // ---- zoom, move, hold to compare
  gestures() {
    const pts = new Map(), st = this.stage; let hand = null, start, hold, tapAt = 0, moved;
    const mid = () => { const [a, b] = [...pts.values()]; return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) } : { x: a.x, y: a.y, d: 0 }; };
    const zoomTo = (z, x, y) => {
      const r = st.getBoundingClientRect(), cx = x - r.left - r.width / 2, cy = y - r.top - r.height / 2, n = Math.max(1, Math.min(16, z)), k = n / this.zoom;
      this.pan = [cx - (cx - this.pan[0]) * k, cy - (cy - this.pan[1]) * k]; this.zoom = n; this.redraw();
    };
    const show = (on) => { if (!!this.compare === on) return; this.compare = on; this.badge.hidden = !on; this.badge.textContent = 'Original'; this.redraw(); };
    st.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false }); // no fling, so the next tap always counts
    st.addEventListener('pointerdown', (e) => {
      if (!this.ready || this.mode === 'crop' || e.button > 0) return;
      st.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); start = mid(); clearTimeout(hold); moved = pts.size > 1;
      if (pts.size > 1) { hand?.cancel?.(); hand = null; }
      else if (this.picking) { hand = { up: (ev) => this.picked(ev) }; return; }
      else if (this.mode === 'mask' && (hand = maskTool(this, e))) return;
      if (pts.size === 1) hold = setTimeout(() => { if (!moved) show(true); }, 260); else show(false);
    });
    st.addEventListener('pointermove', (e) => {
      if (!pts.size && e.pointerType !== 'touch') this.ring?.(e);
      if (!pts.has(e.pointerId)) return;
      if (hand) { hand.move?.(e); return; }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); const m = mid();
      if (!moved && Math.hypot(m.x - start.x, m.y - start.y) < 6) return;
      moved = true; clearTimeout(hold); if (this.compare) return;
      this.pan = [this.pan[0] + m.x - start.x, this.pan[1] + m.y - start.y];
      if (pts.size > 1 && start.d) zoomTo(this.zoom * m.d / start.d, m.x, m.y);
      start = m; this.redraw();
    });
    const end = (e) => {
      if (!pts.delete(e.pointerId)) return;
      if (hand) { const x = hand; hand = null; moved = true; if (e.type === 'pointerup') x.up?.(e); else x.cancel?.(); return; }
      clearTimeout(hold); const was = this.compare; show(false);
      if (pts.size) { start = mid(); return; }
      if (moved || was || !this.ready) return;
      if (e.timeStamp - tapAt < 320) { // double tap: real pixels, and back
        const real = turned(this.s, this.bitmap.width, this.bitmap.height)[0] * this.s.crop.w / (this.box.iw / this.zoom);
        zoomTo(this.zoom > 1.05 ? 1 : Math.max(2, Math.min(8, real)), e.clientX, e.clientY); tapAt = 0;
      } else tapAt = e.timeStamp;
    };
    st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
    st.addEventListener('wheel', (e) => {
      if (!this.ready || this.mode === 'crop') return;
      e.preventDefault(); zoomTo(this.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY);
    }, { passive: false });
  }
  keys(e) {
    if (!this.photo || document.getElementById('layer').childElementCount || /text|number/.test(e.target.type)) return;
    const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey, is = (x) => { if (x) e.preventDefault(); return x; };
    if (is(c && k === 'z')) this.step(e.shiftKey ? 1 : -1);
    else if (is(c && k === 'y')) this.step(1);
    else if (is(c && e.shiftKey && k === 'c')) copySheet(this);
    else if (is(c && e.shiftKey && k === 'v')) this.paste();
    else if (is(c && k === 's')) this.ready && saveSheet([this.photo], this);
    else if (!c && brushKeys(this, k)) e.preventDefault();
    else if (k === '\\' && !e.repeat) { this.compare = true; this.redraw(); addEventListener('keyup', () => { this.compare = false; this.redraw(); }, { once: true }); }
    else if (k === 'escape') { if (this.picking) this.pick(this.picking); else this.close(); }
  }

  // ---- menus
  paste() {
    if (!app.clipboard) return toast('Copy settings from a photo first');
    this.replace(applyTo({ settings: this.s, w: this.bitmap.width, h: this.bitmap.height }, app.clipboard)); toast('Settings pasted');
  }
  more() {
    menu(this.photo.name, [
      { icon: 'copy', name: 'Copy settings', run: () => copySheet(this) },
      { icon: 'paste', name: 'Paste settings', disabled: !app.clipboard, run: () => this.paste() },
      { icon: 'presets', name: 'Create preset', run: () => presetSheet(this) },
      { icon: 'versions', name: 'Create version', run: () => versionsSheet(this, true) },
      { icon: 'star', name: 'Info and rating', run: () => infoSheet(this) },
      { icon: 'album', name: 'Move to album', run: () => app.screens.library.album([this.photo]) },
      { icon: 'reset', name: 'Reset all edits', danger: true, disabled: same(this.s, defaults()), run: () => { this.replace(defaults()); toast('Edits cleared. Undo brings them back.'); } },
    ]);
  }

  // ---- panels
  render() {
    this.buttons(); this.sizeText = null;
    const go = (id) => {
      if (this.mode === id && !wide.matches) { this.folded = !this.folded; if (id === 'edit') this.tab = null; } else this.folded = false; // tap again for more room
      this.mode = id; this.sub = null; this.guides = null; this.picking = null; this.maskId = null; this.zoom = 1; this.pan = [0, 0]; this.panel.scrollTop = 0; this.render(); this.redraw(); };
    this.main.replaceChildren(...MAIN.map(([id, name]) => tool(id, name, () => go(id), this.mode === id)));
    if (wide.matches) { this.folded = false; this.tab ??= 'light'; }
    this.tabs.hidden = this.mode !== 'edit' || this.folded; this.panel.hidden = this.folded || (this.mode === 'edit' && !this.tab);
    if (this.mode === 'edit') {
      const old = this.tabs.scrollLeft;
      this.tabs.replaceChildren(...EDIT.map(([id, name]) => tool(id, name, () => { this.tab = this.tab === id && !wide.matches && !this.sub ? null : id; this.sub = null; this.picking = null; this.panel.scrollTop = 0; this.render(); this.redraw(); }, this.tab === id)));
      this.tabs.scrollLeft = old;
    }
    const onPhoto = this.ready && this.sub === 'curve'; this.curveBox?.remove(); this.curveBox = null;
    if (onPhoto) this.stage.append(this.curveBox = h('div', { class: 'curvebox', onpointerdown: (e) => e.stopPropagation() }, curveEditor(this, false)));
    const y = this.panel.scrollTop;
    this.panel.replaceChildren(...[this.ready ? this.content() : null].flat(4).filter(Boolean)); this.panel.scrollTop = y;
    for (const on of this.panel.querySelectorAll('.chips .on')) { // the chosen one stays in sight
      const r = on.parentNode, x = on.offsetLeft - r.offsetLeft; if (x + on.offsetWidth > r.clientWidth) r.scrollLeft = x - (r.clientWidth - on.offsetWidth) / 2;
    }
  }
  seg(list, key) {
    return h('div', { class: 'seg' }, list.map(([id, name]) => h('button', { type: 'button', class: this[key] === id ? 'on' : '', 'aria-pressed': String(this[key] === id), onclick: () => { this[key] = id; this.guides = null; this.render(); this.redraw(); } }, name)));
  }
  content() {
    if (this.mode === 'presets') return presetPanel(this);
    if (this.mode === 'crop') return this.cropPanel();
    if (this.mode === 'mask') return maskPanel(this);
    if (!this.tab) return null;
    // the smaller sliders of a tool (Radius, Feather...) appear once the tool is in use
    const rows = (id) => { let used = true, main; return PANELS[id].map((d) => {
      if (!d[5]) { main = d[0]; const was = used = !!this.s[main]; return slider(this, d, { done: () => { if (!!this.s[d[0]] !== was && PANELS[id].some((x) => x[5])) this.render(); } }); }
      return used && slider(this, d);
    }); };
    if (this.sub) {
      const [, name, keys] = SUB[this.sub], reset = () => { const d = defaults(); for (const k of keys) this.s[k] = d[k]; this.commit(); this.render(); this.redraw(); };
      return [h('div', { class: 'subhead' }, h('button', { type: 'button', class: 'textbtn dim', onclick: reset }, 'Reset'), h('b', {}, name), h('button', { type: 'button', class: 'textbtn', onclick: () => this.openSub(null) }, 'Done')),
        this.sub === 'curve' ? h('p', { class: 'note center' }, 'Tap the line to add a point, drag it to change the light. Double-tap a point to remove it.') : this.sub === 'profile' ? profilePanel(this) : this.sub === 'mix' ? mixer(this) : grading(this)];
    }
    if (this.tab === 'light') return [!wide.matches && lightTools(this), rows('light'), wide.matches && curveEditor(this)];
    if (this.tab === 'detail') return [rows('detail'), this.s.lensBlur > 0 && h('div', { class: 'inline' }, h('button', { type: 'button', class: 'plain' + (this.picking === 'focus' ? ' lit' : ''), onclick: () => this.pick('focus') }, 'Tap to focus'))];
    if (this.tab !== 'color') return rows(this.tab);
    return [colorTools(this), rows('color')];
  }
  cropPanel() {
    const s = this.s, story = ['16:9', '9:16'], on = (a) => s.aspect === a || (!story.includes(a) && FLIP[a] === s.aspect && !!FLIP[a]); let start;
    const geo = (d) => slider(this, d, { begin: () => { start = clone(this.s.crop); }, live: () => { this.recrop(start || this.s.crop); this.showSize(); } });
    this.sizeText = h('span'); this.showSize();
    const isCrop = this.cropTab === 'crop', keys = isCrop ? ['rot90', 'angle', 'aspect', 'crop'] : PANELS.geometry.map((p) => p[0]);
    const turn = () => { this.s.rot90 = (this.s.rot90 + 1) % 4; if (FLIP[this.s.aspect]) this.s.aspect = FLIP[this.s.aspect]; this.recrop(); this.commit(); this.render(); this.redraw(); };
    const reset = () => { const d = defaults(); for (const k of keys) this.s[k] = d[k]; this.recrop(isCrop ? null : this.s.crop); this.commit(); this.render(); this.redraw(); };
    return [this.seg([['crop', 'Crop'], ['geometry', 'Geometry']], 'cropTab'),
      isCrop ? [
        h('div', { class: 'inline' }, iconButton('rotate', 'Rotate 90°', turn), iconButton('swap', 'Swap portrait and landscape', () => this.setAspect(FLIP[this.s.aspect]), { disabled: !FLIP[s.aspect] }), h('span', { class: 'note', style: { 'margin-left': 'auto' } }, this.sizeText)),
        h('div', { class: 'chips', style: { padding: '2px 0 8px' } }, ASPECTS.map(([a, n]) => h('button', { type: 'button', class: 'chip' + (on(a) ? ' on' : ''), 'aria-pressed': String(on(a)), onclick: () => this.setAspect(a) }, n))),
        geo(['angle', 'Straighten', -45, 45, 0.1]),
      ] : [this.uprightRow(), PANELS.geometry.map(geo)],
      h('button', { type: 'button', class: 'textbtn', onclick: reset }, isCrop ? 'Reset crop' : 'Reset geometry')];
  }
}
