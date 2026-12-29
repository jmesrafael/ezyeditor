// White balance, masks geometry and the backup file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { whiteFrom, solveWhite, autoWhite } from '../js/tools/white.js';
import { whiteGains } from '../js/engine/engine.js';
import { photoMap } from '../js/engine/geometry.js';
import { defaults, scaled } from '../js/settings.js';
import { newMask, turnMasks, rastersFor, activeMasks } from '../js/masks.js';
import { zip, unzip, cleanBackup, crc32 } from '../js/store/backup.js';

test('the picker is the opposite of the Temp and Tint sliders', () => {
  for (const [t, i] of [[0, 0], [40, -20], [-60, 35], [15, 50]]) {
    const g = whiteGains(t, i), r = solveWhite(0.3 / g[0], 0.3 / g[1], 0.3 / g[2]);
    assert.ok(Math.abs(r.temp - t) <= 2 && Math.abs(r.tint - i) <= 2, `${t}/${i} -> ${r.temp}/${r.tint}`);
  }
  assert.ok(whiteFrom([200, 170, 120]).temp < -20); // a yellow spot needs a cooler photo
  assert.deepEqual(autoWhite({ data: new Uint8ClampedArray(400) }), { temp: 0, tint: 0 });
});

test('screen to photo and back, also with crop tools and distortion', () => {
  for (const s of [{}, { rot90: 1 }, { rot90: 3, angle: 8 }, { distortion: 60, geoVertical: 30 }, { distortion: -80, rot90: 2, geoRotate: 4, geoScale: 90 }]) {
    const m = photoMap({ ...defaults(), ...s }, 3000, 2000);
    for (const [u, v] of [[0.5, 0.5], [0.2, 0.3], [0.8, 0.6]]) { const [x, y] = m.toPhoto(u, v), [a, b] = m.toFrame(x, y); assert.ok(Math.hypot(a - u, b - v) < 1e-3, JSON.stringify(s)); }
  }
});

test('masks turn with the photo, four times is where it started', () => {
  const m = [newMask('linear'), newMask('radial', [], { cx: 0.2, rx: 0.4, angle: 10 }), newMask('object', [], { box: [0.1, 0.2, 0.3, 0.6], points: [[0.1, 0.2, 1]] })];
  let t = m, size = [3000, 2000]; for (let i = 0; i < 4; i++) { t = turnMasks(t, 1, ...size); size.reverse(); }
  const flat = (x) => JSON.parse(JSON.stringify(x), (k, v) => (typeof v === 'number' ? +(k === 'angle' ? v % 360 : v).toFixed(6) : v)); assert.deepEqual(flat(t), flat(m));
  assert.deepEqual(flat(turnMasks(m, 2, 3000, 2000)), flat(turnMasks(turnMasks(m, 1, 3000, 2000), 1, 2000, 3000)));
});

test('only masks that change something are drawn, and ask for AI pictures', () => {
  const a = newMask('subject'), b = newMask('sky'); b.adj.exposure = 1; const s = { masks: [a, b], lensBlur: 10 };
  assert.deepEqual(activeMasks(s.masks), [b]); assert.deepEqual([...rastersFor(s).keys()], ['sky', 'depth']); assert.deepEqual([...rastersFor(s, true).keys()], ['subject', 'sky', 'depth']);
  assert.equal(scaled({ masks: [b] }, 50).masks[0].amount, 50); assert.equal(b.amount, 100);
});

test('backup: zip round trip and careful reading', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const z = await unzip(await zip([['photos/é.jpg', new Blob([new Uint8Array([1, 2, 3])])], ['data.json', '{"a":1}']]));
  assert.deepEqual([...z.keys()], ['photos/é.jpg', 'data.json']); assert.deepEqual([...new Uint8Array(await (await z.get('photos/é.jpg')()).arrayBuffer())], [1, 2, 3]); assert.equal(await (await z.get('data.json')()).text(), '{"a":1}');
  await assert.rejects(unzip(new Blob(['nothing here'])), /not an ezyeditor backup/); assert.throws(() => cleanBackup({ app: 'x' }));
  const d = cleanBackup({ app: 'ezyeditor', presets: [{ id: 'abcdef1', name: 'P', settings: { exposure: 99, evil: 1 } }, null], photos: [{ id: '../bad', file: 'x' }, { id: 'abcdef2', name: 'A\u0000', file: 'photos/a.jpg', rating: 9, settings: { contrast: 'x', exposure: 1 }, versions: [{ name: 'v', settings: {} }, 4] }] });
  assert.equal(d.presets[0].settings.exposure, 5); assert.ok(!('evil' in d.presets[0].settings)); assert.equal(d.photos.length, 1); assert.equal(d.photos[0].rating, 5); assert.equal(d.photos[0].settings.contrast, 0); assert.equal(d.photos[0].versions.length, 1);
});
