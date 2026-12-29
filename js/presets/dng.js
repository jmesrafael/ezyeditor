// This product includes DNG technology under license by Adobe.
//
// Writes and reads DNG files (Adobe DNG Specification 1.7.1.0). The photo is
// stored unedited; the edit is stored as Lightroom settings, so Lightroom
// applies it and it can still be changed there.
import { PROFILE_NAME, settingsToXmp, xmpToSettings } from './xmp.js';

// TIFF field types and their sizes in bytes
const BYTE = 1, ASCII = 2, SHORT = 3, LONG = 4, RATIONAL = 5, SRATIONAL = 10, FLOAT = 11;
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];

const LINEAR_RAW = 34892;
// sRGB value (0..255) -> linear light (0..65535)
const LINEARIZE = Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return Math.round(65535 * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
});
// XYZ (D65) -> linear sRGB, and linear sRGB -> XYZ (D50, Bradford)
const COLOR_MATRIX = [3.2404542, -1.5371385, -0.4985314, -0.969266, 1.8760108, 0.041556, 0.0556434, -0.2040259, 1.0572252];
const FORWARD_MATRIX = [0.4360747, 0.3850649, 0.1430804, 0.2225045, 0.7168786, 0.0606169, 0.0139322, 0.0971045, 0.7141733];

// ------------------------------------------------------------------ writing

const ascii = (text) => new TextEncoder().encode(String(text).replaceAll('\0', '') + '\0');
const ratio = (v, den = 1) => [Math.round(v * den), den];

// entries: [tag, type, values]. RATIONAL values are a flat list of num, den.
function writeIfd(entries, offset) {
  entries.sort((a, b) => a[0] - b[0]);
  const count = (e) => e[2].length / (e[1] === RATIONAL || e[1] === SRATIONAL ? 2 : 1);
  const bytes = (e) => count(e) * SIZE[e[1]];
  const even = (n) => n + (n & 1);
  let extra = 2 + entries.length * 12 + 4;
  const out = new Uint8Array(entries.reduce((n, e) => n + (bytes(e) > 4 ? even(bytes(e)) : 0), extra));
  const view = new DataView(out.buffer);
  view.setUint16(0, entries.length, true);
  entries.forEach((e, i) => {
    const [tag, type, values] = e, at = 2 + i * 12;
    view.setUint16(at, tag, true);
    view.setUint16(at + 2, type, true);
    view.setUint32(at + 4, count(e), true);
    let p = at + 8;
    if (bytes(e) > 4) {
      view.setUint32(p, offset + extra, true);
      p = extra;
      extra += even(bytes(e));
    }
    if (SIZE[type] === 1) out.set(values, p);
    else values.forEach((v, k) => {
      if (type === SHORT) view.setUint16(p + k * 2, v, true);
      else if (type === FLOAT) view.setFloat32(p + k * 4, v, true);
      else if (type === SRATIONAL) view.setInt32(p + k * 4, v, true);
      else view.setUint32(p + k * 4, v, true);
    });
  });
  return out;
}

function thumbnail(data, width, height, max = 256) {
  const f = Math.max(1, Math.max(width, height) / max);
  const w = Math.max(1, Math.round(width / f)), h = Math.max(1, Math.round(height / f));
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0, o = 0; y < h; y++) {
    const y0 = Math.floor(y * height / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * height / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * width / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * width / w));
      let r = 0, g = 0, b = 0;
      for (let j = y0; j < y1; j++) {
        for (let i = x0, p = (j * width + x0) * 4; i < x1; i++, p += 4) { r += data[p]; g += data[p + 1]; b += data[p + 2]; }
      }
      const n = (y1 - y0) * (x1 - x0);
      rgb[o++] = Math.round(r / n); rgb[o++] = Math.round(g / n); rgb[o++] = Math.round(b / n);
    }
  }
  return { rgb, w, h };
}

/**
 * Makes a DNG file.
 * data: RGBA, 8 bits, sRGB, of the original unedited photo (alpha is ignored).
 * previewJpeg: a baseline colour JPEG of the edited photo, shown by file
 * browsers. Anything else is replaced by a small thumbnail of the original.
 * previewWidth/previewHeight are optional, the size is read from the JPEG.
 * orientation: TIFF orientation 1, 3, 6 or 8. It turns the photo AND the
 * preview in other programs; [1, 6, 3, 8][settings.rot90] with a preview that
 * is not turned yet lets Lightroom show the 90 degree turns.
 */
export function writeDng({ data, width, height, settings = {}, name = '', previewJpeg = null, copyright = '', orientation = 1 }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error('writeDng: bad image size');
  if (!data || data.length < width * height * 4) throw new Error('writeDng: not enough pixel data');

  const resolution = [[282, RATIONAL, [300, 1]], [283, RATIONAL, [300, 1]], [296, SHORT, [2]]];
  const jpeg = previewJpeg && jpegInfo(previewJpeg);
  let preview, previewTags;
  if (jpeg?.baseline && jpeg.ycc) {
    preview = previewJpeg;
    previewTags = [
      [256, LONG, [jpeg.width]], [257, LONG, [jpeg.height]], [258, SHORT, [8, 8, 8]],
      [259, SHORT, [7]], [262, SHORT, [6]], [277, SHORT, [3]], [278, LONG, [jpeg.height]],
      [530, SHORT, jpeg.sampling], [531, SHORT, [1]],
      [532, RATIONAL, [0, 1, 255, 1, 128, 1, 255, 1, 128, 1, 255, 1]],
    ];
  } else {
    const t = thumbnail(data, width, height);
    preview = t.rgb;
    previewTags = [
      [256, LONG, [t.w]], [257, LONG, [t.h]], [258, SHORT, [8, 8, 8]],
      [259, SHORT, [1]], [262, SHORT, [2]], [277, SHORT, [3]], [278, LONG, [t.h]],
    ];
  }

  const xmp = new TextEncoder().encode(settingsToXmp(settings, { name, forDng: true, width, height }));
  const ifd0 = (subIfd, previewAt) => [
    ...previewTags, ...resolution,
    [254, LONG, [1]], // a preview, not the main image
    [271, ASCII, ascii('ezyeditor')], [272, ASCII, ascii('ezyeditor')],
    [273, LONG, [previewAt]], [279, LONG, [preview.length]],
    [274, SHORT, [[1, 3, 6, 8].includes(orientation) ? orientation : 1]],
    [284, SHORT, [1]],
    [305, ASCII, ascii('ezyeditor')],
    [330, LONG, [subIfd]],
    [700, BYTE, xmp],
    ...(copyright ? [[33432, ASCII, ascii(copyright)]] : []),
    [50706, BYTE, [1, 4, 0, 0]], // DNGVersion
    // DNGBackwardVersion. Nothing here breaks older readers; ActiveArea is the
    // newest tag of the image itself and came with 1.1
    [50707, BYTE, [1, 1, 0, 0]],
    [50708, ASCII, ascii('ezyeditor')], // UniqueCameraModel
    [50721, SRATIONAL, COLOR_MATRIX.flatMap((v) => ratio(v, 1e7))],
    [50727, RATIONAL, [1, 1, 1, 1, 1, 1]], // AnalogBalance
    [50728, RATIONAL, [1, 1, 1, 1, 1, 1]], // AsShotNeutral
    [50730, SRATIONAL, [0, 1]], // BaselineExposure
    [50778, SHORT, [21]], // CalibrationIlluminant1 = D65
    [50936, ASCII, ascii(PROFILE_NAME)],
    [50940, FLOAT, [0, 0, 1, 1]], // ProfileToneCurve: straight, no extra contrast
    [50941, LONG, [3]], // ProfileEmbedPolicy: no restrictions
    [50964, SRATIONAL, FORWARD_MATRIX.flatMap((v) => ratio(v, 1e7))],
    [50970, LONG, [2]], // PreviewColorSpace = sRGB
    [51110, LONG, [1]], // DefaultBlackRender: do not darken the shadows
  ];

  const row = width * 3, rows = Math.max(1, Math.floor((1 << 20) / row)), strips = Math.ceil(height / rows);
  const main = (rawAt) => [
    ...resolution,
    [254, LONG, [0]],
    [256, LONG, [width]], [257, LONG, [height]], [258, SHORT, [8, 8, 8]],
    [259, SHORT, [1]], [262, SHORT, [LINEAR_RAW]], [277, SHORT, [3]], [284, SHORT, [1]],
    [273, LONG, Array.from({ length: strips }, (_, i) => rawAt + i * rows * row)],
    [278, LONG, [rows]],
    [279, LONG, Array.from({ length: strips }, (_, i) => Math.min(rows, height - i * rows) * row)],
    [50712, SHORT, LINEARIZE],
    [50713, SHORT, [1, 1]], [50714, SHORT, [0, 0, 0]], // BlackLevel
    [50717, LONG, [65535, 65535, 65535]], // WhiteLevel, after the table
    [50718, RATIONAL, [1, 1, 1, 1]], // DefaultScale
    [50719, LONG, [0, 0]], [50720, LONG, [width, height]], // DefaultCrop
    [50829, LONG, [0, 0, height, width]], // ActiveArea
  ];

  // The sizes do not depend on the offsets, so measure first
  const even = (n) => n + (n & 1);
  const mainIfd = 8 + writeIfd(ifd0(0, 0), 8).length;
  const previewAt = mainIfd + writeIfd(main(0), 0).length;
  const rawAt = even(previewAt + preview.length), total = rawAt + row * height;
  if (total > 0xFFFFFFFF) throw new Error('writeDng: the photo is too large for a DNG');

  const out = new Uint8Array(total);
  out.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]); // little-endian, first IFD at 8
  out.set(writeIfd(ifd0(mainIfd, previewAt), 8), 8);
  out.set(writeIfd(main(rawAt), mainIfd), mainIfd);
  out.set(preview, previewAt);
  for (let p = 0, o = rawAt; o < total; p += 4) {
    out[o++] = data[p]; out[o++] = data[p + 1]; out[o++] = data[p + 2];
  }
  return out;
}

// --------------------------------------------------------------------- JPEG

// Size and kind of a JPEG that every browser can show, else null. Lossless
// JPEG (SOF3), used for raw data, is not one of them.
function jpegInfo(b) {
  if (b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return null;
  let adobe = -1;
  for (let i = 2; i + 4 <= b.length;) {
    if (b[i] !== 0xFF) return null;
    const m = b[i + 1];
    if (m === 0xFF) { i++; continue; } // fill byte
    if (m === 1 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    const len = b[i + 2] * 256 + b[i + 3];
    if (len < 2 || i + 2 + len > b.length) return null;
    if (m === 0xEE && len >= 14 && b[i + 4] === 0x41 && b[i + 5] === 0x64) adobe = b[i + 15];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      const n = b[i + 9], height = b[i + 5] * 256 + b[i + 6], width = b[i + 7] * 256 + b[i + 8];
      if ((m !== 0xC0 && m !== 0xC2) || len < 8 + n * 3 || b[i + 4] !== 8 || !width || !height) return null;
      const at = i + 10, h = (k) => b[at + k * 3 + 1] >> 4, v = (k) => b[at + k * 3 + 1] & 15;
      // TIFF gives how much smaller the colour parts are than the light part
      const sampling = n === 3 ? [h(0) / h(1), v(0) / v(1)] : [1, 1];
      const ycc = n === 3 && adobe !== 0 && h(1) === h(2) && v(1) === v(2) && sampling.every((s) => [1, 2, 4].includes(s));
      return { width, height, baseline: m === 0xC0, ycc, sampling };
    }
    if (m === 0xDA || m === 0xD9) return null; // image data before a size
    i += 2 + len;
  }
  return null;
}

// ------------------------------------------------------------------ reading

const MAX_IFDS = 64, MAX_VALUES = 1 << 20;

// Reads the directories of a TIFF. Files are untrusted: every offset is
// checked, each directory is read once, and no tag can ask for more memory
// than the file itself has.
function readTiff(b) {
  if (b.length < 8) return null;
  const le = b[0] === 0x49;
  if (b[0] !== b[1] || (!le && b[0] !== 0x4D)) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (view.getUint16(2, le) !== 42) return null;
  const ifds = [], seen = new Set(), queue = [view.getUint32(4, le)];

  const readOne = (at) => {
    const tags = new Map(), n = view.getUint16(at, le);
    for (let i = 0, p = at + 2; i < n && p + 12 <= b.length; i++, p += 12) {
      tags.set(view.getUint16(p, le), p);
    }
    const next = at + 2 + n * 12;
    return { tags, next: next + 4 <= b.length ? view.getUint32(next, le) : 0 };
  };
  const locate = (ifd, tag) => {
    const p = ifd.tags.get(tag);
    if (p === undefined) return null;
    const type = view.getUint16(p + 2, le), count = view.getUint32(p + 4, le), bytes = count * (SIZE[type] || 0);
    if (!bytes) return null;
    const start = bytes <= 4 ? p + 8 : view.getUint32(p + 8, le);
    return start + bytes <= b.length ? { type, count, start, bytes } : null;
  };
  const list = (ifd, tag, max = MAX_VALUES) => {
    const f = locate(ifd, tag);
    if (!f || f.count > MAX_VALUES) return [];
    const size = SIZE[f.type];
    return Array.from({ length: Math.min(f.count, max) }, (_, i) => {
      const at = f.start + i * size;
      switch (f.type) {
        case 3: return view.getUint16(at, le);
        case 4: case 13: return view.getUint32(at, le);
        case 5: return view.getUint32(at, le) / view.getUint32(at + 4, le);
        case 8: return view.getInt16(at, le);
        case 9: return view.getInt32(at, le);
        case 10: return view.getInt32(at, le) / view.getInt32(at + 4, le);
        case 11: return view.getFloat32(at, le);
        case 12: return view.getFloat64(at, le);
        default: return b[at];
      }
    });
  };
  const one = (ifd, tag, otherwise) => list(ifd, tag, 1)[0] ?? otherwise;
  const raw = (ifd, tag) => { const f = locate(ifd, tag); return f && b.subarray(f.start, f.start + f.bytes); };

  while (queue.length && ifds.length < MAX_IFDS) {
    const at = queue.shift();
    if (!at || at + 2 > b.length || seen.has(at)) continue;
    seen.add(at);
    const ifd = readOne(at);
    ifds.push(ifd);
    queue.push(...list(ifd, 330, MAX_IFDS), ifd.next);
  }
  return ifds.length ? { ifds, list, one, raw } : null;
}

// The JPEG preview stored in one directory, or null
function jpegIn(b, tiff, ifd) {
  const { one, list } = tiff;
  // Skip the photo's own data (raw), masks and depth maps
  if ([32803, LINEAR_RAW, 51177, 52527, 4].includes(one(ifd, 262))) return null;
  const compression = one(ifd, 259), places = [];
  if (compression === 6 || compression === 7) {
    for (const [at, size] of [[273, 279], [324, 325]]) {
      const from = list(ifd, at), len = list(ifd, size);
      if (from.length === 1 && len.length === 1) places.push([from[0], len[0]]);
    }
  }
  places.push([one(ifd, 513), one(ifd, 514)]);
  for (const [from, len] of places) {
    if (!(from > 0) || !(len > 0) || from + len > b.length) continue;
    const bytes = b.subarray(from, from + len), info = jpegInfo(bytes);
    if (info) return { bytes, width: info.width, height: info.height };
  }
  return null;
}

// Pixels of the plain layout that writeDng makes, else null
function pixelReader(b, tiff, ifd, width, height) {
  const { one, list } = tiff, same = (tag, want) => list(ifd, tag).join() === want.join();
  const size = width * height * 3;
  if (!size || size > b.length || one(ifd, 262) !== LINEAR_RAW || one(ifd, 259, 1) !== 1 || one(ifd, 284, 1) !== 1
    || !same(258, [8, 8, 8]) || !same(50712, LINEARIZE)) return null;
  const from = list(ifd, 273), len = list(ifd, 279), rows = Math.min(one(ifd, 278, height), height);
  if (!(rows > 0) || from.length !== Math.ceil(height / rows) || len.length !== from.length) return null;
  const need = (i) => Math.min(rows, height - i * rows) * width * 3;
  if (!from.every((at, i) => len[i] === need(i) && at + len[i] <= b.length)) return null;
  return () => {
    const out = new Uint8ClampedArray(width * height * 4);
    let o = 0;
    from.forEach((at, i) => {
      for (let p = at, end = at + len[i]; p < end;) {
        out[o++] = b[p++]; out[o++] = b[p++]; out[o++] = b[p++]; out[o++] = 255;
      }
    });
    return out;
  };
}

/**
 * Reads a DNG (or another TIFF-based file) from any program. Returns null when
 * the bytes are not a TIFF; otherwise
 * { settings, name, preview, previewWidth, previewHeight, width, height, orientation, pixels }.
 * settings: partial settings or null. preview: JPEG bytes or null, stored
 * unturned (see orientation). pixels: a function that returns the RGBA data of
 * the main image, or null for files that were not made by writeDng.
 */
export function readDng(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const tiff = readTiff(b);
  if (!tiff) return null;
  const { ifds, one, list, raw } = tiff;

  const area = (ifd) => one(ifd, 256, 0) * one(ifd, 257, 0);
  const largest = (all) => all.reduce((best, x) => (!best || area(x) > area(best) ? x : best), null);
  const main = largest(ifds.filter((x) => one(x, 254, 0) === 0 && area(x) > 0)) || largest(ifds);
  let width = one(main, 256, 0), height = one(main, 257, 0);
  const pixels = pixelReader(b, tiff, main, width, height);
  const crop = list(main, 50720).map(Math.round); // the part of a raw photo that is meant to be seen
  if (crop.length === 2 && crop[0] > 0 && crop[1] > 0 && crop[0] <= width && crop[1] <= height) [width, height] = crop;

  let preview = null;
  for (const ifd of ifds) {
    const j = jpegIn(b, tiff, ifd);
    if (j && (!preview || j.width * j.height > preview.width * preview.height)) preview = j;
  }

  const xmp = raw(ifds[0], 700);
  const found = xmp && xmpToSettings(new TextDecoder().decode(xmp), { width, height });
  const turned = one(ifds[0], 274, 1);
  return {
    settings: found?.settings ?? null,
    name: found?.name ?? '',
    preview: preview && preview.bytes.slice(),
    previewWidth: preview?.width ?? 0,
    previewHeight: preview?.height ?? 0,
    width, height,
    orientation: turned >= 1 && turned <= 8 ? turned : 1,
    pixels,
  };
}
