// Our settings <-> Adobe Camera Raw settings (Lightroom .xmp presets, the XMP
// inside a DNG, and old .lrtemplate files). Works in browsers and in Node, so
// it has its own small XML reader instead of DOMParser.
import { COLORS, defaults, same } from '../settings.js';
import { cleanMasks } from '../masks.js';
import { masksToXmp } from './adobe-masks.js';
import { PROFILES, withProfile } from '../profiles.js';

const CRS = 'http://ns.adobe.com/camera-raw-settings/1.0/';
const EZED = 'https://ezyeditor.app/ns/1.0/';
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const TIFF = 'http://ns.adobe.com/tiff/1.0/';
const XMLNS = 'http://www.w3.org/XML/1998/namespace';
const MAX_TEXT = 32 * 1024 * 1024;

/** Name of the colour profile that writeDng puts in the DNG. */
export const PROFILE_NAME = 'ezyeditor sRGB';

// ---------------------------------------------------------------- mapping

// our key, Adobe key, min, max, decimals, signed
const SCALARS = [
  ['exposure', 'Exposure2012', -5, 5, 2, 1],
  ['contrast', 'Contrast2012', -100, 100, 0, 1],
  ['highlights', 'Highlights2012', -100, 100, 0, 1],
  ['shadows', 'Shadows2012', -100, 100, 0, 1],
  ['whites', 'Whites2012', -100, 100, 0, 1],
  ['blacks', 'Blacks2012', -100, 100, 0, 1],
  ['vibrance', 'Vibrance', -100, 100, 0, 1],
  ['saturation', 'Saturation', -100, 100, 0, 1],
  ['gradeShadowHue', 'SplitToningShadowHue', 0, 360, 0, 0],
  ['gradeShadowSat', 'SplitToningShadowSaturation', 0, 100, 0, 0],
  ['gradeShadowLum', 'ColorGradeShadowLum', -100, 100, 0, 1],
  ['gradeHighHue', 'SplitToningHighlightHue', 0, 360, 0, 0],
  ['gradeHighSat', 'SplitToningHighlightSaturation', 0, 100, 0, 0],
  ['gradeHighLum', 'ColorGradeHighlightLum', -100, 100, 0, 1],
  ['texture', 'Texture', -100, 100, 0, 1],
  ['clarity', 'Clarity2012', -100, 100, 0, 1],
  ['dehaze', 'Dehaze', -100, 100, 0, 1],
  ['vignette', 'PostCropVignetteAmount', -100, 100, 0, 1],
  ['vigMidpoint', 'PostCropVignetteMidpoint', 0, 100, 0, 0],
  ['vigFeather', 'PostCropVignetteFeather', 0, 100, 0, 0],
  ['vigRoundness', 'PostCropVignetteRoundness', -100, 100, 0, 1],
  ['vigHighlights', 'PostCropVignetteHighlightContrast', 0, 100, 0, 0],
  ['grain', 'GrainAmount', 0, 100, 0, 0],
  ['grainSize', 'GrainSize', 0, 100, 0, 0],
  ['grainRough', 'GrainFrequency', 0, 100, 0, 0],
  ['sharpen', 'Sharpness', 0, 150, 0, 0],
  ['sharpRadius', 'SharpenRadius', 0.5, 3, 1, 1],
  ['sharpDetail', 'SharpenDetail', 0, 100, 0, 0],
  ['sharpMask', 'SharpenEdgeMasking', 0, 100, 0, 0],
  ['noise', 'LuminanceSmoothing', 0, 100, 0, 0],
  ['noiseDetail', 'LuminanceNoiseReductionDetail', 0, 100, 0, 0],
  ['noiseContrast', 'LuminanceNoiseReductionContrast', 0, 100, 0, 0],
  ['colorNoise', 'ColorNoiseReduction', 0, 100, 0, 0],
  ['colorNoiseDetail', 'ColorNoiseReductionDetail', 0, 100, 0, 0],
  ['colorNoiseSmooth', 'ColorNoiseReductionSmoothness', 0, 100, 0, 0],
  ['distortion', 'LensManualDistortionAmount', -100, 100, 0, 1],
  ['lensVignette', 'VignetteAmount', -100, 100, 0, 1],
  ['geoVertical', 'PerspectiveVertical', -100, 100, 0, 1],
  ['geoHorizontal', 'PerspectiveHorizontal', -100, 100, 0, 1],
  ['geoRotate', 'PerspectiveRotate', -10, 10, 1, 1],
  ['geoAspect', 'PerspectiveAspect', -100, 100, 0, 1],
  ['geoScale', 'PerspectiveScale', 50, 150, 0, 0],
  ['geoX', 'PerspectiveX', -100, 100, 2, 1],
  ['geoY', 'PerspectiveY', -100, 100, 2, 1],
];
const MIXES = [['mixHue', 'HueAdjustment'], ['mixSat', 'SaturationAdjustment'], ['mixLum', 'LuminanceAdjustment']];

// Settings that Adobe does not have. rot90 is a TIFF Orientation there, not a
// develop setting.
const OWN = [['glow', 'Glow'], ['fringe', 'Fringe'], ['rot90', 'Rot90'], ['aspect', 'Aspect']];

const RANGES = Object.fromEntries(SCALARS.map(([k, , lo, hi]) => [k, [lo, hi]]));
Object.assign(RANGES, {
  temp: [-100, 100], tint: [-100, 100], glow: [-100, 100], fringe: [0, 100], angle: [-45, 45],
  profileAmount: [0, 200], lensBlur: [0, 100], lensX: [0, 1], lensY: [0, 1], lensSize: [0, 100],
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// White balance. Our temp is relative, a raw photo in Lightroom has Kelvin.
// One step is one mired (Kelvin itself is far from even to the eye), and 0 is
// the white point of our DNGs, D65. Adobe's scale puts D65 at 6500 K, tint +10.
const MIRED0 = 1e6 / 6500;
const TINT0 = 10;
export const tempToKelvin = (temp) => 1e6 / (MIRED0 - clamp(temp, -100, 100));
export const kelvinToTemp = (kelvin) => clamp(MIRED0 - 1e6 / clamp(kelvin, 1000, 100000), -100, 100);

// What Lightroom means by its named white balances
const WB_PRESETS = {
  Daylight: [5500, 10], Cloudy: [6500, 10], Shade: [7500, 10],
  Tungsten: [2850, 0], Fluorescent: [3800, 21], Flash: [5500, 0],
};

/** Checks settings from an untrusted file: unknown keys and bad values are dropped, numbers are clamped. */
export function sanitize(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  const d = defaults();
  for (const k of Object.keys(d)) {
    if (!Object.hasOwn(input, k)) continue;
    const v = input[k];
    if (RANGES[k]) {
      if (isNum(v)) out[k] = clamp(v, ...RANGES[k]);
    } else if (k === 'curve') {
      const c = cleanCurve(v);
      if (c) out[k] = c;
    } else if (k.startsWith('mix')) {
      if (Array.isArray(v) && v.some(isNum)) out[k] = COLORS.map((_, i) => (isNum(v[i]) ? clamp(v[i], -100, 100) : 0));
    } else if (k === 'rot90') {
      if (isNum(v)) out[k] = ((Math.round(v) % 4) + 4) % 4;
    } else if (k === 'masks') {
      out[k] = cleanMasks(v);
    } else if (k === 'profile') {
      if (Object.hasOwn(PROFILES, v)) out[k] = v;
    } else if (k === 'aspect') {
      if (typeof v === 'string' && /^[\w:.\/ -]{1,24}$/.test(v)) out[k] = v;
    } else if (k === 'crop') {
      const c = cleanCrop(v);
      if (c) out[k] = c;
    }
  }
  return out;
}

function cleanCurve(points) {
  if (!Array.isArray(points)) return null;
  const list = points.slice(0, 256)
    .filter((p) => Array.isArray(p) && isNum(p[0]) && isNum(p[1]))
    .map((p) => [clamp(p[0], 0, 255), clamp(p[1], 0, 255)])
    .sort((a, b) => a[0] - b[0])
    .filter((p, i, all) => !i || p[0] > all[i - 1][0]);
  return list.length >= 2 ? list : null;
}

function cleanCrop(c) {
  if (!c || ![c.x, c.y, c.w, c.h].every(isNum)) return null;
  const x = clamp(c.x, 0, 1), y = clamp(c.y, 0, 1), w = Math.min(c.w, 1 - x), h = Math.min(c.h, 1 - y);
  // 1 - x can be a rounding error below c.w: keep the exact value then
  const keep = (a, b) => (Math.abs(a - b) < 1e-9 ? b : a);
  return w > 0.001 && h > 0.001 ? { x, y, w: keep(w, c.w), h: keep(h, c.h) } : null;
}

// ------------------------------------------------------------------- crop

// Ours: turn the photo by rot90, then by `angle` clockwise around its centre;
// crop is an upright rectangle in units of that turned photo.
// Adobe: the rectangle is turned instead, by CropAngle clockwise, over the
// photo as stored. Left/Top and Right/Bottom are two corners of the turned
// rectangle. Without the photo's size a square is assumed, which only matters
// when there is an angle.
const turn = (x, y, deg) => {
  const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return [x * c - y * s, x * s + y * c];
};

function cropToAdobe(crop, angle, rot90, [W, H]) {
  const odd = rot90 % 2 === 1, cw = odd ? H : W, ch = odd ? W : H, a = -angle;
  let [cx, cy] = turn((crop.x + crop.w / 2 - 0.5) * cw, (crop.y + crop.h / 2 - 0.5) * ch, a);
  [cx, cy] = turn(cx, cy, -90 * rot90);
  let w = crop.w * cw, h = crop.h * ch;
  if (odd) [w, h] = [h, w];
  const [dx, dy] = turn(w / 2, h / 2, a);
  return { l: (cx - dx) / W + 0.5, t: (cy - dy) / H + 0.5, r: (cx + dx) / W + 0.5, b: (cy + dy) / H + 0.5, a };
}

function cropFromAdobe({ l, t, r, b, a }, rot90, [W, H]) {
  let [w, h] = turn((r - l) * W, (b - t) * H, -a);
  let [cx, cy] = turn(((l + r) / 2 - 0.5) * W, ((t + b) / 2 - 0.5) * H, 90 * rot90);
  [cx, cy] = turn(cx, cy, -a);
  let cw = W, ch = H;
  if (rot90 % 2) [w, h, cw, ch] = [h, w, H, W];
  const x0 = clamp((cx - w / 2) / cw + 0.5, 0, 1), y0 = clamp((cy - h / 2) / ch + 0.5, 0, 1);
  const x1 = clamp((cx + w / 2) / cw + 0.5, 0, 1), y1 = clamp((cy + h / 2) / ch + 0.5, 0, 1);
  const n = (v) => Math.round(v * 1e5) / 1e5;
  const crop = cleanCrop({ x: n(x0), y: n(y0), w: n(x1 - x0), h: n(y1 - y0) });
  return crop && { crop, angle: clamp(-a, -45, 45) || 0 };
}

// --------------------------------------------------- settings -> Adobe keys

function fmt(v, decimals, signed) {
  const n = Number(v.toFixed(decimals)) || 0; // || 0 turns -0 into 0
  return (signed && n > 0 ? '+' : '') + n.toFixed(decimals);
}

// Returns { AdobeKey: 'text' } with the tone curve as a list of 'x, y'
function toCrs(settings, { forDng, size }) {
  const s = withProfile(settings); // Adobe does not know our profiles: write what they do
  const out = {}, has = (k) => s[k] !== undefined;
  if (has('temp') || has('tint') || forDng) {
    const temp = s.temp || 0, tint = s.tint || 0;
    if (forDng) {
      const asShot = !temp && !tint;
      out.WhiteBalance = asShot ? 'As Shot' : 'Custom';
      if (!asShot) {
        out.Temperature = fmt(tempToKelvin(temp), 0, 0);
        out.Tint = fmt(TINT0 + tint, 0, 1);
      }
    }
    if (has('temp')) out.IncrementalTemperature = fmt(temp, 0, 1);
    if (has('tint')) out.IncrementalTint = fmt(tint, 0, 1);
  }
  for (const [key, adobe, , , dec, signed] of SCALARS) if (has(key)) out[adobe] = fmt(s[key], dec, signed);
  for (const [key, adobe] of MIXES) {
    if (has(key)) COLORS.forEach((c, i) => { out[adobe + c] = fmt(s[key][i], 0, 1); });
  }
  // These two decide how the colour wheels and the vignette are applied
  if (Object.keys(s).some((k) => k.startsWith('grade'))) {
    out.SplitToningBalance = '0';
    out.ColorGradeBlending = '50';
  }
  if (has('vignette')) out.PostCropVignetteStyle = '1';
  if (has('curve')) {
    const pts = cleanCurve(s.curve.map(([x, y]) => [Math.round(x), Math.round(y)])) || [[0, 0], [255, 255]];
    out.ToneCurveName2012 = same(pts, [[0, 0], [255, 255]]) ? 'Linear' : 'Custom';
    out.ToneCurvePV2012 = pts.map(([x, y]) => `${x}, ${y}`);
  }
  if (has('crop') || has('angle')) {
    const crop = s.crop || defaults().crop, angle = s.angle || 0;
    out.HasCrop = angle || !same(crop, defaults().crop) ? 'True' : 'False';
    if (out.HasCrop === 'True') {
      const c = cropToAdobe(crop, angle, s.rot90 || 0, size);
      const n = (v) => String(Number(v.toFixed(6)) || 0);
      Object.assign(out, { CropLeft: n(c.l), CropTop: n(c.t), CropRight: n(c.r), CropBottom: n(c.b), CropAngle: n(c.a), CropConstrainToWarp: '0' });
    }
  }
  if (forDng) {
    // A raw photo gets some sharpening and colour noise reduction by default.
    for (const k of ['Sharpness', 'LuminanceSmoothing', 'ColorNoiseReduction']) out[k] ??= '0';
    out.CameraProfile = PROFILE_NAME;
  }
  return out;
}

const esc = (v) => String(v).replace(/[^\t\n\r\x20-\uFFFD]/g, '')
  .replace(/[&<>"\t\n\r]/g, (c) => `&#${c.charCodeAt(0)};`);

const cleanName = (v) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 200);

function uuid() {
  const b = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * XMP text for a partial settings object.
 * forDng = false: a Lightroom preset file. forDng = true: the edit of one photo.
 * width/height: size of the unedited photo, needed for an exact turned crop.
 */
export function settingsToXmp(partialSettings, { name = '', forDng = false, group = 'ezyeditor', width, height } = {}) {
  const s = sanitize(partialSettings), title = cleanName(name) || 'Untitled';
  const known = width > 0 && height > 0, size = known ? [width, height] : [1, 1];
  const attrs = [];
  const add = (k, v) => attrs.push(`   ${k}="${esc(v)}"`);
  if (!forDng) {
    add('crs:PresetType', 'Normal');
    add('crs:Cluster', '');
    add('crs:UUID', uuid());
    for (const k of ['Amount', 'Color', 'Monochrome', 'HighDynamicRange', 'NormalDynamicRange', 'SceneReferred', 'OutputReferred']) add('crs:Supports' + k, 'True');
    add('crs:CameraModelRestriction', '');
    add('crs:Copyright', '');
    add('crs:ContactInfo', '');
  }
  add('crs:Version', '13.3');
  add('crs:ProcessVersion', '11.0');
  const crs = toCrs(s, { forDng, size });
  for (const [k, v] of Object.entries(crs)) if (!Array.isArray(v)) add('crs:' + k, v);
  add('crs:HasSettings', 'True');
  if (forDng) add('crs:AlreadyApplied', 'False');
  for (const [key, own] of OWN) if (s[key] !== undefined) add('ezed:' + own, s[key]);
  add('ezed:Name', cleanName(name));
  if (known) {
    add('ezed:PhotoWidth', width);
    add('ezed:PhotoHeight', height);
  }
  add('ezed:Settings', JSON.stringify(s));

  const alt = (tag, v) => `   <crs:${tag}>\n    <rdf:Alt>\n     <rdf:li xml:lang="x-default">${esc(v)}</rdf:li>\n    </rdf:Alt>\n   </crs:${tag}>\n`;
  let body = '';
  if (!forDng) body += alt('Name', title) + alt('ShortName', '') + alt('SortName', '') + alt('Group', cleanName(group)) + alt('Description', '');
  if (crs.ToneCurvePV2012) {
    body += `   <crs:ToneCurvePV2012>\n    <rdf:Seq>\n${crs.ToneCurvePV2012.map((p) => `     <rdf:li>${p}</rdf:li>\n`).join('')}    </rdf:Seq>\n   </crs:ToneCurvePV2012>\n`;
  }
  if (s.masks) body += masksToXmp(s.masks, { aspect: known ? width / height : 1.5, id: uuid, esc });
  const xml = `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="ezyeditor">
 <rdf:RDF xmlns:rdf="${RDF}">
  <rdf:Description rdf:about=""
    xmlns:crs="${CRS}"
    xmlns:ezed="${EZED}"
${attrs.join('\n')}>
${body}  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
`;
  if (!forDng) return xml; // Lightroom's own preset files have no xpacket wrapper either
  const pad = (' '.repeat(99) + '\n').repeat(20); // room for other programs to edit in place
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n${xml}${pad}<?xpacket end="w"?>`;
}

// --------------------------------------------------- Adobe keys -> settings

const first = (v) => (Array.isArray(v) ? v[0] : v);

function num(v) {
  v = first(v);
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string' || v.length > 40 || !/^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d{1,3})?\s*$/i.test(v)) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

const isTrue = (v) => /^true$/i.test(String(first(v)));

function readCurve(v) {
  if (!Array.isArray(v)) return null;
  // XMP has 'x, y' texts, lrtemplate one flat list of numbers
  const n = v.slice(0, 512).flatMap((t) => (typeof t === 'number' ? [t] : String(t).slice(0, 80).split(',').map(num)));
  if (n.some((x) => x === undefined)) return null;
  const pts = [];
  for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]]);
  return cleanCurve(pts);
}

/** p is { AdobeKey: text | number | list }. allCrop: also report "not cropped". */
function fromCrs(p, { size, rot90 = 0, allCrop = false }) {
  const out = {};
  for (const [key, adobe] of SCALARS) {
    const v = num(p[adobe]);
    if (v !== undefined) out[key] = v;
  }
  // Presets from before 2012 have the old basic sliders. Close, not identical.
  if (!Object.keys(p).some((k) => k.endsWith('2012'))) {
    const old = (key, adobe, f) => { const v = num(p[adobe]); if (v !== undefined) out[key] = f(v); };
    old('exposure', 'Exposure', (v) => v);
    old('contrast', 'Contrast', (v) => v - 25);
    old('clarity', 'Clarity', (v) => v);
    old('highlights', 'HighlightRecovery', (v) => 0 - v);
    old('shadows', 'FillLight', (v) => v);
  }
  if (isTrue(p.ConvertToGrayscale)) out.saturation = -100;
  for (const [key, adobe] of MIXES) {
    const v = COLORS.map((c) => num(p[adobe + c]));
    if (v.some((x) => x !== undefined)) out[key] = v.map((x) => x ?? 0);
  }
  const curve = readCurve(p.ToneCurvePV2012 ?? p.ToneCurve);
  if (curve) out.curve = curve;
  else if (first(p.ToneCurveName2012) === 'Linear') out.curve = defaults().curve;

  // Raw photos have Kelvin, other photos (and presets made from them) have the
  // relative values. Without either, a named white balance says enough.
  const wb = first(p.WhiteBalance), kelvin = num(p.Temperature), tint = num(p.Tint);
  const it = num(p.IncrementalTemperature), ii = num(p.IncrementalTint);
  const setWb = (k, t) => {
    if (k > 0) out.temp = Math.round(kelvinToTemp(k) * 10) / 10 || 0;
    if (t !== undefined) out.tint = t - TINT0;
  };
  if (wb !== 'As Shot' && (kelvin > 0 || tint !== undefined)) setWb(kelvin, tint);
  else if (wb === 'As Shot' && (kelvin > 0 || (!it && !ii))) Object.assign(out, { temp: 0, tint: 0 });
  else if (!it && !ii && Object.hasOwn(WB_PRESETS, wb ?? '')) setWb(...WB_PRESETS[wb]);
  else {
    if (it !== undefined) out.temp = it;
    if (ii !== undefined) out.tint = ii;
  }

  if (isTrue(p.HasCrop)) {
    const [l, t, r, b] = ['CropLeft', 'CropTop', 'CropRight', 'CropBottom'].map((k) => num(p[k]));
    if ([l, t, r, b].every((v) => v !== undefined && Math.abs(v) < 10)) {
      Object.assign(out, cropFromAdobe({ l, t, r, b, a: clamp(num(p.CropAngle) ?? 0, -45, 45) }, rot90, size));
    }
  } else if (allCrop && p.HasCrop !== undefined) {
    Object.assign(out, { crop: defaults().crop, angle: 0 });
  }
  return sanitize(out);
}

const TOLERANCE = { temp: 0.6, tint: 0.6, crop: 0.002, angle: 0.02 };

function close(a, b, eps) {
  if (isNum(a) && isNum(b)) return Math.abs(a - b) <= eps;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => close(a[k], b[k], eps));
  }
  return a === b;
}

// Our exact copy, unless another program changed the Adobe values after us:
// Lightroom keeps our copy in the file but does not update it.
function reconcile(ours, crs, ctx) {
  const opts = { ...ctx, rot90: ours.rot90 || 0, allCrop: true };
  const theirs = fromCrs(crs, opts);
  const expected = fromCrs(toCrs(ours, { forDng: 'CameraProfile' in crs, size: ctx.size }), opts);
  const d = defaults(), out = { ...ours };
  for (const k of Object.keys(theirs)) {
    const before = expected[k] ?? d[k];
    if (close(theirs[k], before, TOLERANCE[k] ?? 1e-6)) continue;
    // The Adobe values have our profile worked in, so it must not be added again
    if (ours.profile && ours.profile !== 'color') return reconcile({ ...ours, ...expected, profile: 'color' }, crs, ctx);
    out[k] = theirs[k];
    if (k === 'crop' && 'aspect' in out) out.aspect = same(theirs.crop, d.crop) ? d.aspect : 'custom';
  }
  return out;
}

/** Reads a preset or a photo's XMP. Returns { name, settings } or null, never throws. */
export function xmpToSettings(xmpText, { width, height } = {}) {
  try {
    const { crs, ezed, tiff } = readProps(xmpText);
    const pair = (a, b) => (num(a) > 0 && num(b) > 0 ? [num(a), num(b)] : null);
    const size = pair(ezed.PhotoWidth, ezed.PhotoHeight) || pair(width, height)
      || pair(tiff.ImageWidth, tiff.ImageLength) || [1, 1];
    let settings = null;
    if (typeof ezed.Settings === 'string') {
      try {
        const own = JSON.parse(ezed.Settings);
        if (own && typeof own === 'object' && !Array.isArray(own)) settings = reconcile(sanitize(own), crs, { size });
      } catch { /* damaged copy: use the Adobe values */ }
    }
    if (!settings) {
      const own = {};
      for (const [key, tag] of OWN) if (ezed[tag] !== undefined) own[key] = key === 'aspect' ? first(ezed[tag]) : num(ezed[tag]);
      const extra = sanitize(own);
      settings = { ...fromCrs(crs, { size, rot90: extra.rot90 || 0 }), ...extra };
    }
    if (!Object.keys(settings).length) return null;
    return { name: cleanName(first(ezed.Name)) || cleanName(first(crs.Name)), settings };
  } catch {
    return null;
  }
}

// -------------------------------------------------------------- XML reader

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (t) => (t.includes('&') ? t.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,4});/gi, (all, e) => {
  if (e[0] !== '#') return ENTITIES[e] ?? all;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : '';
}) : t);

// Tolerant: a cut-off file gives the tree up to that point. Every step moves
// forward, so the time is linear in the size of the text.
function parseXml(text) {
  const root = { tag: '', attrs: [], kids: [], text: '', ns: { xml: XMLNS } };
  const stack = [root], len = text.length;
  const nameRe = /[^\s\/>=<"']+/y, spaceRe = /\s*/y;
  const skip = (at) => { spaceRe.lastIndex = at; spaceRe.exec(text); return spaceRe.lastIndex; };
  let i = 0;
  while (i < len) {
    const top = stack[stack.length - 1], lt = text.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i) top.text += unescape(text.slice(i, lt));
    let end;
    if (text.startsWith('<!--', lt)) end = text.indexOf('-->', lt + 4) + 2;
    else if (text.startsWith('<![CDATA[', lt)) {
      end = text.indexOf(']]>', lt) + 2;
      if (end > 1) top.text += text.slice(lt + 9, end - 2);
    } else if (text[lt + 1] === '?') end = text.indexOf('?>', lt) + 1;
    else if (text[lt + 1] === '!') end = text.indexOf('>', lt);
    else if (text[lt + 1] === '/') {
      end = text.indexOf('>', lt);
      if (end < 0) break;
      const tag = text.slice(lt + 2, Math.min(end, lt + 200)).trim();
      for (let d = stack.length - 1; d > 0; d--) if (stack[d].tag === tag) { stack.length = d; break; }
    } else {
      nameRe.lastIndex = lt + 1;
      const m = nameRe.exec(text);
      if (!m) { i = lt + 1; continue; }
      const node = { tag: m[0], attrs: [], kids: [], text: '', ns: top.ns };
      let at = nameRe.lastIndex, names = 0;
      for (;;) {
        at = skip(at);
        nameRe.lastIndex = at;
        const a = nameRe.exec(text);
        if (!a) break;
        at = skip(nameRe.lastIndex);
        if (text[at] !== '=') continue;
        at = skip(at + 1);
        const q = text[at];
        if (q !== '"' && q !== "'") continue;
        const close = text.indexOf(q, at + 1);
        if (close < 0) return root;
        const value = unescape(text.slice(at + 1, close));
        if (a[0].startsWith('xmlns:')) {
          if (names++ < 100) node.ns = { ...node.ns, [a[0].slice(6)]: value };
        } else node.attrs.push([a[0], value]);
        at = close + 1;
      }
      end = text.indexOf('>', at);
      if (end < 0) break;
      top.kids.push(node);
      if (text[end - 1] !== '/') {
        if (stack.length > 200) break;
        stack.push(node);
      }
    }
    if (end < lt + 1) break; // the closing part was not found
    i = end + 1;
  }
  return root;
}

const PREFIX = { crs: CRS, ezed: EZED, rdf: RDF, tiff: TIFF };
function resolve(tag, ns) {
  const c = tag.indexOf(':');
  if (c < 0) return ['', tag];
  const p = tag.slice(0, c);
  return [(Object.hasOwn(ns, p) ? ns[p] : PREFIX[p]) || '', tag.slice(c + 1)];
}

// The properties of the photo or preset itself. Structures inside it, such as
// a profile (crs:Look) or a mask, have settings of their own and are left out.
function readProps(text) {
  const props = { [CRS]: Object.create(null), [EZED]: Object.create(null), [TIFF]: Object.create(null) };
  const result = { crs: props[CRS], ezed: props[EZED], tiff: props[TIFF] };
  if (typeof text !== 'string' || text.length > MAX_TEXT) return result;
  const is = (node, local) => { const r = resolve(node.tag, node.ns); return r[1] === local && r[0] === RDF; };
  let level = [parseXml(text)], found = [];
  while (level.length && !found.length) { // the outermost rdf:Description elements
    const next = [];
    for (const n of level) for (const k of n.kids) (is(k, 'Description') ? found : next).push(k);
    level = next;
  }
  for (const node of found) {
    for (const [tag, value] of node.attrs) {
      const [uri, local] = resolve(tag, node.ns);
      if (props[uri]) props[uri][local] ??= value;
    }
    for (const kid of node.kids) {
      const [uri, local] = resolve(kid.tag, kid.ns);
      if (!props[uri]) continue;
      const list = kid.kids.find((k) => is(k, 'Seq') || is(k, 'Alt') || is(k, 'Bag'));
      if (list) props[uri][local] ??= list.kids.filter((k) => is(k, 'li')).map((k) => k.text.trim());
      else if (!kid.kids.length && kid.text.trim()) props[uri][local] ??= kid.text.trim();
    }
  }
  return result;
}

// ------------------------------------------------------------- lrtemplate

// Reads one Lua value. Tables become { list: [...], map: {...} }.
function parseLua(text, start) {
  let i = start;
  const token = /\s*(?:--[^\n]*\n\s*)*(?:("(?:[^"\\]|\\[^])*")|([A-Za-z_]\w*)|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|([{}\[\]=,;]))/y;
  const next = () => {
    token.lastIndex = i;
    const m = token.exec(text);
    if (!m) throw new Error('lrtemplate: unexpected text');
    i = token.lastIndex;
    if (m[1]) return { t: 'value', v: m[1].slice(1, -1).replace(/\\([^])/g, (_, c) => (c === 'n' ? '\n' : c)) };
    if (m[2]) return { t: 'name', v: m[2] };
    if (m[3]) return { t: 'value', v: Number(m[3]) };
    return { t: m[4] };
  };
  const plain = (k) => (k.t === 'name' ? (k.v === 'true' ? true : k.v === 'false' ? false : undefined) : k.v);
  const table = (depth) => {
    if (depth > 60) throw new Error('lrtemplate: too deep');
    const out = { list: [], map: Object.create(null) };
    const read = (k) => (k.t === '{' ? table(depth + 1) : plain(k));
    for (let k = next(); k.t !== '}'; k = next()) {
      if (k.t === ',' || k.t === ';') continue;
      if (k.t === '[') {
        const key = next().v;
        next(); next(); // ] =
        out.map[key] = read(next());
        continue;
      }
      if (k.t === 'name') {
        const before = i;
        if (next().t === '=') { out.map[k.v] = read(next()); continue; }
        i = before;
      }
      out.list.push(read(k));
    }
    return out;
  };
  if (next().t !== '{') throw new Error('lrtemplate: no table');
  return table(0);
}

/** Reads an old Lightroom preset (.lrtemplate). Returns { name, settings } or null, never throws. */
export function lrtemplateToSettings(text) {
  try {
    if (typeof text !== 'string' || text.length > MAX_TEXT) return null;
    const m = /(?:^|\n)\s*s\s*=\s*(?=\{)/.exec(text.slice(0, 4096));
    if (!m) return null;
    const { map } = parseLua(text, m.index + m[0].length);
    const s = map.value?.map?.settings?.map;
    if (!s) return null;
    const flat = Object.create(null);
    for (const k of Object.keys(s)) {
      const v = s[k];
      if (v && typeof v === 'object') flat[k] = v.list;
      else if (v !== undefined) flat[k] = v;
    }
    const settings = fromCrs(flat, { size: [1, 1] });
    if (!Object.keys(settings).length) return null;
    // Built-in names look like $$$/AgDevelop/Path=Shown name
    const title = [map.title, map.internalName].find((v) => typeof v === 'string' && v) || '';
    return { name: cleanName(title.replace(/^\$\$\$[^=]*=/, '')), settings };
  } catch {
    return null;
  }
}
