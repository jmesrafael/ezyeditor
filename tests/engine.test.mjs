import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { frameToSource, apply, cropInside, fitCrop, cropForAspect, outputSize } from '../js/engine/geometry.js';
import { defaults, merge, pick, scaled, modifiedGroups, GROUPS } from '../js/settings.js';
import { resize, sharpenForScreen } from '../js/save/resize.js';
import { planSize, compose } from '../js/save/fit.js';
import { init, encode, likeness, jpeg } from '../js/save/codec.js';
import { srgbProfile } from '../js/save/icc.js';
import decoder from '../vendor/jpeg/mozjpeg_dec.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const file = (p) => fs.readFileSync(new URL('../vendor/' + p, import.meta.url));
init({ encWasm: file('jpeg/mozjpeg_enc.wasm'), decWasm: file('jpeg/mozjpeg_dec.wasm'), pngWasm: file('oxipng/squoosh_oxipng_bg.wasm') });

/** A photo-like test picture: gradients, texture, noise and hard edges. */
function picture(w, h, grain = 3) {
  const data = new Uint8ClampedArray(w * h * 4); let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, t = Math.sin(x / 9) * Math.cos(y / 13) * 26 + (rnd() - 0.5) * grain, box = x > w * 0.3 && x < w * 0.55 && y > h * 0.4 ? 70 : 0;
    data[i] = 70 + x / w * 130 + t - box; data[i + 1] = 90 + y / h * 90 + t * 0.8 - box; data[i + 2] = 180 - x / w * 90 + t * 0.6 - box; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}

test('an unedited photo maps onto itself', () => {
  const m = frameToSource(defaults(), 4000, 3000);
  for (const [x, y] of [[0, 0], [1, 0], [0.3, 0.8]]) { const [u, v] = apply(m, x, y); near(u, x); near(v, y); }
});
test('a quarter turn clockwise moves the top-left corner to the top-right', () => {
  const s = { ...defaults(), rot90: 1 }, [u, v] = apply(frameToSource(s, 4000, 3000), 1, 0);
  near(u, 0); near(v, 0); assert.deepEqual(outputSize(s, 4000, 3000), [3000, 4000]);
});
test('quarter turns keep the whole photo', () => {
  for (let r = 0; r < 4; r++) assert.deepEqual(cropForAspect({ ...defaults(), rot90: r }, 4000, 3000), { x: 0, y: 0, w: 1, h: 1 });
});
test('straightening and perspective never leave empty corners', () => {
  const edits = [{ angle: 12 }, { angle: -45 }, { geoVertical: 80 }, { geoHorizontal: -100, angle: 8 }, { geoScale: 60, geoX: 40 }, { geoVertical: -60, geoRotate: 7, rot90: 1, geoY: -100 }];
  for (const e of edits) for (const aspect of ['original', '1:1', '9:16']) {
    const s = { ...defaults(), ...e, aspect }, c = cropForAspect(s, 4000, 3000), note = JSON.stringify([e, aspect, c]);
    assert.ok(cropInside(c, frameToSource(s, 4000, 3000)), note); assert.ok(c.w > 0.05, note);
  }
});
test('crop shapes are exact, and a good crop is left alone', () => {
  const [w, h] = outputSize({ ...defaults(), crop: cropForAspect(defaults(), 4000, 3000, '4:5') }, 4000, 3000); near(w / h, 0.8, 0.001);
  const c = { x: 0.2, y: 0.2, w: 0.5, h: 0.4, manual: true }; assert.deepEqual(fitCrop(c, defaults(), 4000, 3000), c);
});

test('copy takes only the chosen groups, paste keeps the rest', () => {
  const a = { ...defaults(), exposure: 1, temp: 20, vignette: -30 }, b = { ...defaults(), exposure: -1, temp: -5, grain: 40 }, r = merge(b, pick(a, ['light', 'vignette']));
  assert.deepEqual([r.exposure, r.vignette, r.temp, r.grain], [1, -30, -5, 40]); assert.deepEqual(modifiedGroups(a), ['light', 'wb', 'vignette']);
});
test('every setting belongs to exactly one copy group', () => {
  const k = GROUPS.flatMap((g) => g.keys); assert.equal(new Set(k).size, k.length); assert.deepEqual([...k].sort(), Object.keys(defaults()).sort());
});
test('preset amount scales the edit', () => {
  const p = { exposure: 1, curve: [[0, 20], [255, 255]], vigFeather: 80, vignette: -80 }, h = scaled(p, 50);
  assert.equal(h.exposure, 0.5); assert.deepEqual(h.curve[0], [0, 10]); assert.equal(h.vigFeather, 80); assert.equal(scaled(p, 200).vignette, -100); assert.equal(scaled(p, 0).exposure, 0);
});

test('resizing keeps flat colours', () => {
  const img = picture(600, 400), r = resize({ ...img, data: new Uint8ClampedArray(img.data).fill(137) }, 150, 100); assert.equal(r.data.length, 60000); sharpenForScreen(r);
  for (let i = 0; i < 60000; i += 4) assert.ok(Math.abs(r.data[i] - 137) <= 1);
});
test('social templates give exact sizes', () => {
  const img = picture(900, 600);
  for (const [size, w, h] of [['ig-story', 1080, 1920], ['fb-story', 1080, 1920], ['ig-square', 1080, 1080], ['ig-portrait', 1080, 1350]]) for (const fit of ['fill', 'fit']) {
    const o = compose(img, planSize(900, 600, { size, fit })); assert.deepEqual([o.width, o.height, o.data.length], [w, h, w * h * 4]);
  }
  const fb = (W, H) => { const p = planSize(W, H, { size: 'fb-photo' }); return [p.w, p.h]; };
  assert.deepEqual(fb(6000, 4000), [2048, 1365]); assert.deepEqual(fb(800, 600), [800, 600]);
});

test('smart JPG looks the same and is smaller', async () => {
  const img = picture(1000, 700), r = await encode(img, { format: 'jpg' }), q95 = await jpeg(img, 95);
  const d = (await decoder({ noInitialRun: true, wasmBinary: file('jpeg/mozjpeg_dec.wasm') })).decode(r.bytes, false), s = likeness(img.data, d.data, 1000, 700);
  console.log(`    quality ${r.quality}: ${r.bytes.length} bytes, quality 95: ${q95.length} bytes, likeness ${s.mean.toFixed(4)}, worst areas ${s.low.toFixed(4)}`);
  assert.ok(s.mean > 0.97); assert.ok(r.bytes.length < q95.length); assert.equal(d.width, 1000);
});
test('saved JPG carries an sRGB profile and no camera data', async () => {
  const t = Buffer.from((await encode(picture(300, 200))).bytes).toString('latin1'), icc = srgbProfile();
  assert.ok(t.includes('ICC_PROFILE') && t.includes('sRGB')); assert.ok(!t.includes('Exif')); assert.equal(icc.length, new DataView(icc.buffer).getUint32(0));
});
test('PNG is lossless and marked sRGB', async () => {
  const W = 200, H = 150, img = picture(W, H), b = Buffer.from((await encode(img, { format: 'png' })).bytes), idat = []; let type;
  assert.equal(b.toString('latin1', 37, 41), 'sRGB');
  for (let at = 8; at < b.length;) {
    const n = b.readUInt32BE(at), t = b.toString('latin1', at + 4, at + 8); assert.equal(zlib.crc32(b.subarray(at + 4, at + 8 + n)), b.readUInt32BE(at + 8 + n), t);
    if (t === 'IDAT') idat.push(b.subarray(at + 8, at + 8 + n)); if (t === 'IHDR') type = b[at + 17]; at += 12 + n;
  }
  assert.ok(type === 2 || type === 6); const raw = zlib.inflateSync(Buffer.concat(idat)), c = type === 6 ? 4 : 3, st = W * c, o = Buffer.alloc(st * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < st; x++) {
    const A = x >= c ? o[y * st + x - c] : 0, B = y ? o[(y - 1) * st + x] : 0, C = y && x >= c ? o[(y - 1) * st + x - c] : 0, p = A + B - C, pa = Math.abs(p - A), pb = Math.abs(p - B), pc = Math.abs(p - C);
    o[y * st + x] = raw[y * (st + 1) + 1 + x] + [0, A, B, (A + B) >> 1, pa <= pb && pa <= pc ? A : pb <= pc ? B : C][raw[y * (st + 1)]];
  }
  for (let i = 0; i < W * H; i++) for (let k = 0; k < 3; k++) assert.equal(o[i * c + k], img.data[i * 4 + k]);
});
