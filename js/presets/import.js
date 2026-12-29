// Opens any preset file: a Lightroom DNG or .xmp, an old .lrtemplate, or our
// own .json. The content decides, not the file extension.
import { readDng } from './dng.js';
import { lrtemplateToSettings, sanitize, xmpToSettings } from './xmp.js';

const MAX_TEXT = 32 * 1024 * 1024;

function fromJson(text) {
  try {
    const j = JSON.parse(text);
    if (!j || typeof j !== 'object') return null;
    const settings = sanitize(j.settings && typeof j.settings === 'object' ? j.settings : j);
    return Object.keys(settings).length ? { name: typeof j.name === 'string' ? j.name.trim().slice(0, 200) : '', settings } : null;
  } catch {
    return null;
  }
}

/**
 * name: the file name, used when the preset has no name of its own.
 * bytes: Uint8Array or ArrayBuffer.
 * Returns { name, settings, preview } or null. preview is JPEG bytes or null.
 */
export function importPresetFile(name, bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const plain = String(name ?? '').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').trim();
  const done = (r, preview = null) => (r?.settings ? { name: r.name || plain || 'Untitled', settings: r.settings, preview } : null);

  const dng = readDng(b);
  if (dng) return done(dng, dng.preview);
  if (b.length > MAX_TEXT) return null;

  const utf16 = b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(utf16).decode(b);
  if (/^\s*\{/.test(text)) return done(fromJson(text));
  if (/^\s*</.test(text)) return done(xmpToSettings(text));
  return done(lrtemplateToSettings(text));
}
