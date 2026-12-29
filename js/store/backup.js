// Backup: one ordinary .zip with the original photos, edits, versions, albums and presets.
// Photos are already compressed, so they are stored as they are and read one at a time.
import { sanitize } from '../presets/xmp.js';
import { defaults, merge } from '../settings.js';
import * as db from './db.js';

const TABLE = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
export function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const MAX = 0xfffffff0;

/** files: async or plain list of [name, Blob | Uint8Array | string]. Returns a Blob. */
export async function zip(files) {
  const parts = [], list = [], enc = new TextEncoder(); let at = 0, count = 0;
  for await (const [name, body] of files) {
    const n = enc.encode(name), blob = body instanceof Blob ? body : new Blob([body]), crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const head = (sig, extra) => { const b = new DataView(new ArrayBuffer(extra ? 46 : 30)); let o = 0; const u2 = (v) => { b.setUint16(o, v, true); o += 2; }, u4 = (v) => { b.setUint32(o, v, true); o += 4; };
      u4(sig); if (extra) u2(20); u2(20); u2(0x800); u2(0); u2(0); u2(0x21); u4(crc); u4(blob.size); u4(blob.size); u2(n.length); u2(0); if (extra) { u2(0); u2(0); u2(0); u4(0); u4(at); } return b.buffer; };
    if (at + blob.size > MAX) throw new Error('The library is larger than 4 GB. Please back up fewer photos: select them, then More, Back up.');
    list.push(head(0x02014b50, true), n); parts.push(head(0x04034b50), n, blob); at += 30 + n.length + blob.size; count++;
  }
  const size = list.reduce((a, b) => a + (b.byteLength ?? b.length), 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, count, true); end.setUint16(10, count, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...list, end.buffer], { type: 'application/zip' });
}

/** Reads the list of files in a zip that zip() made (also after unpacking and storing it again). */
export async function unzip(file) {
  const bad = () => new Error('This is not an ezyeditor backup.'), view = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer());
  const from = Math.max(0, file.size - 65557), tail = await view(from, file.size); let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw bad();
  const count = tail.getUint16(e + 10, true), start = tail.getUint32(e + 16, true), dir = await view(start, start + tail.getUint32(e + 12, true)), out = new Map(), dec = new TextDecoder(); let o = 0;
  for (let i = 0; i < count; i++) {
    if (o + 46 > dir.byteLength || dir.getUint32(o, true) !== 0x02014b50) throw bad();
    const method = dir.getUint16(o + 10, true), size = dir.getUint32(o + 24, true), n = dir.getUint16(o + 28, true), at = dir.getUint32(o + 42, true), name = dec.decode(new Uint8Array(dir.buffer, o + 46, n));
    if (method === 0) out.set(name, async () => { const h = await view(at, at + 30), s = at + 30 + h.getUint16(26, true) + h.getUint16(28, true); return file.slice(s, s + size); });
    o += 46 + n + dir.getUint16(o + 30, true) + dir.getUint16(o + 32, true);
  }
  return out;
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif', 'image/bmp': 'bmp' };
const TYPE = Object.fromEntries(Object.entries(EXT).map(([a, b]) => [b, a]));

export function makeBackup(photos, presets, favorites, progress) {
  const file = (p, blob) => `photos/${p.name.replace(/[^\p{L}\p{N} _-]+/gu, '_').slice(0, 60)}-${p.id}.${EXT[blob.type] || 'jpg'}`;
  return zip((async function* () {
    const data = { app: 'ezyeditor', version: 1, made: new Date().toISOString(), favorites: [...favorites], presets: presets.map(({ id, name, group, settings, added }) => ({ id, name, group, settings, added })), photos: [] };
    for (const [i, p] of photos.entries()) {
      progress?.(i, photos.length); const blob = await db.get('files', p.id); if (!blob) continue;
      const { id, name, added, rating, album, settings, versions, w, h, bytes } = p, at = file(p, blob), thumb = p.thumb ? `thumbs/${id}.jpg` : null;
      data.photos.push({ id, name, added, rating, album, settings, versions, w, h, bytes, file: at, thumb }); yield [at, blob]; if (thumb) yield [thumb, p.thumb];
    }
    yield ['data.json', JSON.stringify(data)];
  })());
}

const text = (v, n = 200) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').slice(0, n) : ''), num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const idOk = (v) => typeof v === 'string' && /^[a-z0-9]{6,40}$/i.test(v);
/** Checks everything in data.json, because a backup can come from anywhere. */
export function cleanBackup(d) {
  if (d?.app !== 'ezyeditor' || !Array.isArray(d.photos)) throw new Error('This is not an ezyeditor backup.');
  const full = (s) => merge(defaults(), sanitize(s)), now = Date.now(), list = (v) => (Array.isArray(v) ? v : []);
  return {
    favorites: list(d.favorites).filter((x) => typeof x === 'string').slice(0, 5000),
    presets: list(d.presets).filter((p) => p && idOk(p.id)).map((p) => ({ id: p.id, name: text(p.name) || 'Preset', group: 'Yours', settings: sanitize(p.settings), added: num(p.added, 0, 1e14, now) })),
    photos: d.photos.filter((p) => p && idOk(p.id) && typeof p.file === 'string').map((p) => ({
      id: p.id, name: text(p.name) || 'Photo', added: num(p.added, 0, 1e14, now), rating: Math.round(num(p.rating, 0, 5, 0)), album: text(p.album, 60), settings: full(p.settings),
      versions: list(p.versions).filter((v) => v && typeof v === 'object').slice(0, 500).map((v) => ({ name: text(v.name) || 'Version', at: num(v.at, 0, 1e14, now), settings: full(v.settings) })),
      w: num(p.w, 1, 1e5, 1), h: num(p.h, 1, 1e5, 1), bytes: num(p.bytes, 0, 1e12, 0), file: p.file, thumb: typeof p.thumb === 'string' ? p.thumb : null,
    })),
  };
}

/** Adds what is missing here. Photos and presets that are already here stay as they are. */
export async function restoreBackup(file, have, progress) {
  const z = await unzip(file), json = z.get('data.json'); if (!json) throw new Error('This is not an ezyeditor backup.');
  let raw; try { raw = JSON.parse(await (await json()).text()); } catch { throw new Error('This backup is damaged.'); }
  const d = cleanBackup(raw), photos = [], presets = d.presets.filter((p) => !have.presets.has(p.id)); let skipped = 0, lost = 0;
  for (const [i, { file: at, thumb, ...p }] of d.photos.entries()) {
    progress?.(i, d.photos.length); if (have.photos.has(p.id)) { skipped++; continue; }
    const get = z.get(at); if (!get) { lost++; continue; }
    const type = TYPE[at.split('.').pop().toLowerCase()] || 'image/jpeg'; await db.put('files', new Blob([await (await get()).arrayBuffer()], { type }), p.id);
    const t = thumb && z.get(thumb); if (t) p.thumb = new Blob([await (await t()).arrayBuffer()], { type: 'image/jpeg' });
    await db.put('photos', p); photos.push(p);
  }
  for (const p of presets) await db.put('presets', p);
  return { photos, presets, favorites: d.favorites, skipped, lost };
}
