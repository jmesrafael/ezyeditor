// The edit of a photo is one plain object. Undo, versions, presets, copy/paste
// and DNG export all use this same shape. The original photo is never changed.

export const COLORS = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'];

const zero8 = () => [0, 0, 0, 0, 0, 0, 0, 0];

export function defaults() {
  return {
    // Color profile: the look everything else is built on, amount 0..200
    profile: 'color', profileAmount: 100,
    // Light. exposure is in stops (-5..5), the rest -100..100
    exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
    // Light Curve: points [input, output], 0..255, sorted by input
    curve: [[0, 0], [255, 255]],
    // Color, -100..100. temp and tint are relative to the photo as opened
    temp: 0, tint: 0, vibrance: 0, saturation: 0,
    // Color Mix, -100..100, in the order of COLORS
    mixHue: zero8(), mixSat: zero8(), mixLum: zero8(),
    // Color Grading: hue 0..360, sat 0..100, lum -100..100
    gradeShadowHue: 0, gradeShadowSat: 0, gradeShadowLum: 0,
    gradeHighHue: 0, gradeHighSat: 0, gradeHighLum: 0,
    // Effects
    texture: 0, clarity: 0, dehaze: 0, glow: 0,
    vignette: 0, vigMidpoint: 50, vigFeather: 50, vigRoundness: 0, vigHighlights: 0,
    grain: 0, grainSize: 25, grainRough: 50,
    // Detail. sharpen 0..150, sharpRadius 0.5..3, the rest 0..100
    sharpen: 0, sharpRadius: 1, sharpDetail: 25, sharpMask: 0,
    noise: 0, noiseDetail: 50, noiseContrast: 0,
    colorNoise: 0, colorNoiseDetail: 50, colorNoiseSmooth: 50,
    // Lens Blur 0..100. lensX, lensY: middle of the sharp area on the photo (0..1), lensSize: how large it is
    lensBlur: 0, lensX: 0.5, lensY: 0.5, lensSize: 40,
    // Optics (manual lens correction), -100..100. fringe 0..100
    distortion: 0, lensVignette: 0, fringe: 0,
    // Masks, see masks.js
    masks: [],
    // Geometry, -100..100. geoRotate -10..10 degrees, geoScale 50..150
    geoVertical: 0, geoHorizontal: 0, geoRotate: 0, geoAspect: 0, geoScale: 100, geoX: 0, geoY: 0,
    // Crop. rot90 is quarter turns clockwise, angle -45..45 degrees,
    // crop is a 0..1 rectangle of the turned photo
    rot90: 0, angle: 0, aspect: 'original', crop: { x: 0, y: 0, w: 1, h: 1 },
  };
}

// Groups used by Copy settings and Create preset. `on` = ticked by default.
export const GROUPS = [
  { id: 'profile', name: 'Profile', on: true, keys: ['profile', 'profileAmount'] },
  { id: 'light', name: 'Light', on: true, keys: ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'] },
  { id: 'curve', name: 'Light Curve', on: true, keys: ['curve'] },
  { id: 'wb', name: 'White balance', on: true, keys: ['temp', 'tint'] },
  { id: 'color', name: 'Vibrance and Saturation', on: true, keys: ['vibrance', 'saturation'] },
  { id: 'mix', name: 'Color Mix', on: true, keys: ['mixHue', 'mixSat', 'mixLum'] },
  { id: 'grading', name: 'Color Grading', on: true, keys: ['gradeShadowHue', 'gradeShadowSat', 'gradeShadowLum', 'gradeHighHue', 'gradeHighSat', 'gradeHighLum'] },
  { id: 'effects', name: 'Effects', on: true, keys: ['texture', 'clarity', 'dehaze', 'glow'] },
  { id: 'vignette', name: 'Vignette', on: true, keys: ['vignette', 'vigMidpoint', 'vigFeather', 'vigRoundness', 'vigHighlights'] },
  { id: 'grain', name: 'Grain', on: true, keys: ['grain', 'grainSize', 'grainRough'] },
  { id: 'detail', name: 'Detail', on: true, keys: ['sharpen', 'sharpRadius', 'sharpDetail', 'sharpMask', 'noise', 'noiseDetail', 'noiseContrast', 'colorNoise', 'colorNoiseDetail', 'colorNoiseSmooth'] },
  { id: 'lensblur', name: 'Lens Blur', on: true, keys: ['lensBlur', 'lensX', 'lensY', 'lensSize'] },
  { id: 'masks', name: 'Masking', on: false, keys: ['masks'] },
  { id: 'optics', name: 'Optics', on: false, keys: ['distortion', 'lensVignette', 'fringe'] },
  { id: 'geometry', name: 'Geometry', on: false, keys: ['geoVertical', 'geoHorizontal', 'geoRotate', 'geoAspect', 'geoScale', 'geoX', 'geoY'] },
  { id: 'crop', name: 'Crop', on: false, keys: ['rot90', 'angle', 'aspect', 'crop'] },
];

export const clone = (v) => JSON.parse(JSON.stringify(v));
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Groups whose values differ from an unedited photo. */
export function modifiedGroups(settings) {
  const d = defaults();
  return GROUPS.filter((g) => g.keys.some((k) => !same(settings[k], d[k]))).map((g) => g.id);
}

/** Keeps only the chosen groups: this is what Copy and Create preset store. */
export function pick(settings, groupIds) {
  const out = {};
  for (const g of GROUPS) if (groupIds.includes(g.id)) for (const k of g.keys) out[k] = clone(settings[k]);
  return out;
}

/** Puts a partial set of settings on top of a full one. Unknown keys are ignored. */
export function merge(settings, partial) {
  const out = clone(settings), d = defaults();
  for (const k of Object.keys(partial || {})) if (k in d) out[k] = clone(partial[k]);
  return out;
}

/** Preset strength: amount 0..200 (%), scaled from the unedited value. */
export function scaled(partial, amount) {
  const d = defaults(), t = amount / 100, out = clone(partial);
  const fixed = new Set(['gradeShadowHue', 'gradeHighHue', 'aspect', 'crop', 'rot90', 'angle', 'vigMidpoint', 'vigFeather', 'vigRoundness', 'grainSize', 'grainRough', 'sharpRadius', 'sharpDetail', 'sharpMask', 'noiseDetail', 'noiseContrast', 'colorNoiseDetail', 'colorNoiseSmooth', 'profile', 'lensX', 'lensY', 'lensSize']);
  const lim = (k, v) => k === 'exposure' ? Math.max(-5, Math.min(5, v)) : k === 'geoScale' ? Math.max(50, Math.min(150, v))
    : k === 'geoRotate' ? Math.max(-10, Math.min(10, v)) : k === 'sharpen' ? Math.max(0, Math.min(150, v)) : Math.max(-100, Math.min(100, v));
  for (const k of Object.keys(out)) {
    if (fixed.has(k) || !(k in d)) continue;
    if (k === 'masks') { for (const m of out.masks) m.amount = Math.max(0, Math.min(200, m.amount * t)); continue; }
    if (k === 'profileAmount') { out[k] = Math.max(0, Math.min(200, out[k] * t)); continue; }
    if (k === 'curve') out[k] = out[k].map(([x, y]) => [x, Math.max(0, Math.min(255, x + (y - x) * t))]);
    else if (Array.isArray(out[k])) out[k] = out[k].map((v) => lim(k, v * t));
    else out[k] = lim(k, d[k] + (out[k] - d[k]) * t);
  }
  return out;
}
