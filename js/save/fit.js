// Sizes for saving, and how a photo is placed into a social media template.
import { resize } from './resize.js';

export const TEMPLATES = [
  { id: 'ig-story', name: 'Instagram Story', w: 1080, h: 1920 },
  { id: 'fb-story', name: 'Facebook Story', w: 1080, h: 1920 },
  { id: 'ig-square', name: 'Instagram square', w: 1080, h: 1080 },
  { id: 'ig-portrait', name: 'Instagram portrait', w: 1080, h: 1350 },
  { id: 'fb-photo', name: 'Facebook photo', long: 2048 },
];

/** Works out the final size. choice: {size:'original'|'custom'|template id, long, fit:'fill'|'fit'} */
export function planSize(W, H, choice) {
  const t = TEMPLATES.find((x) => x.id === choice.size);
  const long = t?.long || (choice.size === 'custom' ? choice.long : 0);
  if (t?.w) {
    const same = Math.abs(W / H - t.w / t.h) < 0.004, fit = same ? 'fill' : choice.fit || 'fill';
    return { w: t.w, h: t.h, mode: fit, sharpen: Math.max(W / t.w, H / t.h) > 1.15 };
  }
  if (!long || long >= Math.max(W, H)) return { w: W, h: H, mode: 'plain', sharpen: false };
  const k = long / Math.max(W, H);
  return { w: Math.max(1, Math.round(W * k)), h: Math.max(1, Math.round(H * k)), mode: 'plain', sharpen: k < 0.87 };
}

function cut(img, x, y, w, h) {
  if (!x && !y && w === img.width && h === img.height) return img;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let r = 0; r < h; r++) { const i = ((y + r) * img.width + x) * 4; data.set(img.data.subarray(i, i + w * 4), r * w * 4); }
  return { data, width: w, height: h };
}
/** Middle part of the photo with the shape w:h. */
function centre(img, w, h) {
  const r = w / h, W = img.width, H = img.height, cw = Math.min(W, Math.round(H * r)), ch = Math.min(H, Math.round(W / r));
  return cut(img, Math.floor((W - cw) / 2), Math.floor((H - ch) / 2), cw, ch);
}

export function compose(img, plan) {
  if (plan.mode === 'plain') return resize(img, plan.w, plan.h);
  if (plan.mode === 'fill') return resize(centre(img, plan.w, plan.h), plan.w, plan.h);
  // fit: the whole photo on a soft, darker copy of itself
  const k = Math.min(plan.w / img.width, plan.h / img.height), w = Math.min(plan.w, Math.round(img.width * k)), h = Math.min(plan.h, Math.round(img.height * k));
  const tiny = resize(centre(img, plan.w, plan.h), 14, Math.max(2, Math.round(14 * plan.h / plan.w))), bg = resize(tiny, plan.w, plan.h), top = resize(img, w, h);
  for (let i = 0; i < bg.data.length; i += 4) { bg.data[i] *= 0.72; bg.data[i + 1] *= 0.72; bg.data[i + 2] *= 0.72; }
  const x = Math.floor((plan.w - w) / 2), y = Math.floor((plan.h - h) / 2);
  for (let r = 0; r < h; r++) bg.data.set(top.data.subarray(r * w * 4, (r + 1) * w * 4), ((y + r) * plan.w + x) * 4);
  return bg;
}
