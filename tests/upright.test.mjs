// Run from the ezyeditor folder: node --test tests/upright.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectLines, solveUpright } from '../js/tools/upright.js';
import { warpMatrix, apply, inv } from '../js/engine/geometry.js';
import { defaults } from '../js/settings.js';

const W = 700, H = 525, L = 700;
const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const S = (o) => ({ ...defaults(), ...o });
const ZERO = { geoRotate: 0, geoVertical: 0, geoHorizontal: 0 };

/** Tilt in degrees of a photo line after the warp, against the axis it belongs to. */
function tilt(l, s, vertical, w = W, h = H) {
  const M = Math.max(w, h), m = warpMatrix(s), at = (x, y) => apply(m, (x - 0.5) * 2 * w / M, (y - 0.5) * 2 * h / M);
  const a = at(l.x1, l.y1), b = at(l.x2, l.y2), dx = b[0] - a[0], dy = b[1] - a[1];
  return Math.abs((vertical ? Math.atan(dx / dy) : Math.atan(dy / dx)) * 180 / Math.PI);
}
/** Photo line that the settings `s` make exactly the frame line (centred units). */
function unwarped(s, [ax, ay, bx, by], weight, w = W, h = H) {
  const M = Math.max(w, h), m = inv(warpMatrix(s)), a = apply(m, ax, ay), b = apply(m, bx, by), X = (v) => v * M / 2 / w + 0.5, Y = (v) => v * M / 2 / h + 0.5;
  return { x1: X(a[0]), y1: Y(a[1]), x2: X(b[0]), y2: Y(b[1]), weight: weight ?? Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 };
}
const VERTS = [-0.7, -0.45, -0.1, 0.2, 0.5, 0.75].map((x) => [x, -0.45, x, 0.4]);
const HORS = [-0.5, -0.3, -0.05, 0.2, 0.45].map((y) => [-0.6, y, 0.55, y]);
const worst = (lines, s, vertical) => Math.max(...lines.map((l) => tilt(l, s, vertical)));

/** Paints a building that is straight after the warp `s`: walls, windows, a diagonal roof, some noise. */
function building(s, { noise = 3, seed = 1 } = {}) {
  const m = warpMatrix(s), r = rng(seed), data = new Uint8ClampedArray(W * H * 4);
  const colour = (x, y) => {
    if (y < -0.42 - 0.3 * (0.6 - Math.abs(x))) return 205;             // sky
    if (Math.abs(x) > 0.62) return y > 0.45 ? 85 : 190;                 // ground, sky beside it
    if (y < -0.42) return 95;                                           // gable with diagonal edges
    if (y > 0.5) return 80;
    const u = ((x + 0.62) / 0.31) % 1, v = ((y + 0.42) / 0.3) % 1;
    return u > 0.25 && u < 0.75 && v > 0.2 && v < 0.75 ? 60 : 150;      // windows in a wall
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = 0;
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const p = apply(m, (x + (i + 0.5) / 3 - W / 2) * 2 / L, (y + (j + 0.5) / 3 - H / 2) * 2 / L); c += colour(p[0], p[1]); }
    const k = (y * W + x) * 4, v = c / 9 + noise * gauss(r);
    data[k] = data[k + 1] = data[k + 2] = v; data[k + 3] = 255;
  }
  return { data, width: W, height: H };
}
function image(f) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 4; data[k] = data[k + 1] = data[k + 2] = f(x, y); data[k + 3] = 255; }
  return { data, width: W, height: H };
}

const CASES = [
  { geoRotate: 3.4 }, { geoRotate: -7.5 }, { geoVertical: 55 }, { geoVertical: -40, geoRotate: 2 }, { geoVertical: 85, geoRotate: -4 },
];

test('vertical: known warps are undone', () => {
  for (const c of CASES) {
    const lines = VERTS.map((v) => unwarped(S(c), v)), r = solveUpright(lines, 'vertical', W, H, defaults());
    assert.ok(worst(lines, S(r), true) < 0.3, JSON.stringify([c, r, worst(lines, S(r), true)]));
    assert.equal(r.geoHorizontal, 0);
  }
});

test('full: known warps in both directions are undone', () => {
  for (const c of [...CASES, { geoHorizontal: 45 }, { geoHorizontal: -60, geoVertical: 35, geoRotate: 3 }, { geoHorizontal: 30, geoVertical: -50, geoRotate: -5 }]) {
    const v = VERTS.map((l) => unwarped(S(c), l)), h = HORS.map((l) => unwarped(S(c), l)), r = solveUpright([...v, ...h], 'full', W, H, defaults());
    const e = Math.max(worst(v, S(r), true), worst(h, S(r), false));
    assert.ok(e < 0.3, JSON.stringify([c, r, e]));
  }
});

test('level: horizontals first, verticals when there are none', () => {
  const h = HORS.map((l) => unwarped(S({ geoRotate: 4.2 }), l)), v = VERTS.map((l) => unwarped(S({ geoRotate: -2.3 }), l));
  assert.deepEqual(solveUpright([...h, ...v], 'level', W, H, defaults()), { ...ZERO, geoRotate: 4.2 });
  assert.deepEqual(solveUpright(v, 'level', W, H, defaults()), { ...ZERO, geoRotate: -2.3 });
  const leaning = VERTS.map((l) => unwarped(S({ geoRotate: 3, geoVertical: 60 }), l)), r = solveUpright(leaning, 'level', W, H, defaults());
  assert.ok(Math.abs(r.geoRotate - 3) < 0.3 && r.geoVertical === 0, JSON.stringify(r));
  assert.deepEqual(solveUpright([unwarped(S({ geoRotate: 1.5 }), [-0.9, 0.1, 0.9, 0.1])], 'level', W, H, defaults()), { ...ZERO, geoRotate: 1.5 }); // a sea horizon
});

test('auto: goes most of the way, and horizontals only a little', () => {
  const c = S({ geoVertical: 60, geoHorizontal: 40, geoRotate: 2 }), v = VERTS.map((l) => unwarped(c, l)), h = HORS.map((l) => unwarped(c, l));
  const r = solveUpright([...v, ...h], 'auto', W, H, defaults());
  assert.ok(r.geoVertical >= 42 && r.geoVertical <= 52, JSON.stringify(r));
  assert.ok(r.geoHorizontal >= 15 && r.geoHorizontal <= 25, JSON.stringify(r));
  assert.ok(Math.abs(r.geoRotate - 2) < 1, JSON.stringify(r));
});

test('angle, aspect and scale of the present edit are respected', () => {
  const now = { angle: 20, geoAspect: 40, geoScale: 80, geoX: 10 }, c = S({ ...now, geoVertical: 30, geoRotate: 2 });
  const v = VERTS.map((l) => unwarped(c, l)), r = solveUpright(v, 'vertical', W, H, S({ ...now, geoRotate: -9, geoVertical: 77 }));
  assert.ok(worst(v, S({ ...now, ...r }), true) < 0.3, JSON.stringify(r));
});

test('portrait photos', () => {
  const c = S({ geoVertical: 50, geoRotate: 2 }), v = [-0.6, -0.3, 0.1, 0.5].map((x) => unwarped(c, [x, -0.6, x, 0.6], undefined, 525, 700));
  const r = solveUpright(v, 'vertical', 525, 700, defaults());
  assert.ok(Math.max(...v.map((l) => tilt(l, S(r), true, 525, 700))) < 0.3, JSON.stringify(r));
});

test('outliers: diagonal roofs and leaning lines do not pull the result', () => {
  const rot = (cx, cy, deg, half) => { const a = deg * Math.PI / 180; return [cx - Math.sin(a) * half, cy - Math.cos(a) * half, cx + Math.sin(a) * half, cy + Math.cos(a) * half]; };
  for (const c of CASES) {
    const v = VERTS.map((l) => unwarped(S(c), l)), bad = [rot(-0.5, 0, 18, 0.3), rot(0.3, 0.1, 16, 0.35), rot(0.6, -0.1, -12, 0.25), rot(0, -0.2, 45, 0.5), rot(0.1, 0.2, -50, 0.5)].map((l) => unwarped(S({}), l));
    const r = solveUpright([...bad, ...v], 'vertical', W, H, defaults());
    assert.ok(worst(v, S(r), true) < 0.3, JSON.stringify([c, r, worst(v, S(r), true)]));
  }
});

test('guided: two to four drawn lines, and one line only rotates', () => {
  const c = S({ geoVertical: 45, geoHorizontal: -35, geoRotate: 3 }), v = VERTS.map((l) => unwarped(c, l)), h = HORS.map((l) => unwarped(c, l));
  const sets = [[[v[0], v[5]], []], [[], [h[0], h[4]]], [[v[1]], [h[3]]], [[v[0], v[4]], [h[1]]], [[v[2]], [h[0], h[4]]], [[v[0], v[5]], [h[0], h[4]]]];
  for (const [a, b] of sets) {
    const r = solveUpright([...a, ...b], 'guided', W, H, defaults()), e = Math.max(...a.map((l) => tilt(l, S(r), true)), ...b.map((l) => tilt(l, S(r), false)));
    assert.ok(e < 0.3, JSON.stringify([a.length, b.length, r, e]));
  }
  const one = solveUpright([v[2]], 'guided', W, H, defaults());
  assert.ok(one.geoVertical === 0 && one.geoHorizontal === 0 && tilt(v[2], S(one), true) < 0.06, JSON.stringify(one));
  const steep = unwarped(S({ angle: 14 }), [0, -0.4, 0, 0.4]); // needs more than the slider has: stops at its end
  assert.deepEqual(solveUpright([steep], 'guided', W, H, defaults()), { ...ZERO, geoRotate: 10 });
  assert.equal(solveUpright([], 'guided', W, H, defaults()), null);
});

test('no wild guesses: nothing, one short line, two leaning lines, random lines', () => {
  const modes = ['level', 'vertical', 'auto', 'full'];
  for (const m of modes) {
    assert.equal(solveUpright([], m, W, H, defaults()), null);
    assert.equal(solveUpright([{ x1: 0.4, y1: 0.4, x2: 0.42, y2: 0.5, weight: 0.08 }], m, W, H, defaults()), null);
    assert.equal(solveUpright([{ x1: 0.2, y1: 0.4, x2: 0.26, y2: 0.6, weight: 0.16 }, { x1: 0.8, y1: 0.4, x2: 0.82, y2: 0.6, weight: 0.15 }], m, W, H, defaults()), null);
  }
  const r = rng(5); const by = {};
  for (let i = 0; i < 100; i++) {
    const lines = Array.from({ length: 40 }, () => { const x = r(), y = r(), a = r() * Math.PI, k = 0.03 + r() * 0.06; return { x1: x - Math.cos(a) * k, y1: y - Math.sin(a) * k, x2: x + Math.cos(a) * k, y2: y + Math.sin(a) * k, weight: 2 * k }; });
    for (const m of modes) if (solveUpright(lines, m, W, H, defaults())) by[m] = (by[m] || 0) + 1;
  }
  const guesses = Object.values(by).reduce((a, b) => a + b, 0);
  console.log(`random lines: ${guesses} answers in 400 tries`, by);
  assert.ok(guesses <= 20, `${guesses} of 400`);
});

test('building image: detect and solve, in every direction', () => {
  for (const c of [{}, { geoRotate: 4 }, { geoVertical: 50 }, { geoVertical: -45, geoRotate: -3 }, { geoVertical: 40, geoHorizontal: 35, geoRotate: 2 }]) {
    const lines = detectLines(building(S(c))), r = solveUpright(lines, 'full', W, H, defaults());
    assert.ok(lines.length > 10 && lines.length <= 80, `${lines.length} lines`);
    const v = VERTS.map((l) => unwarped(S(c), l)), h = HORS.map((l) => unwarped(S(c), l)), e = Math.max(worst(v, S(r), true), worst(h, S(r), false));
    console.log(JSON.stringify(c), '->', JSON.stringify(r), `${lines.length} lines, worst ${e.toFixed(2)} deg`);
    assert.ok(e < 0.3, `${e}`);
  }
});

test('strong noise: the building is still found', () => {
  const c = S({ geoVertical: 40, geoRotate: 2.5 }), r = solveUpright(detectLines(building(c, { noise: 14 })), 'vertical', W, H, defaults());
  const e = worst(VERTS.map((l) => unwarped(c, l)), S(r || {}), true);
  console.log('noise 14 ->', JSON.stringify(r), e.toFixed(2));
  assert.ok(r && e < 0.5);
});

test('empty, noisy, soft and round images give no lines and no answer', () => {
  const r = rng(9), low = Array.from({ length: 40 * 40 }, () => r() * 255);
  const blobs = (x, y) => { const u = x / 20, v = y / 20, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, g = (p, q) => low[(q % 40) * 40 + (p % 40)]; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; };
  const images = { flat: () => 128, noise: () => 128 + 40 * gauss(r), gradient: (x, y) => x / 4 + y / 8, blobs, circle: (x, y) => (Math.hypot(x - 350, y - 260) < 180 ? 220 : 40), frame: (x, y) => (x < 4 || y < 4 || x > W - 5 || y > H - 5 ? 255 : 90) };
  for (const [name, f] of Object.entries(images)) {
    const lines = detectLines(image(f)), out = ['level', 'vertical', 'auto', 'full'].map((m) => solveUpright(lines, m, W, H, defaults()));
    console.log(name, lines.length, 'lines', JSON.stringify(out));
    for (const o of out) assert.ok(!o || (Math.abs(o.geoRotate) <= 0.5 && Math.abs(o.geoVertical) <= 5 && Math.abs(o.geoHorizontal) <= 5), name);
  }
  assert.deepEqual(detectLines({ data: new Uint8ClampedArray(4), width: 1, height: 1 }), []);
});

test('results stay inside the slider ranges and steps', () => {
  const r = rng(3);
  for (let i = 0; i < 60; i++) {
    const lines = Array.from({ length: 2 + (i % 3) }, () => ({ x1: r(), y1: r(), x2: r(), y2: r(), weight: 0.5 }));
    for (const m of ['guided', 'full', 'auto']) {
      const o = solveUpright(lines, m, W, H, defaults()); if (!o) continue;
      assert.ok(Math.abs(o.geoRotate) <= 10 && Math.abs(o.geoVertical) <= 100 && Math.abs(o.geoHorizontal) <= 100);
      assert.ok(Number.isInteger(o.geoVertical) && Number.isInteger(o.geoHorizontal) && +o.geoRotate.toFixed(1) === o.geoRotate);
    }
  }
});

test('speed', () => {
  const time = (f) => { const t = []; for (let i = 0; i < 9; i++) { const a = performance.now(); f(); t.push(performance.now() - a); } return [t[0], t.sort((a, b) => a - b)[4]]; };
  const r = rng(2), img = building(S({ geoVertical: 40 })), noisy = image(() => 128 + 40 * gauss(r)), lines = detectLines(img);
  const a = time(() => detectLines(img)), b = time(() => detectLines(noisy)), c = time(() => solveUpright(lines, 'full', W, H, defaults()));
  console.log(`first / median ms: building ${a.map((v) => v.toFixed(1))}, pure noise ${b.map((v) => v.toFixed(1))}, solve full ${c.map((v) => v.toFixed(1))} (${lines.length} lines)`);
  assert.ok(a[1] < 150 && b[1] < 150, `${a} ${b}`);
});
