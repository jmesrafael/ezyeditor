// A small sRGB color profile, so every app shows the saved colors correctly.
export function srgbProfile() {
  const enc = (s) => Array.from(s, (c) => c.charCodeAt(0));
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], u16 = (v) => [(v >> 8) & 255, v & 255];
  const s15 = (v) => u32(Math.round(v * 65536) >>> 0), xyz = (a) => [...enc('XYZ '), 0, 0, 0, 0, ...a.flatMap(s15)];
  const text = 'sRGB', desc = [...enc('desc'), 0, 0, 0, 0, ...u32(text.length + 1), ...enc(text), 0, ...new Array(78).fill(0)];
  const curv = [...enc('curv'), 0, 0, 0, 0, ...u32(1024)];
  for (let i = 0; i < 1024; i++) { const v = i / 1023, l = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); curv.push(...u16(Math.round(l * 65535))); }
  const parts = [
    [['desc'], desc], [['cprt'], [...enc('text'), 0, 0, 0, 0, ...enc('CC0'), 0]], [['wtpt'], xyz([0.9642, 1, 0.8249])],
    [['rXYZ'], xyz([0.4360747, 0.2225045, 0.0139322])], [['gXYZ'], xyz([0.3850649, 0.7168786, 0.0971045])], [['bXYZ'], xyz([0.1430804, 0.0606169, 0.7141733])],
    [['rTRC', 'gTRC', 'bTRC'], curv],
  ];
  const count = parts.reduce((n, p) => n + p[0].length, 0); let at = 128 + 4 + count * 12; const table = [...u32(count)], body = [];
  for (const [names, data] of parts) { for (const n of names) table.push(...enc(n), ...u32(at), ...u32(data.length)); while (data.length % 4) data.push(0); body.push(...data); at += data.length; }
  const head = [...u32(at), 0, 0, 0, 0, 2, 0x40, 0, 0, ...enc('mntrRGB XYZ '), ...u16(2026), 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, ...enc('acsp'), ...new Array(28).fill(0), ...s15(0.9642), ...s15(1), ...s15(0.8249), ...new Array(48).fill(0)];
  return new Uint8Array([...head, ...table, ...body]);
}

/** Puts the profile into a finished JPEG, right after its first header. */
export function tagJpeg(jpeg, icc = srgbProfile()) {
  const at = jpeg[2] === 0xff && jpeg[3] === 0xe0 ? 4 + (jpeg[4] << 8 | jpeg[5]) : 2, n = icc.length + 16;
  const seg = new Uint8Array(n + 2); seg.set([0xff, 0xe2, n >> 8, n & 255, ...Array.from('ICC_PROFILE\0', (c) => c.charCodeAt(0)), 1, 1]); seg.set(icc, 18);
  const out = new Uint8Array(jpeg.length + seg.length); out.set(jpeg.subarray(0, at)); out.set(seg, at); out.set(jpeg.subarray(at), at + seg.length); return out;
}

/** Marks a PNG as sRGB. */
export function tagPng(png) {
  const chunk = new Uint8Array([0, 0, 0, 1, 0x73, 0x52, 0x47, 0x42, 0, 0xae, 0xce, 0x1c, 0xe9]), at = 33;
  if (String.fromCharCode(...png.subarray(37, 41)) === 'sRGB') return png;
  const out = new Uint8Array(png.length + 13); out.set(png.subarray(0, at)); out.set(chunk, at); out.set(png.subarray(at), at + 13); return out;
}
