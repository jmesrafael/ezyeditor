// Presets panel: starter looks, your own presets, favorites, amount.
import { app, addPresetFile, removePreset, updatePreset, saveFavorites, makeDng, deliver, fileOf, toBlob } from '../app.js';
import { merge, scaled, clone, defaults } from '../settings.js';
import { LOOKS } from './looks.js';
import { h, chip, toast, menu, ask, confirmSheet } from './dom.js';
import { range } from './panels.js';
import { presetSheet } from './sheets.js';

const FRAMING = ['angle', 'aspect', 'rot90', 'crop', 'geoVertical', 'geoHorizontal', 'geoRotate', 'geoScale', 'geoAspect', 'geoX', 'geoY'];
const withoutCrop = ({ crop, aspect, rot90, angle, ...rest }) => rest;

/** Simple advice from the photo's brightness and colour. */
function recommend(ed) {
  const plain = { ...defaults(), crop: ed.s.crop, rot90: ed.s.rot90, aspect: ed.s.aspect }, t = ed.engine.pixels(plain, 64, 64).data, n = t.length / 4;
  let light = 0, color = 0, green = 0, skin = 0;
  for (let i = 0; i < t.length; i += 4) {
    const r = t[i], g = t[i + 1], b = t[i + 2], span = Math.max(r, g, b) - Math.min(r, g, b);
    light += r * 0.21 + g * 0.72 + b * 0.07; color += span;
    if (g > r && g > b && span > 20) green++;
    if (r > 95 && g > 40 && b > 20 && r > g && g > b && r - b > 25 && r - b < 130) skin++;
  }
  light /= n; color /= n; const names = [];
  if (skin / n > 0.22) names.push('Soft Skin', 'Golden Hour');
  if (green / n > 0.2) names.push('Landscape', 'Moody Green');
  if (light < 75) names.push('Bright', 'Night City'); else if (light > 165) names.push('Punch', 'Warm Film');
  if (color < 26) names.push('Punch', 'Classic B&W');
  names.push('Clean', 'Teal Orange', 'Faded');
  return [...new Set(names)].slice(0, 5).map((x) => LOOKS.find((p) => p.name === x));
}

/** A preset that changes the framing must keep the crop on the photo. */
function put(ed, s) {
  const moved = FRAMING.some((k) => JSON.stringify(s[k]) !== JSON.stringify(ed.s[k])); ed.s = clone(s);
  if (moved) ed.recrop(s.crop); return ed.s;
}

export function presetPanel(ed) {
  const groups = ['Recommended', 'Favorites', 'Yours', ...new Set(LOOKS.map((l) => l.group))], group = ed.presetGroup ??= 'Recommended', every = [...app.presets, ...LOOKS];
  if (ed.recommendedFor !== ed.photo.id) { ed.recommendedFor = ed.photo.id; ed.recommended = recommend(ed); }
  const list = group === 'Recommended' ? ed.recommended : group === 'Favorites' ? every.filter((p) => app.favorites.has(p.id)) : group === 'Yours' ? app.presets : LOOKS.filter((p) => p.group === group);
  const base = ed.applied?.base || ed.s, active = ed.applied && every.find((p) => p.id === ed.applied.id);
  const use = (p) => {
    const start = ed.applied ? ed.applied.base : clone(ed.s);
    if (ed.applied?.id === p.id) { ed.applied = null; ed.replace(start); return; } // tapping again takes it off
    ed.applied = { id: p.id, base: start, amount: 100 }; ed.replace(put(ed, merge(start, p.settings)), 'preset');
  };
  const cards = list.map((p) => {
    const on = ed.applied?.id === p.id, pic = h('div', { class: 'pic' });
    const card = h('div', { class: 'look' + (on ? ' on' : '') },
      h('button', { type: 'button', 'aria-pressed': String(on), onclick: () => use(p) }, pic, h('span', {}, (app.favorites.has(p.id) ? '★ ' : '') + p.name)),
      h('button', { type: 'button', class: 'dots3', 'aria-label': 'Options for ' + p.name, onclick: () => options(ed, p) }, '•••'));
    return Object.assign(card, { pic, preset: p });
  });
  thumbs(ed, cards, base);
  const file = h('input', { type: 'file', hidden: true, multiple: true, onchange: () => bring(ed, file) });
  return [
    h('div', { class: 'chips', style: { padding: '2px 0 8px' } }, groups.map((x) => chip(x, x === group, () => { ed.presetGroup = x; ed.render(); }))),
    active && range({ label: 'Amount', min: 0, max: 200, step: 1, value: ed.applied.amount, start: 100, live: (v) => { ed.applied.amount = v; put(ed, merge(ed.applied.base, scaled(active.settings, v))); ed.redraw(); }, done: () => ed.commit('preset') }),
    cards.length ? h('div', { class: 'looks' }, cards) : h('p', { class: 'note' }, group === 'Yours' ? 'Save your current edit as a preset, or import a .dng or .xmp file from Lightroom.' : 'Open ••• on a preset and choose Add to favorites.'),
    h('div', { class: 'inline' }, h('button', { type: 'button', class: 'plain', onclick: () => presetSheet(ed) }, 'Create preset'), h('button', { type: 'button', class: 'plain', onclick: () => file.click() }, 'Import'), file)];
}

async function bring(ed, input) {
  const files = [...input.files]; let ok = 0; input.value = '';
  for (const f of files) { try { if (await addPresetFile(f)) ok++; } catch (e) { console.warn(f.name, e); } }
  if (ok) ed.presetGroup = 'Yours'; ed.render();
  toast(ok ? `${ok} preset${ok > 1 ? 's' : ''} imported` : 'No edit settings were found in this file', 3000);
}

/** Small previews of this photo with each preset, made one at a time so the screen stays smooth. */
async function thumbs(ed, cards, base) {
  const run = ed.thumbRun = {}, key = ed.photo.id + JSON.stringify(base); ed.looks ??= new Map();
  if (ed.looksKey !== key) { ed.looksKey = key; ed.looks.forEach((u) => URL.revokeObjectURL(u)); ed.looks.clear(); }
  for (const c of cards) {
    let u = ed.looks.get(c.preset.id);
    if (!u) {
      await new Promise((r) => setTimeout(r, 0));
      if (ed.thumbRun !== run || !ed.ready) return;
      const blob = await toBlob(ed.engine.thumb(merge(base, withoutCrop(c.preset.settings)), 200));
      if (ed.thumbRun !== run) return;
      u = URL.createObjectURL(blob); ed.looks.set(c.preset.id, u); ed.redraw();
    }
    c.pic.style.backgroundImage = `url(${u})`;
  }
}

function options(ed, p) {
  const fav = app.favorites.has(p.id);
  menu(p.name, [
    { icon: 'star', name: fav ? 'Remove from favorites' : 'Add to favorites', run: () => { if (fav) app.favorites.delete(p.id); else app.favorites.add(p.id); saveFavorites(); ed.render(); } },
    { icon: 'save', name: 'Export as DNG image', run: () => exportPreset(ed, p, 'dng') },
    { icon: 'save', name: 'Export as Lightroom preset (.xmp)', run: () => exportPreset(ed, p, 'xmp') },
    !p.builtIn && { icon: 'pencil', name: 'Rename', run: async () => { const n = await ask('Rename preset', p.name); if (n) { p.name = n; await updatePreset(p); ed.render(); } } },
    !p.builtIn && { icon: 'trash', name: 'Delete', danger: true, run: async () => { if (await confirmSheet('Delete preset?', `"${p.name}" will be removed from this device.`, 'Delete')) { await removePreset(p); ed.applied = null; ed.render(); } } },
  ]);
}

async function exportPreset(ed, p, type) {
  try {
    toast('Making the file…', 20000); let blob;
    if (type === 'xmp') {
      const { settingsToXmp } = await import('../presets/xmp.js'); blob = new Blob([settingsToXmp(p.settings, { name: p.name })]);
    } else {
      blob = await makeDng({ name: p.name }, ed.bitmap, ed.engine, { long: 1600, settings: merge(defaults(), withoutCrop(p.settings)) }); ed.redraw();
    }
    await deliver([fileOf(blob, p.name, type)]); toast('Preset exported');
  } catch (e) { if (e.name !== 'AbortError') { console.error(e); toast('Export failed: ' + e.message, 4000); } }
}
