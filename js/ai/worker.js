// Runs the networks away from the screen. One job at a time; ai.js does the queueing and the retry on the CPU.
import * as ort from '../../vendor/ort/ort.webgpu.min.mjs';
import { MODELS } from './models.js';
import { fitSize, toTensor, resizePlane, sigmoid, isBroken, classShare, refineMask, guidedFilter, dropUnsure, normalise, toBytes, promptPoints, pickMask, removeSpecks, fingerprint } from './mask.js';

const CACHE = 'ezyeditor-models', fail = (code, message) => Object.assign(new Error(message), { code });
ort.env.wasm.wasmPaths = new URL('../../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = 1; // more needs COOP/COEP headers, which the site does not send
ort.env.logLevel = 'error';

const loaded = new Map(); // model id -> { sessions, backend }
const keep = (navigator.deviceMemory || 8) <= 4 ? 1 : 2; // models held in memory
let embedding = null, gpu; // gpu: undefined = not asked yet, else true or false

async function hasGpu() {
  if (gpu !== undefined) return gpu;
  try { const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); gpu = !!a && !a.info?.isFallbackAdapter; } catch { gpu = false; }
  return gpu;
}

const hex = async (buf) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), (b) => b.toString(16).padStart(2, '0')).join('');

async function getFile(file, onBytes) {
  const store = await caches.open(CACHE).catch(() => null); // no storage in some private windows: then it downloads each time
  const old = await store?.match(file.url).catch(() => null);
  if (old) {
    const buf = await old.arrayBuffer();
    if (buf.byteLength === file.size && await hex(buf) === file.sha256) { onBytes(file.size); return new Uint8Array(buf); }
    await store.delete(file.url);
  }
  if (navigator.onLine === false) throw fail('offline', 'This tool has to be downloaded once. Connect to the internet and try again.');
  const bytes = new Uint8Array(file.size); let at = 0;
  try {
    const r = await fetch(file.url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    if (!r.ok) throw fail('download', `The download failed (${r.status}). Please try again later.`);
    for (const reader = r.body.getReader(); ;) {
      const { done, value } = await reader.read(); if (done) break;
      if (at + value.length > file.size) { reader.cancel(); throw fail('checksum', 'The downloaded file is not the expected one, so it was not used.'); }
      bytes.set(value, at); at += value.length; onBytes(at);
    }
  } catch (e) { throw e.code ? e : fail('offline', 'The download was interrupted. Check your internet connection and try again.'); }
  if (at !== file.size || await hex(bytes) !== file.sha256) throw fail('checksum', 'The downloaded file is damaged. Please try again.');
  await store?.put(file.url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {}); // full storage is no reason to stop
  return bytes;
}

async function getModel(id, job) {
  const have = loaded.get(id);
  if (have) { loaded.delete(id); loaded.set(id, have); return have; } // most recently used goes last
  while (loaded.size >= keep) { const [old, m] = loaded.entries().next().value; loaded.delete(old); if (old === 'object') embedding = null; for (const s of Object.values(m.sessions)) await s.release().catch(() => {}); }
  const model = MODELS[id], total = model.files.reduce((s, f) => s + f.size, 0), files = []; let before = 0;
  for (const f of model.files) { files.push(await getFile(f, (n) => job.progress('download', before + n, total))); before += f.size; }
  job.progress('run', 0, 1);
  const backend = !job.cpu && await hasGpu() ? 'webgpu' : 'wasm';
  job.backend = backend;
  const sessions = {};
  for (const [name, s] of Object.entries(model.sessions)) {
    sessions[name] = await ort.InferenceSession.create(files[s.file], {
      ...s.options, executionProviders: [s.cpu ? 'wasm' : backend], logSeverityLevel: 3,
      ...(s.data === undefined ? {} : { externalData: [{ path: model.files[s.data].name, data: files[s.data] }] }),
    });
    files[s.file] = null; if (s.data !== undefined) files[s.data] = null;
  }
  const m = { sessions, backend }; loaded.set(id, m); return m;
}

/** The photo at another size, as RGBA bytes. */
function pixels(bitmap, w, h) {
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(bitmap, 0, 0, w, h);
  return x.getImageData(0, 0, w, h).data;
}

async function infer(session, feeds) {
  try {
    const out = await session.run(feeds), result = {};
    for (const [k, t] of Object.entries(out)) { result[k] = { data: await t.getData(), dims: t.dims }; t.dispose(); }
    return result;
  } finally { for (const t of Object.values(feeds)) t.dispose(); }
}
const checked = (t) => { if (isBroken(t.data)) throw new Error('The network returned invalid numbers.'); return t; };
const picture = (bitmap, w, h) => new ort.Tensor('float32', toTensor(pixels(bitmap, w, h), w, h), [1, 3, h, w]);

const jobs = {
  async subject(bitmap, W, H, job) {
    const { sessions: { net }, backend } = await getModel('subject', job); job.backend = backend;
    const { output_image: o } = await infer(net, { input_image: picture(bitmap, 512, 512) }); checked(o); job.progress('run', 0.8, 1);
    return refineMask(pixels(bitmap, W, H), resizePlane(sigmoid(o.data), 512, 512, W, H), W, H, { radius: 7, eps: 1e-4 });
  },
  async sky(bitmap, W, H, job) {
    const { sessions: { net }, backend } = await getModel('sky', job); job.backend = backend;
    const o = Object.values(await infer(net, { x: picture(bitmap, 512, 512) }))[0]; checked(o); job.progress('run', 0.8, 1);
    const p = dropUnsure(classShare(o.data, 150, 2), 512, 512); // class 2 of ADE20K = sky
    return refineMask(pixels(bitmap, W, H), resizePlane(p, 512, 512, W, H), W, H, { radius: 20, eps: 1e-4, second: 5 });
  },
  async depth(bitmap, W, H, job) {
    const { sessions: { net }, backend } = await getModel('depth', job); job.backend = backend;
    const k = Math.min(518 / Math.min(W, H), 924 / Math.max(W, H)), w = Math.max(1, Math.round(W * k / 14)) * 14, h = Math.max(1, Math.round(H * k / 14)) * 14; // the network works in blocks of 14
    const { predicted_depth: o } = await infer(net, { pixel_values: picture(bitmap, w, h) }); checked(o); job.progress('run', 0.8, 1);
    const p = normalise(resizePlane(o.data, o.dims[2], o.dims[1], W, H));
    return toBytes(guidedFilter(pixels(bitmap, W, H), p, W, H, 4, 1e-3));
  },
  async object(bitmap, W, H, job, prompt) {
    const k = 1024 / Math.max(W, H), w = Math.round(W * k), h = Math.round(H * k); // this network wants the long side at 1024, the rest empty
    const ask = prompt && promptPoints(prompt, w, h), photo = pixels(bitmap, W, H), key = fingerprint(photo);
    const { sessions: { encoder, decoder }, backend } = await getModel('object', job); job.backend = backend;
    if (embedding?.key !== key) {
      embedding = null; const small = toTensor(pixels(bitmap, w, h), w, h), full = new Float32Array(3 * 1024 * 1024);
      for (let c = 0; c < 3; c++) for (let y = 0; y < h; y++) full.set(small.subarray((c * h + y) * w, (c * h + y + 1) * w), (c * 1024 + y) * 1024);
      const maps = await infer(encoder, { pixel_values: new ort.Tensor('float32', full, [1, 3, 1024, 1024]) });
      Object.values(maps).forEach(checked); embedding = { key, maps };
    }
    if (!ask) return new Uint8Array(0); // only prepared
    job.progress('run', 0.7, 1);
    const n = ask.labels.length, feeds = { input_points: new ort.Tensor('float32', ask.xy, [1, 1, n, 2]), input_labels: new ort.Tensor('int64', BigInt64Array.from(ask.labels, BigInt), [1, 1, n]) };
    for (const [name, t] of Object.entries(embedding.maps)) feeds[name] = new ort.Tensor('float32', t.data, t.dims);
    const { iou_scores: score, pred_masks: m } = await infer(decoder, feeds); checked(m); job.progress('run', 0.9, 1);
    const at = pickMask([...score.data], ask.labels) * 65536, mw = Math.max(1, Math.round(w / 4)), mh = Math.max(1, Math.round(h / 4)), logits = new Float32Array(mw * mh);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) logits[y * mw + x] = m.data[at + y * 256 + x] * 4; // x4: a clear yes or no inside, the photo decides at the edge
    return refineMask(photo, resizePlane(removeSpecks(sigmoid(logits), mw, mh), mw, mh, W, H), W, H, { radius: 6, eps: 1e-4 });
  },
};

onmessage = async ({ data: { id, kind, bitmap, prompt, cpu } }) => {
  const job = { cpu, backend: null, progress: (stage, done, total) => postMessage({ id, progress: { stage, loaded: done, total } }) };
  try {
    const [W, H] = fitSize(bitmap.width, bitmap.height);
    const data = await jobs[kind](bitmap, W, H, job, prompt);
    job.progress('run', 1, 1);
    postMessage({ id, result: { data, width: W, height: H }, backend: job.backend }, [data.buffer]);
  } catch (e) { postMessage({ id, error: e?.message || String(e), code: e?.code, backend: job.backend }); }
  finally { bitmap.close(); }
};
