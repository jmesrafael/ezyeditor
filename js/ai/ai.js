// AI masks on the device: subject, sky, objects and depth. Photos never leave the device; only the networks are downloaded, once.
import { fitSize } from './mask.js';
export { modelInfo } from './models.js';

let worker = null, running = null, nextId = 1, line = Promise.resolve(), idle;
const cpuOnly = new Set(); // tools whose network failed on this GPU
const REST = 180000; // after three quiet minutes all memory is given back

function stop() { worker?.terminate(); worker = null; }

function send(kind, bitmap, prompt, onprogress) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    if (!worker) {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { if (running?.id === data.id) running.message(data); };
      worker.onerror = (e) => { e.preventDefault?.(); running?.message({ error: e.message || 'The AI part could not start.', crashed: true }); };
    }
    running = {
      id,
      message(d) {
        if (d.progress) { try { onprogress?.(d.progress); } catch (e) { console.error(e); } return; }
        running = null;
        if (d.error) reject(Object.assign(new Error(d.error), { code: d.code, backend: d.backend })); else resolve({ ...d.result, backend: d.backend });
      },
    };
    worker.postMessage({ id, kind, bitmap, prompt, cpu: cpuOnly.has(kind) }); // the bitmap is copied, so a second try is possible
  });
}

/** The photo at working size, on white if it has transparent parts. */
function toBitmap(image) {
  let src = image;
  if (image?.data) { const { data, width, height } = image; src = new OffscreenCanvas(width, height); src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), width, height), 0, 0); }
  if (!src?.width || !src?.height) throw new Error('There is no photo to work on.');
  const [w, h] = fitSize(src.width, src.height), c = new OffscreenCanvas(w, h), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h);
  return c.transferToImageBitmap();
}

function run(kind, image, prompt, onprogress) {
  let bitmap; try { bitmap = toBitmap(image); } catch (e) { return Promise.reject(e); } // taken now, so later edits do not matter
  const job = line.then(async () => {
    clearTimeout(idle);
    try {
      try { return await send(kind, bitmap, prompt, onprogress); }
      catch (e) {
        if (e.code) throw e; // no network etc.: the CPU would not help
        console.warn('AI:', e.message); stop(); // start clean: memory may be damaged or full
        if (cpuOnly.has(kind) || e.backend === 'wasm') throw e;
        cpuOnly.add(kind);
        return await send(kind, bitmap, prompt, onprogress);
      }
    } catch (e) {
      if (e.code) throw e;
      stop();
      if (navigator.onLine === false) throw Object.assign(new Error('This tool has to be loaded once. Connect to the internet and try again.'), { code: 'offline', cause: e });
      throw Object.assign(new Error('This device could not finish the AI step. Close other apps or tabs and try again.'), { code: 'run', cause: e });
    } finally { bitmap.close(); idle = setTimeout(stop, REST); }
  });
  line = job.catch(() => {});
  return job;
}

/** Each resolves to { data: Uint8Array, width, height, backend: 'webgpu'|'wasm' }; onprogress gets { stage: 'download'|'run', loaded, total }. */
export const subjectMask = (image, onprogress) => run('subject', image, null, onprogress);
export const skyMask = (image, onprogress) => run('sky', image, null, onprogress);
export const depthMap = (image, onprogress) => run('depth', image, null, onprogress);
/** prompt: { box: [x0, y0, x1, y1], points: [[x, y, 1 | 0]] }, all 0..1 of the photo. */
export const objectMask = (image, prompt, onprogress) => run('object', image, prompt, onprogress);

/** Optional: prepares a photo for objectMask as soon as the tool opens, so the first tap is quick. */
export const prepareObjects = (image, onprogress) => run('object', image, null, onprogress).then(() => {});

/** What this browser can use. */
export async function aiSupport() {
  let webgpu = false, wasm = false;
  try { const a = await navigator.gpu?.requestAdapter(); webgpu = !!a && !a.info?.isFallbackAdapter; } catch { /* no GPU */ }
  // smallest module with a SIMD instruction: the CPU version needs it
  try { wasm = typeof OffscreenCanvas !== 'undefined' && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { /* too old */ }
  return { webgpu, wasm };
}
