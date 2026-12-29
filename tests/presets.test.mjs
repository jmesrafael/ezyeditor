// node --test tests/presets.test.mjs
import { newMask, newPart, blankAdj, cleanMasks, MAX_MASKS } from '../js/masks.js';
import { withProfile } from '../js/profiles.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { clone, defaults } from '../js/settings.js';
import { kelvinToTemp, lrtemplateToSettings, sanitize, settingsToXmp, tempToKelvin, xmpToSettings } from '../js/presets/xmp.js';
import { readDng, writeDng } from '../js/presets/dng.js';
import { importPresetFile } from '../js/presets/import.js';

// Every setting, with a value that is not the default. Whole numbers where
// Adobe stores whole numbers, so the Adobe values alone give the same back.
const EDIT = {
  exposure: 0.35, contrast: 12, highlights: -40, shadows: 33, whites: 5, blacks: -8,
  curve: [[0, 10], [64, 50], [128, 140], [255, 250]],
  temp: 18, tint: -7, vibrance: 20, saturation: -5,
  mixHue: [1, -2, 3, -4, 5, -6, 7, -8], mixSat: [10, 20, 30, 40, -10, -20, -30, -40], mixLum: [-1, 2, -3, 4, -5, 6, -7, 8],
  gradeShadowHue: 210, gradeShadowSat: 15, gradeShadowLum: -10, gradeHighHue: 45, gradeHighSat: 20, gradeHighLum: 5,
  texture: 10, clarity: -12, dehaze: 8, glow: 25,
  vignette: -20, vigMidpoint: 40, vigFeather: 60, vigRoundness: -15, vigHighlights: 30,
  grain: 22, grainSize: 30, grainRough: 45,
  sharpen: 60, sharpRadius: 1.4, sharpDetail: 30, sharpMask: 20,
  noise: 15, noiseDetail: 40, noiseContrast: 10, colorNoise: 25, colorNoiseDetail: 45, colorNoiseSmooth: 55,
  distortion: -9, lensVignette: 14, fringe: 35,
  geoVertical: -11, geoHorizontal: 6, geoRotate: 1.5, geoAspect: 3, geoScale: 110, geoX: -2.25, geoY: 4.5,
  rot90: 1, angle: -3.5, aspect: '4:5', crop: { x: 0.1, y: 0.2, w: 0.6, h: 0.5 },
};
const OWN_ONLY = ['glow', 'fringe', 'rot90', 'aspect'];

const without = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const noCopy = (xmp) => xmp.replace(/\s+ezed:Settings="[^"]*"/, '');
const adobeOnly = (xmp) => xmp.replace(/\s+(xmlns:)?ezed(:\w+)?="[^"]*"/g, '');
const asElements = (xmp) => {
  let kids = '';
  const text = xmp.replace(/\s+crs:(\w+)="([^"]*)"/g, (_, k, v) => { kids += `<crs:${k}>${v}</crs:${k}>`; return ''; });
  return text.replace('</rdf:Description>', kids + '</rdf:Description>');
};
function near(actual, expected, eps, path = '') {
  if (typeof expected === 'number') return assert.ok(Math.abs(actual - expected) <= eps, `${path}: ${actual} != ${expected}`);
  if (expected && typeof expected === 'object') {
    assert.deepEqual(Object.keys(actual ?? {}).sort(), Object.keys(expected).sort(), path);
    for (const k of Object.keys(expected)) near(actual[k], expected[k], eps, `${path}.${k}`);
  } else assert.equal(actual, expected, path);
}

function photo(width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, p += 4) {
      data[p] = x * 255 / (width - 1); data[p + 1] = y * 255 / (height - 1); data[p + 2] = (x * 7 + y * 3) % 256; data[p + 3] = 255;
    }
  }
  return { data, width, height };
}
// The headers of a JPEG; enough for every size and kind check
const fakeJpeg = (w, h, sof = 0xC0) => new Uint8Array([
  0xFF, 0xD8, 0xFF, sof, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xFF, 0xDA, 0, 2, 0xFF, 0xD9]);

// Settings Adobe has no simple field for. They travel in our exact copy.
const FULL = {
  ...EDIT, profile: 'film', profileAmount: 60, lensBlur: 40, lensFocus: 70, lensRange: 30,
  masks: [{ ...newMask('radial', [], { cx: 0.25, angle: 12 }), name: 'Face', invert: true, amount: 80, adj: { ...blankAdj(), exposure: 0.55, noise: 20 } },
    { ...newMask('subject'), parts: [newPart('subject'), newPart('brush', 'subtract', { strokes: [{ size: 0.05, feather: 30, flow: 80, erase: false, pts: [[0.1, 0.2], [0.15, 0.25]] }] }),
      newPart('color', 'intersect', { samples: [[10, 200, 30]] }), newPart('object', 'add', { box: [0.1, 0.1, 0.5, 0.6], points: [[0.2, 0.3, 1]] })] }],
};

test('FULL covers every setting', () => {
  assert.deepEqual(Object.keys(FULL).sort(), Object.keys(defaults()).sort());
  for (const k of Object.keys(FULL)) assert.notDeepEqual(FULL[k], defaults()[k], k);
});

test('profiles: worked into the Adobe values, black and white stays black and white', () => {
  const read = (s) => xmpToSettings(adobeOnly(settingsToXmp(s, { name: 'x' }))).settings;
  assert.equal(read({ profile: 'mono', saturation: 60 }).saturation, -100);
  assert.equal(read({ profile: 'vivid', profileAmount: 50, contrast: 10 }).contrast, 18);
  assert.deepEqual(withProfile({ profile: 'color', contrast: 5 }), { profile: 'color', contrast: 5 });
  // changed in Lightroom afterwards: the profile must not be added a second time
  const x = settingsToXmp({ ...defaults(), profile: 'vivid' }, { forDng: true }).replace(/crs:Contrast2012="[^"]*"/, 'crs:Contrast2012="+40"'), s = xmpToSettings(x).settings;
  assert.equal(s.profile, 'color'); assert.equal(s.contrast, 40); assert.equal(s.vibrance, 28);
});

test('masks Lightroom can hold are written its way, others only in our copy', () => {
  const m = (type, x, adj, more) => ({ ...newMask(type, [], x), adj: { ...blankAdj(), ...adj }, ...more });
  const masks = [m('linear', { x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.4 }, { exposure: -2, hue: 90 }, { amount: 50, name: 'Sky "1"' }), m('radial', { cx: 0.5, cy: 0.5, rx: 0.3, ry: 0.2 }, { clarity: 40 }), m('lum', { lo: 60, hi: 90, feather: 20 }, { noise: 10 }), m('brush', {}, { exposure: 1 }), m('linear', {}, {})];
  const x = settingsToXmp({ ...defaults(), masks }, { forDng: true, width: 3000, height: 2000 }), has = (t) => assert.ok(x.includes(t), t);
  assert.equal(x.split('crs:What="Correction"').length - 1, 3);
  has('crs:LocalExposure2012="-0.25"'); has('crs:LocalHue="0.25"'); has('crs:FullX="0.1"'); has('crs:ZeroY="0.4"'); has('crs:Left="0.3"'); has('crs:Top="0.3"'); has('crs:LumRange="0.500000 0.600000 0.900000 1.000000"'); has('crs:LocalLuminanceNoise="0.1"');
  assert.deepEqual(xmpToSettings(x).settings.masks, masks); assert.equal(xmpToSettings(x).settings.exposure, 0);
  assert.equal(xmpToSettings(adobeOnly(x)).settings.clarity, 0); // local values are not mistaken for global ones
});

test('masks from files: junk is dropped, numbers stay in range', () => {
  assert.deepEqual(cleanMasks('x'), []); assert.deepEqual(cleanMasks([null, 5, {}, { parts: [] }, { parts: [{ type: 'constructor' }] }]), []);
  const [m] = cleanMasks([{ name: 'A\u0000b', amount: 1e9, parts: [{ type: 'linear', op: 'subtract', x1: 'a', y1: -99 }, { type: 'brush', strokes: [{ size: -1, pts: [[0, 0], ['x', 1], [9, 9]] }, 3] }], adj: { exposure: 99, evil: 1 } }]);
  assert.equal(m.name, 'Ab'); assert.equal(m.amount, 200); assert.equal(m.parts[0].op, 'add'); assert.equal(m.parts[0].y1, -3); assert.equal(m.adj.exposure, 4); assert.ok(!('evil' in m.adj));
  assert.deepEqual(m.parts[1].strokes[0].pts, [[0, 0], [2, 2]]); assert.equal(m.parts[1].strokes[0].size, 0.001);
  assert.equal(cleanMasks(Array(50).fill({ parts: [{ type: 'sky' }] })).length, MAX_MASKS);
});

test('each setting alone round-trips exactly, as preset and as photo XMP', () => {
  for (const forDng of [false, true]) {
    for (const source of [FULL, defaults()]) {
      for (const k of Object.keys(source)) {
        const r = xmpToSettings(settingsToXmp({ [k]: source[k] }, { name: 'One', forDng }));
        assert.deepEqual(r, { name: 'One', settings: { [k]: source[k] } }, k);
      }
    }
  }
});

test('all settings together round-trip exactly, also fractions and a difficult name', () => {
  const name = 'Lola\'s <"warm"> & émotion 夕日 📷';
  const odd = { ...clone(FULL), exposure: 0.123456789, contrast: 12.5, temp: 33.3, curve: [[0, 0], [100.25, 90.5], [255, 255]], crop: { x: 0.1, y: 1 / 3, w: 0.9, h: 2 / 3 } };
  for (const s of [FULL, defaults(), odd]) {
    for (const o of [{}, { forDng: true }, { forDng: true, width: 4000, height: 3000 }]) {
      assert.deepEqual(xmpToSettings(settingsToXmp(s, { name, ...o })), { name, settings: s });
    }
  }
});

test('Adobe values alone, as attributes and as elements', () => {
  const expected = without(EDIT, OWN_ONLY);
  for (const forDng of [false, true]) {
    const size = { width: 4000, height: 3000 };
    const edit = { ...EDIT, rot90: 0 };
    const xmp = adobeOnly(settingsToXmp(edit, { name: 'Adobe', forDng, ...size }));
    assert.ok(!/ezed[:=]/.test(xmp));
    for (const text of [xmp, asElements(xmp), xmp.replaceAll('crs:', 'c:').replace('xmlns:crs', 'xmlns:c')]) {
      const r = xmpToSettings(text, size);
      near(r.settings, expected, 0.0001);
      assert.equal(r.name, forDng ? '' : 'Adobe');
    }
  }
});

test('Adobe values plus our own keys, without the exact copy', () => {
  for (const rot90 of [0, 1, 2, 3]) {
    const s = { ...EDIT, rot90 };
    near(xmpToSettings(noCopy(settingsToXmp(s, { forDng: true, width: 4000, height: 3000 }))).settings, s, 0.0001);
  }
});

test('preset fields that Lightroom needs', () => {
  const xmp = settingsToXmp({ exposure: 1, contrast: 0, vignette: -10 }, { name: 'My look' });
  for (const s of ['crs:PresetType="Normal"', 'crs:Cluster=""', 'crs:SupportsAmount="True"', 'crs:SupportsColor="True"', 'crs:HasSettings="True"',
    'crs:ProcessVersion="11.0"', 'crs:Exposure2012="+1.00"', 'crs:Contrast2012="0"', 'crs:PostCropVignetteAmount="-10"', 'crs:PostCropVignetteStyle="1"',
    '<rdf:li xml:lang="x-default">My look</rdf:li>', '<crs:Group>']) assert.ok(xmp.includes(s), s);
  assert.match(xmp, /crs:UUID="[0-9A-F]{32}"/);
  assert.ok(!/Shadows2012|WhiteBalance|Sharpness|HasCrop|ToneCurve/.test(xmp), 'only the keys that were given');
});

test('photo XMP: sharpening and noise reduction are always written, white balance is absolute', () => {
  const plain = settingsToXmp({ exposure: 1 }, { forDng: true });
  for (const s of ['crs:Sharpness="0"', 'crs:ColorNoiseReduction="0"', 'crs:LuminanceSmoothing="0"', 'crs:WhiteBalance="As Shot"']) assert.ok(plain.includes(s), s);
  assert.ok(!/PresetType|crs:Temperature/.test(plain));
  const warm = settingsToXmp({ temp: 50, tint: 0 }, { forDng: true });
  const kelvin = Number(/crs:Temperature="(\d+)"/.exec(warm)[1]);
  assert.ok(kelvin > 6500 && warm.includes('crs:WhiteBalance="Custom"') && warm.includes('crs:Tint="+10"'));
  assert.equal(Math.round(tempToKelvin(0)), 6500);
  for (let t = -100; t <= 100; t++) assert.ok(Math.abs(kelvinToTemp(tempToKelvin(t)) - t) < 1e-9);
});

test('crop follows Adobe: corners of a turned rectangle over the stored photo', () => {
  const read = (s, o) => { const x = settingsToXmp(s, o); return ['Left', 'Top', 'Right', 'Bottom', 'Angle'].map((k) => Number(new RegExp(`crs:Crop${k}="([^"]*)"`).exec(x)[1])); };
  const size = { width: 400, height: 200 };
  near(read({ crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 } }, size), [0.1, 0.2, 0.6, 0.8, 0], 1e-6);
  // Turned 90 degrees clockwise, the top of the picture is the left side of the stored photo
  near(read({ rot90: 1, crop: { x: 0, y: 0, w: 1, h: 0.25 } }, size), [0, 0, 0.25, 1, 0], 1e-6);
  // Photo clockwise by 10 = crop rectangle counter-clockwise by 10
  assert.equal(read({ angle: 10, crop: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 } }, size)[4], -10);
});

test('changes made in Lightroom win over our exact copy, the rest stays exact', () => {
  const s = { ...EDIT, contrast: 12.5 };
  const size = { width: 4000, height: 3000 };
  const xmp = settingsToXmp(s, { forDng: true, ...size })
    .replace(/crs:Exposure2012="[^"]*"/, 'crs:Exposure2012="+1.50"')
    .replace(/crs:HasCrop="True"/, 'crs:HasCrop="False"');
  assert.deepEqual(xmpToSettings(xmp).settings, { ...s, exposure: 1.5, crop: defaults().crop, angle: 0, aspect: 'original' });
  const kelvin = settingsToXmp({ temp: 10, tint: 0 }, { forDng: true }).replace(/crs:Temperature="\d+"/, 'crs:Temperature="5000"');
  near(xmpToSettings(kelvin).settings, { temp: -46.2, tint: 0 }, 0.05);
  const added = settingsToXmp({ exposure: 1 }, { forDng: true }).replace('crs:HasSettings', 'crs:Texture="+9" crs:Clarity2012="0" crs:HasSettings');
  assert.deepEqual(xmpToSettings(added).settings, { exposure: 1, texture: 9 });
});

test('values from other programs: clamped, bad numbers dropped, inner structures ignored', () => {
  const wrap = (attrs, kids = '') => `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/" ${attrs}>${kids}</rdf:Description></rdf:RDF></x:xmpmeta>`;
  const get = (...a) => xmpToSettings(wrap(...a))?.settings;
  assert.deepEqual(get('crs:Exposure2012="+99" crs:Contrast2012="abc" crs:Blacks2012="" crs:Whites2012="Infinity" crs:Shadows2012="-1e9"'), { exposure: 5, shadows: -100 });
  assert.deepEqual(get('crs:IncrementalTemperature="+18" crs:IncrementalTint="-4"'), { temp: 18, tint: -4 });
  assert.deepEqual(get('crs:WhiteBalance="Custom" crs:Temperature="6500" crs:Tint="+10"'), { temp: 0, tint: 0 });
  assert.deepEqual(get('crs:WhiteBalance="Cloudy"'), { temp: 0, tint: 0 });
  assert.deepEqual(get('crs:WhiteBalance="As Shot" crs:Temperature="4300" crs:Tint="+30"'), { temp: 0, tint: 0 });
  assert.deepEqual(get('crs:HueAdjustmentRed="+7"').mixHue, [7, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(get('crs:Exposure2012="+1"', '<crs:Look><rdf:Description crs:Name="Adobe Color" crs:Contrast2012="50"><crs:Parameters><rdf:Description crs:Texture="50"/></crs:Parameters></rdf:Description></crs:Look>'), { exposure: 1 });
  assert.equal(get('crs:Version="13.3"'), undefined);
  assert.equal(get('crs:HasCrop="False"'), undefined);
});

test('damaged copy inside the XMP falls back to the Adobe values', () => {
  const xmp = settingsToXmp({ exposure: 1 }, {}).replace(/ezed:Settings="[^"]*"/, 'ezed:Settings="{oops"');
  assert.deepEqual(xmpToSettings(xmp).settings, { exposure: 1 });
  assert.deepEqual(sanitize({ exposure: 'x', contrast: NaN, mixHue: 5, curve: [[1]], crop: { x: 0 }, aspect: '<b>', __proto__: null, other: 1 }), {});
});

const TEMPLATE = `s = {
	id = "2A5B",
	internalName = "Soft",
	title = "$$$/Presets/Soft=Soft \\"light\\"",
	type = "Develop",
	value = {
		settings = {
			Exposure2012 = 0.5,
			Clarity2012 = -20, -- a note
			ConvertToGrayscale = false,
			HueAdjustmentRed = 4,
			ToneCurveName2012 = "Custom",
			ToneCurvePV2012 = { 0, 0, 128, 140, 255, 255, },
			["Vibrance"] = 12,
		},
		uuid = "77",
	},
	version = 0,
}
`;

test('lrtemplate', () => {
  const r = lrtemplateToSettings(TEMPLATE);
  assert.equal(r.name, 'Soft "light"');
  assert.deepEqual(r.settings, { exposure: 0.5, clarity: -20, vibrance: 12, mixHue: [4, 0, 0, 0, 0, 0, 0, 0], curve: [[0, 0], [128, 140], [255, 255]] });
  const old = lrtemplateToSettings('s = { title = "Old", value = { settings = { Exposure = 1, Contrast = 35 } } }');
  assert.deepEqual(old.settings, { exposure: 1, contrast: 10 });
});

test('junk and cut-off input never throws and never hangs', () => {
  const xmp = settingsToXmp(FULL, { name: 'x', forDng: true });
  const dng = writeDng({ ...photo(40, 30), settings: EDIT });
  const start = Date.now();
  for (const bad of [undefined, null, 5, '', '<', '<a', '<!--', '<rdf:Description crs:', '</', '{}', '\0\0', '<a '.repeat(5000), '<a>'.repeat(50000), '<a b="'.repeat(5000)]) {
    assert.equal(xmpToSettings(bad), null);
    assert.equal(lrtemplateToSettings(bad), null);
  }
  assert.equal(lrtemplateToSettings('s = ' + '{'.repeat(100000)), null);
  for (let i = 0; i < xmp.length; i += 7) xmpToSettings(xmp.slice(0, i));
  for (let i = 0; i < TEMPLATE.length; i++) lrtemplateToSettings(TEMPLATE.slice(0, i));
  const enc = new TextEncoder();
  let seed = 1;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF; return seed % n; };
  const headerEnd = dng.length - 40 * 30 * 3;
  for (let i = 0; i < 3000; i++) {
    const cut = dng.slice(0, i % 2 ? dng.length : rnd(dng.length));
    for (let k = 0; k < 8 && cut.length; k++) cut[8 + rnd(Math.min(headerEnd, cut.length))] = rnd(256);
    importPresetFile('a.dng', cut)?.settings;
    readDng(cut)?.pixels?.();
  }
  for (const t of ['{"settings":{"exposure":', '[]', '{}', 'null', '<?xml']) assert.equal(importPresetFile('a', enc.encode(t)), null);
  assert.ok(Date.now() - start < 60000);
});

// ---- DNG structure, read here without the module's own reader
function tags(b, at) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = v.getUint16(at, true), out = new Map();
  const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 10: 8, 11: 4 };
  let last = -1;
  for (let i = 0; i < n; i++) {
    const p = at + 2 + i * 12, tag = v.getUint16(p, true), type = v.getUint16(p + 2, true), count = v.getUint32(p + 4, true);
    assert.ok(tag > last, 'tags are in ascending order');
    last = tag;
    const s = size[type], start = s * count <= 4 ? p + 8 : v.getUint32(p + 8, true);
    assert.ok(start % 2 === 0 && start + s * count <= b.length, `tag ${tag} is inside the file`);
    out.set(tag, Array.from({ length: Math.min(count, 5000) }, (_, k) => {
      const q = start + k * s;
      return type === 3 ? v.getUint16(q, true) : type === 4 ? v.getUint32(q, true) : type === 11 ? v.getFloat32(q, true)
        : type === 5 ? v.getUint32(q, true) / v.getUint32(q + 4, true) : type === 10 ? v.getInt32(q, true) / v.getInt32(q + 4, true) : b[q];
    }));
  }
  assert.equal(v.getUint32(at + 2 + n * 12, true), 0, 'no next directory');
  return out;
}

test('DNG structure', () => {
  const p = photo(700, 1100); // 2.3 MB of pixels: more than one strip
  const jpeg = fakeJpeg(350, 550);
  const b = writeDng({ ...p, settings: EDIT, name: 'Test', previewJpeg: jpeg, previewWidth: 350, previewHeight: 550, copyright: '© Me' });
  assert.deepEqual([...b.slice(0, 8)], [0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  const i0 = tags(b, 8), sub = tags(b, i0.get(330)[0]);
  const is = (ifd, want) => { for (const [t, v] of Object.entries(want)) assert.deepEqual(ifd.get(Number(t)), v, 'tag ' + t); };
  is(i0, { 254: [1], 256: [350], 257: [550], 259: [7], 262: [6], 274: [1], 530: [2, 2], 50706: [1, 4, 0, 0], 50707: [1, 1, 0, 0], 50728: [1, 1, 1], 50778: [21], 50940: [0, 0, 1, 1] });
  is(sub, { 254: [0], 256: [700], 257: [1100], 258: [8, 8, 8], 259: [1], 262: [34892], 277: [3], 50714: [0, 0, 0], 50717: [65535, 65535, 65535], 50719: [0, 0], 50720: [700, 1100], 50829: [0, 0, 1100, 700] });
  assert.deepEqual(b.slice(i0.get(273)[0], i0.get(273)[0] + i0.get(279)[0]), jpeg);
  const lut = sub.get(50712);
  assert.ok(lut.length === 256 && lut[0] === 0 && lut[255] === 65535 && lut.every((x, i) => !i || x > lut[i - 1]));
  assert.ok(sub.get(273).length > 1);
  assert.equal(sub.get(279).reduce((a, x) => a + x), 700 * 1100 * 3);
  assert.equal(sub.get(273).at(-1) + sub.get(279).at(-1), b.length);
  // The colour matrix takes D65 to neutral, as AsShotNeutral says
  const m = i0.get(50721), D65 = [0.95047, 1, 1.08883];
  for (let r = 0; r < 3; r++) near(m[r * 3] * D65[0] + m[r * 3 + 1] * D65[1] + m[r * 3 + 2] * D65[2], 1, 1e-4);
});

test('DNG round trip: settings, name, preview and pixels', () => {
  const p = photo(301, 203), jpeg = fakeJpeg(120, 80);
  const r = readDng(writeDng({ ...p, settings: FULL, name: 'Sunset', previewJpeg: jpeg }));
  assert.deepEqual(r.settings, FULL);
  assert.equal(r.name, 'Sunset');
  assert.deepEqual([r.width, r.height, r.previewWidth, r.previewHeight, r.orientation], [301, 203, 120, 80, 1]);
  assert.deepEqual(r.preview, jpeg);
  assert.deepEqual(r.pixels(), p.data);
  // No preview, or one that DNG does not allow: a thumbnail, never a broken file
  for (const previewJpeg of [null, fakeJpeg(120, 80, 0xC2), new Uint8Array(10)]) {
    const f = writeDng({ ...p, settings: {}, previewJpeg });
    const i0 = tags(f, 8);
    assert.deepEqual([i0.get(262)[0], i0.get(259)[0], i0.get(256)[0], i0.get(279)[0]], [2, 1, 256, 256 * 173 * 3]);
    assert.deepEqual(readDng(f).pixels(), p.data);
    assert.equal(readDng(f).preview, null);
  }
  assert.deepEqual(readDng(writeDng(photo(1, 1))).pixels(), photo(1, 1).data);
  assert.throws(() => writeDng({ data: p.data, width: 5000, height: 5000 }), /not enough/);
});

test('reads big-endian files, the largest shown preview, and stops at loops', () => {
  const xmp = new TextEncoder().encode(settingsToXmp({ exposure: 1.25 }, { name: 'BE', forDng: true }));
  const small = fakeJpeg(160, 120), big = fakeJpeg(1600, 1200, 0xC2), lossless = fakeJpeg(6000, 4000, 0xC3);
  const b = new Uint8Array(2000 + xmp.length + 200), v = new DataView(b.buffer);
  const put = (at, data) => { b.set(data, at); return [at, data.length]; };
  const X = put(2000, xmp), S = put(600, small), B = put(700, big), L = put(800, lossless);
  const ifd = (at, list, next) => {
    v.setUint16(at, list.length);
    list.forEach(([tag, type, count, value], i) => {
      const p = at + 2 + i * 12;
      v.setUint16(p, tag); v.setUint16(p + 2, type); v.setUint32(p + 4, count);
      if (type === 3) v.setUint16(p + 8, value); else v.setUint32(p + 8, value);
    });
    v.setUint32(at + 2 + list.length * 12, next);
  };
  const image = (nsf, w, h, photometric, [at, n]) => [[254, 4, 1, nsf], [256, 4, 1, w], [257, 4, 1, h], [259, 3, 1, 7], [262, 3, 1, photometric], [273, 4, 1, at], [279, 4, 1, n]];
  b.set([0x4D, 0x4D, 0, 42, 0, 0, 0, 8]);
  v.setUint32(500, 200); v.setUint32(504, 350); v.setUint32(508, 8);
  ifd(8, [...image(1, 160, 120, 6, S), [330, 4, 3, 500], [700, 1, X[1], X[0]]], 8); // next points to itself
  ifd(200, image(0, 6000, 4000, 32803, L), 0);
  ifd(350, image(1, 1600, 1200, 6, B), 200);
  const r = readDng(b);
  assert.deepEqual([r.name, r.settings, r.previewWidth, r.previewHeight, r.width, r.height, r.pixels], ['BE', { exposure: 1.25 }, 1600, 1200, 6000, 4000, null]);
  assert.deepEqual(r.preview, big);
});

test('importPresetFile goes by content', () => {
  const enc = new TextEncoder(), s = { exposure: 1, contrast: 5 };
  const xmp = settingsToXmp(s, { name: 'X' });
  assert.deepEqual(importPresetFile('wrong.jpg', enc.encode(xmp)), { name: 'X', settings: s, preview: null });
  assert.deepEqual(importPresetFile('x', new Uint8Array([0xFF, 0xFE, ...new Uint8Array(new Uint16Array(Array.from(xmp, (c) => c.charCodeAt(0))).buffer)])).settings, s);
  assert.equal(importPresetFile('a.lrtemplate', enc.encode(TEMPLATE)).settings.exposure, 0.5);
  assert.deepEqual(importPresetFile('C:\\p\\My look.json', enc.encode(JSON.stringify({ settings: { ...s, bad: 1 } }))), { name: 'My look', settings: s, preview: null });
  const jpeg = fakeJpeg(20, 10), dng = writeDng({ ...photo(20, 10), settings: s, previewJpeg: jpeg });
  assert.deepEqual(importPresetFile('Look.dng', dng.buffer), { name: 'Look', settings: s, preview: jpeg });
  assert.equal(importPresetFile('a.txt', enc.encode('hello')), null);
  assert.equal(importPresetFile('', new Uint8Array(0)), null);
});
