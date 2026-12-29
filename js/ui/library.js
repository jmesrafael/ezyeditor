// Photo library: add, choose, paste edits to many, albums, ratings.
import { app, addFiles, removePhotos, thumbUrl, isEdited, pasteToMany, setMany, savePhoto, backup, restore, deliver, fileOf } from '../app.js';
import { clone, defaults } from '../settings.js';
import { outputSize } from '../engine/geometry.js';
import { h, icon, iconButton, tool, toast, menu, sheet, ask, confirmSheet, size } from './dom.js';
import { stars } from './sheets.js';
import { saveSheet } from './save.js';

const TITLES = { All: 'All photos', Edited: 'Edited', Rated: 'Rated' };
const SORTS = {
  new: ['Newest first', (a, b) => b.added - a.added], old: ['Oldest first', (a, b) => a.added - b.added],
  name: ['Name', (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })], rating: ['Rating', (a, b) => b.rating - a.rating || b.added - a.added],
};
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export class Library {
  constructor(root) {
    Object.assign(this, { root, filter: 'All', sort: 'new', sel: new Set(), selecting: false });
    try { const s = localStorage.getItem('ezy-sort'); if (SORTS[s]) this.sort = s; } catch { /* private mode */ }
    this.camera = h('input', { type: 'file', hidden: true, accept: 'image/*', capture: 'environment', onchange: () => { const f = [...this.camera.files]; this.camera.value = ''; this.add(f); } });
    this.input = h('input', { type: 'file', multiple: true, hidden: true, accept: 'image/*', onchange: () => { const f = [...this.input.files]; this.input.value = ''; this.add(f); } });
    addEventListener('dragover', (e) => e.preventDefault());
    addEventListener('drop', (e) => { e.preventDefault(); if (!root.hidden) this.add([...e.dataTransfer.files]); });
    addEventListener('paste', (e) => { if (!root.hidden && e.clipboardData?.files.length) this.add([...e.clipboardData.files]); });
  }
  /** Backup file: photos, edits, versions, albums and presets. */
  async backup(list) {
    try {
      const blob = await backup(list, (i, n) => toast(`Backing up: ${i + 1} of ${n}`, 60000));
      const place = await deliver([fileOf(blob, `ezyeditor backup ${new Date().toISOString().slice(0, 10)}`, 'zip')], false); toast(`Backup saved${place ? ` in ${place}` : ''}, ${size(blob.size)}`, 4500);
    } catch (e) { console.error(e); toast('Backup failed: ' + e.message, 6000); }
  }
  async restore(file) {
    try {
      toast('Reading the backup…', 60000); const r = await restore(file, (i, n) => toast(`Restoring: ${i + 1} of ${n}`, 60000)); this.render();
      toast([`${count(r.photos.length, 'photo')} and ${count(r.presets.length, 'preset')} restored`, r.skipped && `${r.skipped} already here`, r.lost && `${r.lost} missing in the file`].filter(Boolean).join(', '), 5000);
    } catch (e) { console.error(e); toast(e.message, 5000); }
  }
  options() {
    const pick = h('input', { type: 'file', accept: '.zip', onchange: () => pick.files[0] && this.restore(pick.files[0]) }), dng = h('input', { type: 'file', multiple: true, accept: '.dng,.xmp,.lrtemplate', onchange: () => this.add([...dng.files]) });
    menu('ezyeditor', [
      { icon: 'presets', name: 'Import DNG or presets', run: () => dng.click() },
      { icon: 'save', name: 'Back up all photos and presets', disabled: !app.photos.length && !app.presets.length, run: () => this.backup() },
      { icon: 'import', name: 'Restore a backup', run: () => pick.click() }]);
  }
  show() { this.root.hidden = false; this.render(); }
  openPhoto(p) { this.root.hidden = true; app.screens.editor.open(p); }
  stop() { this.selecting = false; this.sel.clear(); this.render(); }
  albums() { return [...new Set(app.photos.map((p) => p.album).filter(Boolean))].sort(); }
  chosen() { return app.photos.filter((p) => this.sel.has(p.id)); }
  photos() {
    const f = this.filter;
    return app.photos.filter((p) => (f === 'All' ? true : f === 'Edited' ? isEdited(p) : f === 'Rated' ? p.rating > 0 : p.album === f.slice(6)));
  }

  async add(files) {
    if (!files.length) return;
    toast(files.length > 1 ? `Adding ${files.length} files…` : 'Adding photo…', 60000);
    const { added, failed, presets } = await addFiles(files, this.filter.startsWith('album:') ? this.filter.slice(6) : ''); this.render();
    toast([added.length && `${count(added.length, 'photo')} added`, presets && `${count(presets, 'preset')} added to Yours`, failed.length && `Could not open ${failed.join(', ')}`].filter(Boolean).join('. '), failed.length ? 5000 : 2500);
    if (added.length === 1 && files.length === 1 && !this.root.hidden) this.openPhoto(added[0]);
  }

  back() { if (this.selecting) this.stop(); else if (this.filter !== 'All') { this.filter = 'All'; this.render(); } else return false; return true; }
  view() {
    const go = (f) => ({ icon: this.filter === f ? 'check' : f.startsWith('album:') ? 'album' : { All: 'photoadd', Edited: 'edit', Rated: 'star' }[f], name: TITLES[f] || f.slice(6), run: () => { this.filter = f; this.render(); } });
    menu('Show', [...Object.keys(TITLES), ...this.albums().map((a) => 'album:' + a)].map(go));
  }
  order() { menu('Sort by', Object.entries(SORTS).map(([id, [name]]) => ({ icon: this.sort === id ? 'check' : 'sort', name, run: () => { this.sort = id; try { localStorage.setItem('ezy-sort', id); } catch { /* private mode */ } this.render(); } }))); }
  /** Rows of photos in their own shape, in groups by month like a gallery. */
  groups(list) {
    list = [...list].sort(SORTS[this.sort][1]);
    if (!['new', 'old'].includes(this.sort)) return [h('div', { class: 'rows' }, list.map((p) => this.cell(p)))];
    const months = new Map(); for (const p of list) { const m = new Date(p.added).toLocaleDateString(undefined, { year: 'numeric', month: 'long' }); months.set(m, [...(months.get(m) || []), p]); }
    return [...months].map(([m, photos]) => h('section', {}, h('h2', {}, m, h('span', {}, photos.length)), h('div', { class: 'rows' }, photos.map((p) => this.cell(p)))));
  }

  render() {
    if (this.filter !== 'Edited' && this.filter !== 'Rated' && !this.albums().includes(this.filter.slice(6))) this.filter = 'All';
    const list = this.photos(), n = this.sel.size, any = app.photos.length > 0, old = this.root.querySelector('.grid')?.scrollTop || 0;
    const text = (name, onclick) => h('button', { type: 'button', class: 'textbtn', onclick }, name), choose = () => this.input.click();
    const everyone = () => { const all = list.every((p) => this.sel.has(p.id)); for (const p of list) { if (all) this.sel.delete(p.id); else this.sel.add(p.id); } this.render(); };
    this.root.replaceChildren(...[
      this.selecting ? h('div', { class: 'bar' }, iconButton('close', 'Cancel', () => this.stop()), h('div', { class: 'grow left' }, n ? `${n} selected` : 'Select photos'), text('All', everyone))
        : h('div', { class: 'bar' }, h('div', { class: 'grow brand' }, 'ezy', h('b', {}, 'editor')), any && iconButton('select', 'Select', () => { this.selecting = true; this.render(); }), iconButton('more', 'Backup and restore', () => this.options())),
      any && h('div', { class: 'viewbar' }, h('button', { type: 'button', class: 'view', onclick: () => this.view() }, TITLES[this.filter] || this.filter.slice(6), icon('down')), iconButton('sort', 'Sort', () => this.order())),
      list.length ? h('div', { class: 'grid' }, this.groups(list))
        : h('div', { class: 'empty' }, h('h1', {}, any ? 'Nothing here yet' : 'Edit your first photo'), h('p', {}, any ? 'No photos match this view.' : 'Your photos stay on this device. No internet needed.'), !any && h('button', { type: 'button', class: 'primary', onclick: choose }, 'Choose photos')),
      this.selecting ? h('div', { class: 'selbar' }, this.act('paste', 'Paste edits', () => this.paste(), !n || !app.clipboard), this.act('share', 'Save', () => saveSheet(this.chosen()), !n), this.act('album', 'Album', () => this.album(this.chosen()), !n), this.act('more', 'More', () => this.more(), !n))
        : any && h('div', { class: 'fab' }, h('button', { type: 'button', 'aria-label': 'Add photos', title: 'Add photos', onclick: choose }, icon('photoadd')), h('button', { type: 'button', class: 'cam', 'aria-label': 'Take a photo', title: 'Take a photo', onclick: () => this.camera.click() }, icon('camera'))),
      this.input, this.camera].filter(Boolean));
    const g = this.root.querySelector('.grid'); if (g) g.scrollTop = old;
  }
  act(i, name, run, disabled) { const b = tool(i, name, run); b.disabled = disabled; return b; }
  cell(p) {
    const on = this.sel.has(p.id), toggle = () => { if (on) this.sel.delete(p.id); else this.sel.add(p.id); this.render(); }, [w, ht] = outputSize(p.settings, p.w, p.h), shape = Math.max(0.5, Math.min(2.4, w / ht));
    const hold = () => { this.selecting = true; this.held = true; clearTimeout(this.timer); if (!this.sel.has(p.id)) toggle(); };
    return h('button', { type: 'button', class: 'cell' + (on ? ' sel' : ''), style: { '--r': shape.toFixed(3) }, 'aria-label': p.name + (on ? ', selected' : ''), oncontextmenu: (e) => { e.preventDefault(); if (!this.held) hold(); },
      onpointerdown: (e) => { this.held = false; clearTimeout(this.timer); if (e.pointerType !== 'mouse') this.timer = setTimeout(hold, 420); }, onpointerup: () => clearTimeout(this.timer), onpointercancel: () => clearTimeout(this.timer),
      onclick: () => { if (this.held) { this.held = false; return; } if (this.selecting) toggle(); else this.openPhoto(p); } },
      h('img', { src: thumbUrl(p), alt: '', draggable: false }), p.rating > 0 && h('span', { class: 'mark' }, '★'.repeat(p.rating)),
      isEdited(p) && h('span', { class: 'edited', title: 'Edited' }, icon('edit')), this.selecting && h('span', { class: 'tick' }));
  }

  async paste() {
    const list = this.chosen(); if (!list.length || !app.clipboard) return;
    const before = list.map((p) => clone(p.settings)), step = (i, total) => toast(`Pasting edits: ${i + 1} of ${total}`, 60000);
    await pasteToMany(list, app.clipboard, step); this.stop();
    toast(`Edits pasted to ${count(list.length, 'photo')}`, 7000, 'Undo', async () => { await setMany(list, before); this.render(); toast('Paste undone'); });
  }
  album(list) {
    const put = async (a) => { for (const p of list) { p.album = a; await savePhoto(p); } if (!this.root.hidden) this.stop(); toast(a ? `Moved to ${a}` : 'Removed from album'); };
    menu('Album', [...this.albums().map((a) => ({ icon: 'album', name: a, run: () => put(a) })),
      { icon: 'add', name: 'New album', run: async () => { const n = await ask('New album', '', 'Name', 'Create'); if (n) put(n); } },
      list.some((p) => p.album) && { icon: 'close', name: 'Remove from album', run: () => put('') }]);
  }
  more() {
    const list = this.chosen();
    const rate = () => { const s = sheet('Rate photos'); s.body.append(stars({ rating: 0 }, async (r) => { for (const p of list) { p.rating = r; await savePhoto(p); } s.close(); this.stop(); })); };
    const reset = async () => { if (!await confirmSheet('Reset edits?', `All edits on ${count(list.length, 'photo')} will be cleared.`, 'Reset')) return; await setMany(list, list.map(() => defaults())); this.stop(); toast('Edits cleared'); };
    const remove = async () => { if (!await confirmSheet('Delete photos?', `${count(list.length, 'photo')} will be removed from ezyeditor, with the edits. The files in your gallery or folders are not touched.`, 'Delete')) return; await removePhotos(list); this.stop(); };
    menu(`${list.length} selected`, [{ icon: 'star', name: 'Rate', run: rate }, { icon: 'reset', name: 'Reset edits', run: reset }, { icon: 'import', name: 'Back up', run: () => this.backup(list) }, { icon: 'trash', name: 'Delete from ezyeditor', danger: true, run: remove }]);
  }
}
