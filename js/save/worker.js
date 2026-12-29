import { encode } from './codec.js';
import { resize, sharpenForScreen } from './resize.js';
import { compose } from './fit.js';

onmessage = async ({ data: { id, img, plan, options } }) => {
  try {
    let out = img;
    if (plan) { out = compose(img, plan); if (plan.sharpen) sharpenForScreen(out); }
    const r = await encode(out, options);
    postMessage({ id, ...r, width: out.width, height: out.height }, [r.bytes.buffer]);
  } catch (e) { postMessage({ id, error: e.message || String(e) }); }
};
