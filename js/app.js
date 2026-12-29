// Shared state and the jobs every screen uses: photos, clipboard, presets.
import { Engine } from './engine/engine.js';
import { cropForAspect, fitCrop } from './engine/geometry.js';
import { defaults, merge, same, clone } from './settings.js';
import { rastersFor, turnMasks } from './masks.js';
import * as db from './store/db.js';

export const app = { photos: [], presets: [], favorites: new Set(), clipboard: null, screens: {} };

export async function start() {
  const [photos, presets, fav] = await Promise.all([db.all('photos'), db.all('presets'), db.get('meta', 'favorites')]);
  app.photos = photos.sort((a, b) => b.added - a.added); app.presets = presets.sort((a, b) => b.added - a.added); app.favorites = new Set(fav || []);
  for (const p of app.photos) p.settings = merge(defaults(), p.settings);
  try { app.clipboard = JSON.parse(localStorage.getItem('ezy-clip')); } catch { /* no saved clipboard */ }
}
export const isEdited = (p) => !same(p.settings, defaults());
export const savePhoto = (p) => db.put('photos', { ...p, url: undefined });
export function setClipboard(partial) { app.clipboard = partial; try { localStorage.setItem('ezy-clip', JSON.stringify(partial)); } catch { /* private mode */ } }
export const saveFavorites = () => db.put('meta', [...app.favorites], 'favorites');

const LIMIT = 8192;
/** Reads a photo upright and in sRGB. long = optional smaller size. */
export async function decode(blob, long = LIMIT) {
  const opt = { imageOrientation: 'from-image', premultiplyAlpha: 'none' };
  let b = await createImageBitmap(blob, opt);
  const m = Math.max(b.width, b.height);
  if (m > long) { const k = long / m, w = Math.round(b.width * k), ht = Math.round(b.height * k); const s = await createImageBitmap(b, { resizeWidth: w, resizeHeight: ht, resizeQuality: 'high' }); b.close(); b = s; }
  return b;
}
/** RGBA pixels of a photo, after quarter turns. */
export function rawPixels(bitmap, rot90 = 0, long = 0) {
  const k = long ? Math.min(1, long / Math.max(bitmap.width, bitmap.height)) : 1, w = Math.round(bitmap.width * k), hh = Math.round(bitmap.height * k);
  const [W, H] = rot90 & 1 ? [hh, w] : [w, hh], c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' }); x.imageSmoothingQuality = 'high';
  x.translate(W / 2, H / 2); x.rotate(rot90 * Math.PI / 2); x.drawImage(bitmap, -w / 2, -hh / 2, w, hh);
  return x.getImageData(0, 0, W, H);
}
export function toBlob(img, type = 'image/jpeg', q = 0.85) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length), img.width, img.height), 0, 0);
  return new Promise((ok) => c.toBlob(ok, type, q));
}

let back;
/** A second engine for work in the background: thumbnails and saving many photos. */
export const background = () => back && !back.lost ? back : (back = new Engine());
let queue = Promise.resolve();
/** Runs background jobs one after the other, so they never share the engine. */
export const inTurn = (job) => { const r = queue.then(job, job); queue = r.catch(() => {}); return r; };

const making = new Map(); // so the editor and the thumbnail never ask for the same picture twice
async function makeRaster(id, key, part, bitmap, onprogress) {
  const ai = await import('./ai/ai.js'), say = (x) => onprogress?.(key, x); say({ stage: 'run' });
  const r = key === 'subject' ? await ai.subjectMask(bitmap, say) : key === 'sky' ? await ai.skyMask(bitmap, say) : key === 'depth' ? await ai.depthMap(bitmap, say) : await ai.objectMask(bitmap, { box: part.box, points: part.points }, say);
  if (key !== 'depth' && !r.data.some((v) => v > 24)) say({ stage: 'empty' });
  const pic = { data: r.data, width: r.width, height: r.height }; await db.put('files', pic, id + '/' + key); return pic;
}
/** Gets the AI pictures that masks and Lens Blur need: from storage, or made now on this device. */
export async function loadRasters(p, settings, bitmap, engine, { all = false, onprogress, current = () => true } = {}) {
  for (const [key, part] of rastersFor(settings, all)) {
    if (engine.rasters.has(key)) continue;
    const id = p.id + '/' + key; let pic = await db.get('files', id);
    if (!current()) return;
    if (!pic) { if (!making.has(id)) making.set(id, makeRaster(p.id, key, part, bitmap, onprogress).finally(() => making.delete(id))); pic = await making.get(id); }
    if (!current()) return;
    engine.setRaster(key, pic);
  }
}

export const refreshThumb = (p) => inTurn(async () => {
  const blob = await db.get('files', p.id); if (!blob) return;
  const b = await decode(blob, 900), e = background(); e.setImage(b);
  try { await loadRasters(p, p.settings, b, e); } catch (x) { console.warn('AI mask', x); } finally { b.close(); }
  p.thumb = await toBlob(e.thumb(p.settings, 420)); if (p.url) URL.revokeObjectURL(p.url); p.url = null; await savePhoto(p);
});
export const thumbUrl = (p) => p.url ??= p.thumb ? URL.createObjectURL(p.thumb) : '';

/** Puts copied settings on a photo. A copied crop keeps its shape but is refitted. */
export function applyTo(p, partial) {
  const s = merge(p.settings, partial);
  if (partial.crop || partial.angle !== undefined || 'geoVertical' in partial) {
    s.crop = partial.crop && !partial.crop.manual ? cropForAspect(s, p.w, p.h, s.aspect) : fitCrop(s.crop, s, p.w, p.h);
    if (partial.crop?.manual && s.aspect !== 'custom') s.crop = { ...cropForAspect(s, p.w, p.h, s.aspect, partial.crop), manual: true };
  }
  return s;
}
/** Gives each photo its own new settings and refreshes the small pictures. */
export async function setMany(photos, settings, progress) {
  for (const [i, p] of photos.entries()) { progress?.(i, photos.length); p.settings = settings[i]; await refreshThumb(p); }
}
export const pasteToMany = (photos, partial, progress) => setMany(photos, photos.map((p) => applyTo(p, partial)), progress);

const isDng = (f, head) => /\.(dng|tiff?)$/i.test(f.name) || (head[0] === 0x49 && head[1] === 0x49 && head[2] === 42) || (head[0] === 0x4d && head[1] === 0x4d && head[3] === 42);
/** Adds photos. DNG files made here open again as photos; other DNGs become presets. */
export async function addFiles(files, album) {
  const added = [], failed = []; let presets = 0;
  for (const f of files) {
    try {
      const head = new Uint8Array(await f.slice(0, 16).arrayBuffer()); let blob = f, settings = defaults();
      if (/\.(xmp|lrtemplate)$/i.test(f.name)) { if (await addPresetFile(f)) presets++; else failed.push(f.name); continue; }
      if (isDng(f, head)) {
        const { readDng } = await import('./presets/dng.js'), d = readDng(new Uint8Array(await f.arrayBuffer())), px = d?.pixels?.();
        if (!px) { if (await addPresetFile(f)) presets++; else failed.push(f.name); continue; }
        blob = await toBlob({ data: px, width: d.width, height: d.height }, 'image/png'); if (d.settings) settings = merge(settings, d.settings);
      }
      const b = await decode(blob), p = { id: db.newId(), name: f.name.replace(/\.[^.]+$/, ''), added: Date.now(), rating: 0, album: album || '', settings, versions: [], w: b.width, h: b.height, bytes: f.size };
      b.close(); await db.put('files', blob instanceof File ? new Blob([await blob.arrayBuffer()], { type: blob.type }) : blob, p.id);
      await refreshThumb(p); app.photos.unshift(p); added.push(p);
    } catch (e) { console.warn(f.name, e); failed.push(f.name); }
  }
  if (added.length) db.keep();
  return { added, failed, presets };
}
export async function removePhotos(list) {
  for (const p of list) { await db.del('photos', p.id); await db.del('files', p.id); await db.delAll('files', p.id + '/'); if (p.url) URL.revokeObjectURL(p.url); }
  app.photos = app.photos.filter((p) => !list.includes(p));
}

export async function addPreset(name, settings, group = 'Yours') {
  const p = { id: db.newId(), name, group, settings, added: Date.now() }; await db.put('presets', p); app.presets.unshift(p); return p;
}
export async function addPresetFile(f) {
  const { importPresetFile } = await import('./presets/import.js'), r = importPresetFile(f.name, new Uint8Array(await f.arrayBuffer()));
  return r?.settings && Object.keys(r.settings).length ? addPreset(r.name || f.name.replace(/\.[^.]+$/, ''), r.settings) : null;
}
export const updatePreset = (p) => db.put('presets', p);
export async function removePreset(p) { await db.del('presets', p.id); app.presets = app.presets.filter((x) => x !== p); app.favorites.delete(p.id); saveFavorites(); }

/** Puts the settings and the photo into one DNG file for Lightroom. */
export async function makeDng(p, bitmap, engine, { long = 0, settings = p.settings } = {}) {
  const { writeDng } = await import('./presets/dng.js');
  const px = rawPixels(bitmap, settings.rot90, long), small = engine.thumb(settings, 1280), jpg = new Uint8Array(await (await toBlob(small, 'image/jpeg', 0.88)).arrayBuffer());
  const s = { ...clone(settings), rot90: 0, masks: clone(turnMasks(settings.masks, settings.rot90, bitmap.width, bitmap.height)) };
  return new Blob([writeDng({ data: px.data, width: px.width, height: px.height, settings: s, name: p.name, previewJpeg: jpg, previewWidth: small.width, previewHeight: small.height })], { type: 'image/x-adobe-dng' });
}

/** Everything (or the chosen photos) in one file, and back again. */
export async function backup(photos = app.photos, progress) {
  const { makeBackup } = await import('./store/backup.js');
  return makeBackup(photos, app.presets, app.favorites, progress);
}
export async function restore(file, progress) {
  const { restoreBackup } = await import('./store/backup.js');
  const r = await restoreBackup(file, { photos: new Set(app.photos.map((p) => p.id)), presets: new Set(app.presets.map((p) => p.id)) }, progress);
  app.photos = [...app.photos, ...r.photos].sort((a, b) => b.added - a.added); app.presets = [...app.presets, ...r.presets].sort((a, b) => b.added - a.added);
  r.favorites.forEach((id) => app.favorites.add(id)); await saveFavorites(); if (r.photos.length) db.keep();
  for (const p of r.photos) if (!p.thumb) await refreshThumb(p);
  return r;
}

const MIME = { jpg: 'image/jpeg', png: 'image/png', dng: 'image/x-adobe-dng', xmp: 'application/rdf+xml', zip: 'application/zip' };
export const fileOf = (blob, name, ext) => new File([blob], name.replace(/[\\/:*?"<>|]+/g, '-') + '.' + ext, { type: MIME[ext] });
export function download(file) { const a = document.createElement('a'), u = URL.createObjectURL(file); a.href = u; a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); }
export const canShare = (files) => { try { return matchMedia('(pointer:coarse)').matches && !!navigator.canShare?.({ files }); } catch { return false; } };
/** Hands files to the user: the phone's share screen, or a download. */
export async function deliver(files, shared = canShare(files)) { if (shared) await navigator.share({ files }); else files.forEach(download); }
export { db };
