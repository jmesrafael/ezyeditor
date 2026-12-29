// Save sheet: JPG, PNG or DNG, social media sizes, small files, preview.
import { db, decode, background, inTurn, loadRasters, makeDng, fileOf, deliver, canShare, toBlob } from '../app.js';
import { TEMPLATES, planSize } from '../save/fit.js';
import { h, sheet, chip, toast, size } from './dom.js';

let worker, n = 0; const waiting = new Map();
/** Resizing and compression run in the background so the screen stays responsive. */
function encode(img, plan, options) {
  if (!worker) {
    worker = new Worker(new URL('../save/worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w?.no(new Error(data.error)); else w?.ok(data); };
    worker.onerror = (e) => { waiting.forEach((w) => w.no(new Error(e.message || 'Saving failed'))); waiting.clear(); worker = null; };
  }
  return new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); worker.postMessage({ id, img, plan, options }); });
}

const choice = { format: 'jpg', size: 'original', long: 2048, fit: 'fill', smart: true };
try { Object.assign(choice, JSON.parse(localStorage.getItem('ezy-save') || '{}')); } catch { /* first start or private mode */ }

/** Finished JPG or PNG from full-size pixels. */
async function finish(px, name) {
  const r = await encode(px, planSize(px.width, px.height, choice), { format: choice.format, smart: choice.smart, quality: 95 });
  return { ...r, file: fileOf(new Blob([r.bytes], { type: r.type }), name, choice.format) };
}
const dngLong = () => (choice.size === 'custom' ? choice.long : 0);

/** photos: one or many. ed: the open editor when saving the photo on screen. */
export function saveSheet(photos, ed) {
  let closed = false, timer, url, px, result, run = 0, busy = false;
  const one = !!ed, s = sheet(one ? 'Save' : `Save ${photos.length} photo${photos.length > 1 ? 's' : ''}`, {
    onclose: () => { closed = true; clearTimeout(timer); if (url) URL.revokeObjectURL(url); if (one) { ed.engine.trim(); ed.redraw(); } },
  });
  const view = h('div', { class: 'preview' }), facts = h('div', { class: 'facts' }), opts = h('div');
  const go = h('button', { class: 'primary', type: 'button', onclick: () => save(false) }, 'Save'), share = h('button', { class: 'plain', type: 'button', onclick: () => save(true) }, 'Share');
  const set = (k, v) => { choice[k] = v; try { localStorage.setItem('ezy-save', JSON.stringify(choice)); } catch { /* private mode */ } draw(); refresh(); };
  const field = (name, ...kids) => h('div', { class: 'field' }, h('span', {}, name), kids);
  const pick = (key, list) => h('div', { class: 'opts' }, list.map(([v, name, note, on]) => chip(name, on ?? choice[key] === v, () => set(key, v), note)));

  function draw() {
    const t = TEMPLATES.find((x) => x.id === choice.size), dng = choice.format === 'dng';
    const other = t?.w && (!px || Math.abs(px.width / px.height - t.w / t.h) > 0.004);
    const sizes = [['original', 'Original', '', choice.size === 'original' || (dng && !!t)], ['custom', 'Custom'], ...(dng ? [] : TEMPLATES.map((x) => [x.id, x.name, x.w ? `${x.w} × ${x.h}` : `${x.long} px long side`]))];
    opts.replaceChildren(...[
      field('File type', pick('format', [['jpg', 'JPG', 'smallest'], ['png', 'PNG', 'no loss'], ['dng', 'DNG', 'photo + settings']])),
      field('Size', pick('size', sizes)),
      choice.size === 'custom' && field('Long side in pixels', h('input', { type: 'number', min: 16, max: 8192, value: choice.long, 'aria-label': 'Long side in pixels', onchange: (e) => set('long', Math.max(16, Math.min(8192, Math.round(+e.target.value) || 2048))) })),
      !dng && other && field('If the photo has another shape', pick('fit', [['fill', 'Fill', 'crops the photo'], ['fit', 'Fit', 'blurred background']])),
      !dng && field('Compression', pick('smart', [[true, 'Smart', 'small, looks the same'], [false, 'Off', choice.format === 'png' ? 'faster, bigger file' : 'quality 95']])),
      h('p', { class: 'note' }, dng ? 'The DNG keeps your original photo and stores the edit as settings. Open it in Lightroom to copy the settings or make a preset.' : 'Always saved in sRGB. Camera and location data are left out.'),
    ].filter(Boolean));
  }
  const spin = (text) => view.replaceChildren(h('div', { style: { display: 'grid', 'place-items': 'center', gap: '10px' } }, h('div', { class: 'busy' }), h('span', { class: 'note' }, text)));
  function refresh() {
    if (!one) return;
    clearTimeout(timer); run++; result = null; go.disabled = share.disabled = true;
    spin(choice.format === 'dng' ? 'Making the DNG…' : choice.smart ? 'Finding the smallest file that looks the same…' : 'Preparing…');
    timer = setTimeout(make, 160);
  }
  async function make() {
    const id = run;
    try {
      let r; await ed.needs(); if (closed || id !== run) return;
      if (choice.format === 'dng') {
        const blob = await makeDng(ed.photo, ed.bitmap, ed.engine, { long: dngLong(), settings: ed.s }), W = ed.bitmap.width, H = ed.bitmap.height, k = dngLong() ? Math.min(1, dngLong() / Math.max(W, H)) : 1;
        const [w, ht] = [Math.round(W * k), Math.round(H * k)]; r = { file: fileOf(blob, ed.photo.name, 'dng'), width: ed.s.rot90 & 1 ? ht : w, height: ed.s.rot90 & 1 ? w : ht };
      } else {
        if (!px) { px = ed.engine.full(ed.s); draw(); }
        r = await finish(px, ed.photo.name);
      }
      if (closed || id !== run) return;
      const shown = choice.format === 'dng' ? await toBlob(ed.engine.thumb(ed.s, 900)) : r.file; if (closed || id !== run) return;
      if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(shown); result = r;
      view.replaceChildren(h('img', { src: url, alt: 'Preview of the saved photo' }));
      const fact = (a, b) => h('div', {}, h('span', {}, a), h('b', {}, b));
      facts.replaceChildren(fact('Before', size(ed.photo.bytes || 0)), fact('After', size(r.file.size)), fact('Size', `${r.width} × ${r.height}`));
      go.disabled = share.disabled = false; share.hidden = !canShare([r.file]);
    } catch (e) { if (closed || id !== run) return; console.error(e); view.replaceChildren(h('p', { class: 'note' }, 'This photo could not be prepared: ' + e.message)); }
  }
  /** One photo of many, with its own edit. */
  async function render(p) {
    const e = background(), b = await decode(await db.get('files', p.id), Math.min(8192, e.maxTex)); e.setImage(b);
    try {
      await loadRasters(p, p.settings, b, e);
      if (choice.format === 'dng') return fileOf(await makeDng(p, b, e, { long: dngLong() }), p.name, 'dng');
      return (await finish(e.full(p.settings), p.name)).file;
    } finally { b.close(); e.trim(); }
  }
  async function save(shared) {
    if (busy) return; busy = true; go.disabled = share.disabled = true;
    try {
      const files = one ? [result.file] : [];
      if (!one) for (const [i, p] of photos.entries()) {
        if (closed) return; spin(`Photo ${i + 1} of ${photos.length}`); files.push(await inTurn(() => render(p)));
        if (!shared) { await deliver([files.pop()], false); await new Promise((r) => setTimeout(r, 350)); }
      }
      if (files.length) await deliver(files, shared);
      toast(shared ? 'Done' : one ? 'Saved to your downloads' : `${photos.length} photos saved`); s.close();
    } catch (e) {
      if (e.name !== 'AbortError') { console.error(e); toast('Saving failed: ' + e.message, 4000); }
      if (!one) view.replaceChildren();
    } finally { busy = false; go.disabled = share.disabled = false; }
  }
  share.hidden = one || !canShare([new File(['x'], 'a.jpg', { type: 'image/jpeg' })]); draw();
  if (!one) { view.style.height = '90px'; view.append(h('span', { class: 'note' }, 'Every photo is saved with its own edit.')); }
  s.body.append(...[view, one && facts, opts, h('div', { class: 'actions' }, share, go)].filter(Boolean)); refresh();
}
