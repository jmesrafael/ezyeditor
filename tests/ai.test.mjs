import test from 'node:test'; import assert from 'node:assert/strict';
import * as m from '../js/ai/mask.js'; import { MODELS, modelInfo } from '../js/ai/models.js';

const W = 80, H = 60;
/** Photo with a straight edge at x = 40: dark left, bright right. */
const photo = () => { const a = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) { const v = i % W < 40 ? 40 : 210; a.set([v, v, 255 - v, 255], i * 4); } return a; };
const near = (a, b, e = 1e-4) => assert.ok(Math.abs(a - b) < e, `${a} is not near ${b}`);

test('fitSize keeps the shape and never enlarges', () => {
  assert.deepEqual(m.fitSize(6000, 4000), [1024, 683]); assert.deepEqual(m.fitSize(4000, 6000), [683, 1024]);
  assert.deepEqual(m.fitSize(300, 200), [300, 200]); assert.deepEqual(m.fitSize(20000, 3), [1024, 1]);
});
test('toTensor puts the colours in planes with ImageNet numbers', () => {
  const t = m.toTensor(new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]), 2, 1);
  near(t[0], (1 - 0.485) / 0.229); near(t[1], -0.485 / 0.229); near(t[3], (1 - 0.456) / 0.224); near(t[4], -0.406 / 0.225);
});
test('resizePlane keeps flat areas, corners and the mean', () => {
  assert.ok(m.resizePlane(new Float32Array(12).fill(0.4), 4, 3, 17, 9).every((v) => Math.abs(v - 0.4) < 1e-6));
  const up = m.resizePlane(Float32Array.from([0, 1]), 2, 1, 8, 1); assert.equal(up[0], 0); assert.equal(up[7], 1); near(up.reduce((a, b) => a + b) / 8, 0.5);
});
test('boxMean equals the slow way, also at the borders', () => {
  const s = Float32Array.from({ length: W * H }, (_, i) => Math.sin(i * 12.9898) * 0.5 + 0.5), r = 7, b = m.boxMean(s, W, H, r);
  for (const [x, y] of [[0, 0], [79, 59], [3, 30], [40, 30], [77, 2]]) {
    let t = 0, n = 0; for (let v = Math.max(0, y - r); v <= Math.min(H - 1, y + r); v++) for (let u = Math.max(0, x - r); u <= Math.min(W - 1, x + r); u++) { t += s[v * W + u]; n++; }
    near(b[y * W + x], t / n);
  }
  near(m.boxMean(Float32Array.from([1, 2, 3]), 3, 1, 50)[1], 2); // window larger than the picture
});
test('guidedFilter leaves a flat mask alone', () => {
  assert.ok(m.guidedFilter(photo(), new Float32Array(W * H).fill(0.6), W, H, 6, 1e-4).every((v) => Math.abs(v - 0.6) < 1e-3));
});
test('refineMask moves a blurry, shifted edge onto the edge of the photo', () => {
  const p = Float32Array.from({ length: W * H }, (_, i) => Math.min(1, Math.max(0, (i % W - 43 + 5) / 10))); // soft ramp around x = 43
  const out = m.refineMask(photo(), p, W, H, { radius: 8, eps: 1e-4 }), row = 30 * W;
  assert.equal(out[row + 5], 0); assert.equal(out[row + 75], 255);
  assert.ok(out[row + 38] < 30 && out[row + 42] > 128, `${out[row + 38]} ${out[row + 42]}`);
  assert.ok(m.refineMask(photo(), new Float32Array(W * H), W, H).every((v) => v === 0)); assert.ok(m.refineMask(photo(), new Float32Array(W * H).fill(1), W, H).every((v) => v === 255));
});
test('dropUnsure removes doubtful areas and keeps sure ones', () => {
  const p = new Float32Array(W * H).fill(0.02);
  for (let y = 5; y < 25; y++) { for (let x = 5; x < 25; x++) p[y * W + x] = 0.97; for (let x = 45; x < 70; x++) p[y * W + x] = 0.6; }
  const q = m.dropUnsure(p, W, H); near(q[10 * W + 10], 0.97); assert.equal(q[10 * W + 50], 0);
  assert.ok(m.dropUnsure(new Float32Array(W * H).fill(0.25), W, H).every((v) => v === 0));
});
test('removeSpecks clears dots and fills pinholes', () => {
  const p = new Float32Array(W * H); for (let y = 10; y < 50; y++) for (let x = 10; x < 50; x++) p[y * W + x] = 1;
  p[30 * W + 30] = 0; p[5 * W + 70] = 1; const q = m.removeSpecks(p, W, H); assert.equal(q[30 * W + 30], 1); assert.equal(q[5 * W + 70], 0); assert.equal(q[20 * W + 20], 1);
});
test('classShare is a softmax over the classes', () => { const s = m.classShare(Float32Array.from([0, 1000, 0, 0, Math.log(2), 0]), 3, 2); near(s[0], 0.5); near(s[1], 0); });
test('normalise reaches 0 and 1 and survives a flat plane', () => {
  const n = m.normalise(Float32Array.from({ length: 5000 }, (_, i) => 3 + i)); assert.equal(n[0], 0); assert.equal(n[4999], 1);
  assert.ok(m.normalise(new Float32Array(50).fill(7)).every((v) => v === 0));
});
test('promptPoints: taps, boxes in any direction, and the empty prompt', () => {
  assert.deepEqual(m.promptPoints({ points: [[0.5, 0.5, 1], [2, -1, 0]] }, 1000, 500), { xy: Float32Array.from([500, 250, 1000, 0, 0, 0]), labels: [1, 0, -1] });
  assert.deepEqual(m.promptPoints({ box: [0.8, 0.9, 0.1, 0.2] }, 100, 100).labels, [2, 3]);
  assert.deepEqual([...m.promptPoints({ box: [0.75, 1, 0.25, 0.5] }, 100, 100).xy], [25, 50, 75, 100]);
  for (const bad of [undefined, {}, { points: [] }, { points: [[0.5, 0.5, 0]] }]) assert.throws(() => m.promptPoints(bad, 10, 10), { code: 'prompt' });
});
test('pickMask prefers the whole object for one tap only', () => {
  assert.equal(m.pickMask([0.73, 0.77, 0.88], [1, -1]), 0); assert.equal(m.pickMask([0.6, 0.97, 0.7], [1, -1]), 1);
  assert.equal(m.pickMask([0.8, 0.9, 0.7], [2, 3]), 1); assert.equal(m.pickMask([0.8, 0.9, 0.7], [1, 1, -1]), 1);
});
test('fingerprint notices a single changed pixel', () => {
  const a = photo(), b = photo(); assert.equal(m.fingerprint(a), m.fingerprint(b)); b[4 * 1234] ^= 1; assert.notEqual(m.fingerprint(a), m.fingerprint(b));
});
test('isBroken finds NaN', () => { assert.ok(m.isBroken(Float32Array.from([1, NaN]))); assert.ok(!m.isBroken(Float32Array.from([1, 2]))); });
test('every model file is pinned, checked and freely licensed', () => {
  for (const { files, licence, size } of modelInfo) {
    assert.match(licence, /^(MIT|Apache-2\.0)$/); assert.ok(size < 60e6);
    for (const f of files) { assert.match(f.url, /^https:\/\/huggingface\.co\/[\w./-]+\/resolve\/[0-9a-f]{40}\//); assert.match(f.sha256, /^[0-9a-f]{64}$/); assert.ok(f.size > 0); }
  }
  for (const { files, sessions } of Object.values(MODELS)) for (const s of Object.values(sessions)) assert.ok(files[s.file]);
});
