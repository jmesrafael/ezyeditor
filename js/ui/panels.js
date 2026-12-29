// Sliders and the special controls: Light Curve, Color Mix and Color Grading.
import { defaults, same, COLORS } from '../settings.js';
import { curveTable } from '../engine/engine.js';
import { PROFILES } from '../profiles.js';
import { WHITES } from '../tools/white.js';
import { h, chip, icon, iconButton, menu } from './dom.js';

// [setting, label, min, max, step, belongs to the slider above?]
export const PANELS = {
  light: [['exposure', 'Exposure', -5, 5, 0.05], ['contrast', 'Contrast', -100, 100, 1], ['highlights', 'Highlights', -100, 100, 1], ['shadows', 'Shadows', -100, 100, 1], ['whites', 'Whites', -100, 100, 1], ['blacks', 'Blacks', -100, 100, 1]],
  color: [['temp', 'Temp', -100, 100, 1], ['tint', 'Tint', -100, 100, 1], ['vibrance', 'Vibrance', -100, 100, 1], ['saturation', 'Saturation', -100, 100, 1]],
  effects: [['texture', 'Texture', -100, 100, 1], ['clarity', 'Clarity', -100, 100, 1], ['dehaze', 'Dehaze', -100, 100, 1], ['glow', 'Glow', 0, 100, 1],
    ['vignette', 'Vignette', -100, 100, 1], ['vigMidpoint', 'Midpoint', 0, 100, 1, 1], ['vigFeather', 'Feather', 0, 100, 1, 1], ['vigRoundness', 'Roundness', -100, 100, 1, 1], ['vigHighlights', 'Highlights', 0, 100, 1, 1],
    ['grain', 'Grain', 0, 100, 1], ['grainSize', 'Size', 0, 100, 1, 1], ['grainRough', 'Roughness', 0, 100, 1, 1]],
  detail: [['sharpen', 'Sharpening', 0, 150, 1], ['sharpRadius', 'Radius', 0.5, 3, 0.1, 1], ['sharpDetail', 'Detail', 0, 100, 1, 1], ['sharpMask', 'Masking', 0, 100, 1, 1],
    ['noise', 'Noise Reduction', 0, 100, 1], ['noiseDetail', 'Detail', 0, 100, 1, 1], ['noiseContrast', 'Contrast', 0, 100, 1, 1],
    ['colorNoise', 'Color Noise Reduction', 0, 100, 1], ['colorNoiseDetail', 'Detail', 0, 100, 1, 1], ['colorNoiseSmooth', 'Smoothness', 0, 100, 1, 1],
    ['lensBlur', 'Lens Blur', 0, 100, 1], ['lensSize', 'Sharp area', 0, 100, 1, 1]],
  optics: [['fringe', 'Remove Chromatic Aberration', 0, 100, 1], ['distortion', 'Lens Distortion', -100, 100, 1], ['lensVignette', 'Lens Vignetting', -100, 100, 1]],
  geometry: [['geoVertical', 'Vertical', -100, 100, 1], ['geoHorizontal', 'Horizontal', -100, 100, 1], ['geoRotate', 'Rotate', -10, 10, 0.1], ['geoAspect', 'Aspect', -100, 100, 1], ['geoScale', 'Scale', 50, 150, 1], ['geoX', 'X Offset', -100, 100, 1], ['geoY', 'Y Offset', -100, 100, 1]],
};
export const TRACK = {
  hue: 'linear-gradient(90deg,#3cc,#36c,#a3c,#c33,#cc3,#3c3,#3cc)',
  temp: 'linear-gradient(90deg,#3b7de8,#777,#e8c23b)', tint: 'linear-gradient(90deg,#3bbd55,#777,#d153d1)',
  saturation: 'linear-gradient(90deg,#666,#c55,#cb5,#5b6,#5ac,#75c)', vibrance: 'linear-gradient(90deg,#666,#a77,#aa7,#7a8,#79a,#87a)',
};
const show = (v, step, min) => (min < 0 && v > 0 ? '+' : '') + (step < 0.1 ? v.toFixed(2) : step < 1 ? v.toFixed(1) : Math.round(v));

/** One slider row. Double-tap (or Delete) puts it back to its start value. */
export function range({ label, min, max, step, value, start, track, sub, begin, live, done }) {
  const out = h('output', {}, show(value, step, min)), input = h('input', { type: 'range', min, max, step, value, 'aria-label': label });
  input.value = value;
  const name = h('label', {}, label), row = h('div', { class: 'row' + (sub ? ' sub' : '') }, name, out, input); let active = false, tap = 0;
  const paint = () => {
    const v = +input.value; out.textContent = show(v, step, min); row.classList.toggle('changed', Math.abs(v - start) > 1e-6);
    if (track) { input.style.setProperty('--track', track); return; }
    const p = (x) => (x - min) / (max - min) * 100, a = Math.min(p(v), p(start)), b = Math.max(p(v), p(start));
    input.style.setProperty('--track', `linear-gradient(90deg,#555 ${a}%,var(--blue) ${a}%,var(--blue) ${b}%,#555 ${b}%)`);
  };
  const reset = () => { active = false; begin?.(); input.value = start; paint(); live(start); done(); };
  input.addEventListener('input', () => {
    if (!active) { active = true; begin?.(); }
    paint(); live(+input.value);
  });
  input.addEventListener('change', () => { active = false; done(); });
  input.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') return; if (e.timeStamp - tap < 330) { tap = 0; setTimeout(reset, 0); } else tap = e.timeStamp; });
  input.addEventListener('keydown', (e) => { if (e.key === 'Delete' || e.key === 'Backspace') reset(); });
  name.addEventListener('dblclick', reset);
  // Touch: the thumb moves by as much as the finger does, from anywhere on the row. A tap or a
  // scroll never changes a value, and a double tap resets it.
  // Without this the browser reads a quick drag as a fling and swallows the next tap
  row.addEventListener('touchmove', (e) => { if (row.classList.contains('drag') && e.cancelable) e.preventDefault(); }, { passive: false });
  row.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const x = e.clientX, y = e.clientY, from = +input.value, wide = Math.max(80, input.clientWidth - 20); let on = false, was = from;
    const move = (ev) => {
      if (!on) { if (Math.abs(ev.clientX - x) < 6 || Math.abs(ev.clientX - x) < Math.abs(ev.clientY - y)) return; on = true; row.setPointerCapture(ev.pointerId); row.classList.add('drag'); begin?.(); }
      input.value = from + (ev.clientX - x - Math.sign(ev.clientX - x) * 6) / wide * (max - min); if (+input.value !== was) { was = +input.value; paint(); live(was); }
    };
    const end = (ev) => {
      for (const n of ['pointermove', 'pointerup', 'pointercancel']) row.removeEventListener(n, n === 'pointermove' ? move : end); row.classList.remove('drag');
      if (on) { tap = 0; done(); } else if (ev.type === 'pointerup') { if (ev.timeStamp - tap < 330) { tap = 0; reset(); } else tap = ev.timeStamp; }
    };
    row.addEventListener('pointermove', move); row.addEventListener('pointerup', end); row.addEventListener('pointercancel', end);
  });
  paint(); return row;
}

export function slider(ed, [key, label, min, max, step, sub], hooks = {}) {
  return range({
    label, min, max, step, sub, value: ed.s[key], start: defaults()[key], track: TRACK[key], begin: hooks.begin,
    live: (v) => { ed.s[key] = v; hooks.live?.(); ed.redraw(); }, done: () => { ed.commit(); hooks.done?.(); },
  });
}

const pill = (name, label, on, run) => h('button', { type: 'button', class: 'pill' + (on ? ' on' : ''), 'aria-pressed': String(!!on), onclick: run }, icon(name), label);
const set = (ed, x) => { Object.assign(ed.s, x); ed.commit(); ed.render(); ed.redraw(); };
export const lightTools = (ed) => h('div', { class: 'pills' }, pill('curve', 'Curve', !same(ed.s.curve, defaults().curve), () => ed.openSub('curve')));

/** Top of the Color panel: Profile, B&W, Grading, Mix, and White Balance with the picker. */
export function colorTools(ed) {
  const s = ed.s, d = defaults(), mono = s.profile.startsWith('mono'), changed = (...keys) => keys.some((k) => !same(s[k], d[k]));
  const wb = WHITES.find(([, t, i]) => s.temp === t && s.tint === i)?.[0] || 'Custom';
  return [
    h('div', { class: 'pills' },
      pill('profile', 'Profile', s.profile !== 'color' && !mono, () => ed.openSub('profile')), pill('bw', 'B&W', mono, () => set(ed, { profile: mono ? 'color' : 'mono', profileAmount: 100 })),
      pill('grade', 'Grading', changed('gradeShadowSat', 'gradeShadowLum', 'gradeHighSat', 'gradeHighLum'), () => ed.openSub('grade')), pill('mix', 'Mix', changed('mixHue', 'mixSat', 'mixLum'), () => ed.openSub('mix'))),
    h('div', { class: 'wb' }, h('span', {}, 'White balance'), h('button', { type: 'button', class: 'drop', onclick: () => menu('White balance', [{ icon: 'auto', name: 'Auto', run: () => set(ed, ed.autoWhite()) }, ...WHITES.map(([name, temp, tint]) => ({ icon: name === wb ? 'check' : 'light', name, run: () => set(ed, { temp, tint }) }))]) }, wb, icon('down')),
      iconButton('picker', 'Pick a spot that should be grey or white', () => ed.pick('white'), { class: 'icon' + (ed.picking === 'white' ? ' lit' : '') })),
  ];
}
export const profilePanel = (ed) => [
  h('div', { class: 'chips flat wrap' }, Object.entries(PROFILES).map(([id, p]) => chip(p.name, ed.s.profile === id, () => set(ed, { profile: id, profileAmount: 100 })))),
  ed.s.profile !== 'color' && range({ label: 'Amount', min: 0, max: 200, step: 1, value: ed.s.profileAmount, start: 100, live: (v) => { ed.s.profileAmount = v; ed.redraw(); }, done: () => ed.commit() })];

/** Follows one finger or the mouse until it is lifted. */
function drag(el, e, move, up) {
  el.setPointerCapture(e.pointerId);
  const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); up(); };
  el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}

/** Light Curve: tap to add a point and drag it. Drag it off the box or double-tap to remove it. */
export function curveEditor(ed, head = true) {
  const NS = 'http://www.w3.org/2000/svg', el = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const svg = el('svg', { viewBox: '-6 -6 267 267', class: 'curve', role: 'img', 'aria-label': 'Light Curve. Left is dark, right is bright.' });
  for (const n of [0, 1, 2, 3, 4]) svg.append(el('path', { d: `M${n * 63.75} 0V255M0 ${n * 63.75}H255`, stroke: '#2e2e2e' }));
  svg.append(el('path', { d: 'M0 255L255 0', stroke: '#3d3d3d' }));
  const line = el('path', { fill: 'none', stroke: '#fff', 'stroke-width': 1.6 }), dots = el('g', {}); svg.append(line, dots);
  const paint = (hot = -1) => {
    const t = curveTable(ed.s.curve); let d = '';
    for (let i = 0; i < 256; i += 3) d += (i ? 'L' : 'M') + i + ' ' + (255 - t[i] * 255).toFixed(1);
    line.setAttribute('d', d);
    dots.replaceChildren(...ed.s.curve.map(([x, y], i) => el('circle', { cx: x, cy: 255 - y, r: i === hot ? 7 : 5, fill: i === hot ? '#2f8dff' : '#fff' })));
  };
  let tap = 0, tapped = -1;
  svg.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), at = (ev) => [(ev.clientX - r.left) / r.width * 267 - 6, 261 - (ev.clientY - r.top) / r.height * 267], [x, y] = at(e);
    let c = ed.s.curve.map((p) => [...p]), i = c.findIndex((p) => Math.hypot(p[0] - x, p[1] - y) < 20);
    if (i >= 0 && i === tapped && e.timeStamp - tap < 330) { // double tap removes a point
      if (i > 0 && i < c.length - 1) c.splice(i, 1); else c[i] = i ? [255, 255] : [0, 0];
      ed.s.curve = c; tapped = -1; paint(); ed.redraw(); ed.commit(); return;
    }
    if (i < 0) {
      if (c.length >= 12) return;
      const t = curveTable(c); i = c.findIndex((p) => p[0] > x); if (i < 1) i = i === 0 ? 1 : c.length - 1;
      if (c[i][0] - c[i - 1][0] < 9) return;
      const px = Math.round(Math.max(c[i - 1][0] + 4, Math.min(c[i][0] - 4, x))); c.splice(i, 0, [px, Math.round(t[px] * 255)]);
    }
    tap = e.timeStamp; tapped = i; const base = c, inner = i > 0 && i < c.length - 1; ed.s.curve = c; paint(i);
    drag(svg, e, (ev) => {
      const [nx, ny] = at(ev), gone = inner && (nx < -30 || nx > 285 || ny < -30 || ny > 285); c = base.map((p) => [...p]);
      const lo = i ? c[i - 1][0] + 4 : 0, hi = i < c.length - 1 ? c[i + 1][0] - 4 : 255;
      if (gone) c.splice(i, 1); else c[i] = [Math.round(Math.max(lo, Math.min(hi, nx))), Math.round(Math.max(0, Math.min(255, ny)))];
      ed.s.curve = c; paint(gone ? -1 : i); ed.redraw();
    }, () => { paint(); ed.redraw(); ed.commit(); });
  });
  paint();
  const reset = () => { ed.s.curve = [[0, 0], [255, 255]]; paint(); ed.redraw(); ed.commit(); };
  if (!head) return svg;
  return [h('div', { class: 'head' }, 'Light Curve', h('button', { type: 'button', class: 'textbtn', onclick: reset }, 'Reset')), svg];
}

const SHOW = ['#e5484d', '#f08c3a', '#e8cf3f', '#4cb050', '#3fc1c1', '#3f7be8', '#8a56dc', '#d14fb8'];
export function mixer(ed) {
  const i = ed.mixColor, c = SHOW[i], prev = SHOW[(i + 7) % 8], next = SHOW[(i + 1) % 8];
  const row = (key, label, track) => range({
    label, min: -100, max: 100, step: 1, value: ed.s[key][i], start: 0, track,
    live: (v) => { ed.s[key] = ed.s[key].map((x, n) => (n === i ? v : x)); ed.redraw(); }, done: () => ed.commit(),
  });
  return [
    h('div', { class: 'dots' }, SHOW.map((col, n) => h('button', { type: 'button', class: n === i ? 'on' : '', 'aria-label': COLORS[n], 'aria-pressed': String(n === i), title: COLORS[n], style: { '--c': col }, onclick: () => { ed.mixColor = n; ed.render(); } }))),
    row('mixHue', COLORS[i] + ' Hue', `linear-gradient(90deg,${prev},${c},${next})`), row('mixSat', 'Saturation', `linear-gradient(90deg,#777,${c})`), row('mixLum', 'Luminance', `linear-gradient(90deg,#111,${c},#eee)`)];
}

export function grading(ed) {
  const wheel = (name, H, S, L) => {
    const dot = h('i'), w = h('div', { class: 'wheel', role: 'slider', tabIndex: 0, 'aria-label': name + ' color' }, dot);
    const paint = () => {
      const a = ed.s[H] * Math.PI / 180, r = ed.s[S] / 2; dot.style.left = 50 + Math.cos(a) * r + '%'; dot.style.top = 50 + Math.sin(a) * r + '%';
      w.setAttribute('aria-valuenow', Math.round(ed.s[S])); w.setAttribute('aria-valuetext', `hue ${Math.round(ed.s[H])}, saturation ${Math.round(ed.s[S])}`);
    };
    const put = (e) => {
      const r = w.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1, d = Math.min(1, Math.hypot(x, y));
      ed.s[S] = d < 0.05 ? 0 : Math.round(d * 100); if (d >= 0.05) ed.s[H] = Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360);
      paint(); ed.redraw();
    };
    let tap = 0;
    w.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    w.addEventListener('pointerdown', (e) => {
      if (e.timeStamp - tap < 330) { ed.s[S] = 0; tap = 0; paint(); ed.redraw(); ed.commit(); return; }
      tap = e.timeStamp; put(e); drag(w, e, put, () => ed.commit());
    });
    w.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key]; if (!k) return;
      e.preventDefault(); ed.s[H] = (ed.s[H] + k[0] + 360) % 360; ed.s[S] = Math.max(0, Math.min(100, ed.s[S] + k[1])); paint(); ed.redraw(); ed.commit();
    });
    paint();
    return h('div', {}, h('h3', {}, name), w, range({ label: 'Luminance', min: -100, max: 100, step: 1, value: ed.s[L], start: 0, live: (v) => { ed.s[L] = v; ed.redraw(); }, done: () => ed.commit() }));
  };
  return h('div', { class: 'wheels' }, wheel('Shadows', 'gradeShadowHue', 'gradeShadowSat', 'gradeShadowLum'), wheel('Highlights', 'gradeHighHue', 'gradeHighSat', 'gradeHighLum'));
}
