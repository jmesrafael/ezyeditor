// Copy settings, create preset, info and rating, versions.
import { GROUPS, defaults, modifiedGroups, pick, clone, same } from '../settings.js';
import { setClipboard, addPreset, savePhoto } from '../app.js';
import { h, sheet, toast, chip, ask, iconButton, size } from './dom.js';

/** Tick list of adjustment groups, with All / Modified / Default / None. */
function groupPicker(s, picked) {
  const changed = modifiedGroups(s), set = new Set(picked), box = h('div');
  const sets = { All: GROUPS.map((g) => g.id), Modified: changed, Default: GROUPS.filter((g) => g.on).map((g) => g.id), None: [] };
  const draw = () => box.replaceChildren(
    h('div', { class: 'chips', style: { padding: '0 0 8px' } }, Object.entries(sets).map(([n, ids]) => chip(n, same([...set].sort(), [...ids].sort()), () => { set.clear(); ids.forEach((i) => set.add(i)); draw(); }))),
    ...GROUPS.map((g) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: set.has(g.id), onchange: (e) => { if (e.target.checked) set.add(g.id); else set.delete(g.id); draw(); } }), g.name, changed.includes(g.id) && h('small', {}, 'changed'))));
  draw(); return { box, get: () => [...set] };
}

export function copySheet(ed) {
  const s = sheet('Copy settings'), p = groupPicker(ed.s, GROUPS.filter((g) => g.on).map((g) => g.id));
  const copy = () => {
    const ids = p.get(); if (!ids.length) return toast('Choose at least one group');
    setClipboard(pick(ed.s, ids)); s.close(); toast('Copied. Open another photo, or select several and tap Paste edits.', 3500);
  };
  s.body.append(p.box, h('div', { class: 'actions' }, h('button', { class: 'primary', type: 'button', onclick: copy }, 'Copy')));
}

export function presetSheet(ed) {
  const s = sheet('Create preset'), name = h('input', { type: 'text', maxLength: 60, placeholder: 'My preset', 'aria-label': 'Preset name' });
  const p = groupPicker(ed.s, modifiedGroups(ed.s).filter((i) => GROUPS.find((g) => g.id === i).on));
  const save = async () => {
    const ids = p.get(); if (!ids.length) return toast('Choose at least one group');
    await addPreset(name.value.trim() || 'My preset', pick(ed.s, ids)); s.close(); ed.presetGroup = 'Yours'; ed.mode = 'presets'; ed.render(); ed.redraw(); toast('Preset saved');
  };
  s.body.append(h('div', { class: 'field' }, h('span', {}, 'Name'), name), p.box, h('p', { class: 'note' }, 'Tip: leave out Light to use the preset on photos with different brightness.'),
    h('div', { class: 'actions' }, h('button', { class: 'primary', type: 'button', onclick: save }, 'Save preset')));
  name.focus();
}

export function stars(p, onpick) {
  const box = h('div', { class: 'stars' });
  const draw = () => box.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', class: n <= p.rating ? 'on' : '', 'aria-label': `${n} star${n > 1 ? 's' : ''}`, onclick: () => { p.rating = p.rating === n ? 0 : n; draw(); onpick(p.rating); } }, '★')));
  draw(); return box;
}

export function infoSheet(ed) {
  const p = ed.photo, s = sheet('Info and rating'), row = (a, b) => h('div', { class: 'check' }, a, h('small', {}, b));
  const rename = async () => { s.close(); const n = await ask('Rename photo', p.name); if (n) { p.name = n; await savePhoto(p); ed.title.textContent = n; } };
  s.body.append(stars(p, () => savePhoto(p)), row('Name', p.name), row('Size', `${p.w} × ${p.h} px`), row('File', size(p.bytes || 0)), row('Album', p.album || 'None'), row('Added', new Date(p.added).toLocaleString()),
    h('div', { class: 'actions' }, h('button', { class: 'plain', type: 'button', onclick: rename }, 'Rename')));
}

export async function versionsSheet(ed, create = false) {
  const p = ed.photo;
  const add = async () => {
    const n = await ask('Create version', `Version ${p.versions.length + 1}`, 'Name', 'Create'); if (!n) return;
    p.versions.unshift({ name: n, at: Date.now(), settings: clone(ed.s) }); await savePhoto(p); toast('Version saved');
  };
  if (create) return add();
  const s = sheet('Versions');
  const row = (n, note, st, version) => h('div', { class: 'check' },
    h('button', { type: 'button', style: { flex: '1', 'text-align': 'left', 'min-height': '44px' }, onclick: () => { ed.replace(st); s.close(); toast(n + ' applied'); } }, n, h('div', { class: 'note', style: { margin: '0' } }, note)),
    same(st, ed.s) && h('small', {}, 'now'),
    version && iconButton('pencil', 'Rename ' + n, async () => { s.close(); const v = await ask('Rename version', version.name); if (v) { version.name = v; await savePhoto(p); } versionsSheet(ed); }),
    version && iconButton('trash', 'Delete ' + n, async () => { p.versions = p.versions.filter((v) => v !== version); await savePhoto(p); s.close(); versionsSheet(ed); }));
  s.body.append(...p.versions.map((v) => row(v.name, new Date(v.at).toLocaleString(), v.settings, v)), row('Original', 'The photo without edits', defaults()),
    h('div', { class: 'actions' }, h('button', { class: 'primary', type: 'button', onclick: async () => { s.close(); await add(); } }, 'Create version')));
}
