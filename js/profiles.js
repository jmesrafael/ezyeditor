// Color profiles: a starting look below the sliders. The sliders stay at zero, the
// profile is added to them when the photo is drawn or exported.
import { defaults } from './settings.js';

export const PROFILES = {
  color: { name: 'Color', add: {} },
  vivid: { name: 'Vivid', add: { contrast: 16, saturation: 12, vibrance: 28, clarity: 6, blacks: -10 } },
  portrait: { name: 'Portrait', add: { contrast: -6, highlights: -14, shadows: 12, vibrance: 6, clarity: -8, mixHue: [0, 4, 0, 0, 0, 0, 0, 0], mixSat: [-8, -8, -6, 0, 0, 0, 0, -4], mixLum: [6, 10, 4, 0, 0, 0, 0, 0] } },
  landscape: { name: 'Landscape', add: { contrast: 10, highlights: -18, shadows: 16, vibrance: 24, clarity: 10, dehaze: 6, mixSat: [0, 0, 8, 14, 10, 16, 0, 0], mixLum: [0, 0, 0, -4, -4, -12, 0, 0] } },
  neutral: { name: 'Neutral', add: { contrast: -14, saturation: -12, vibrance: -6 } },
  flat: { name: 'Flat', add: { contrast: -38, highlights: -28, shadows: 28, blacks: 26, whites: -14, saturation: -14 } },
  film: { name: 'Film', add: { contrast: 8, blacks: 22, whites: -10, saturation: -10, gradeShadowHue: 200, gradeShadowSat: 10, gradeHighHue: 42, gradeHighSat: 12, mixHue: [6, 0, -8, 14, 0, -8, 0, 0], mixSat: [0, 0, -6, -22, -8, -8, 0, 0] } },
  mono: { name: 'B&W', add: { saturation: -100, contrast: 8 } },
  monoRed: { name: 'B&W Red filter', add: { saturation: -100, contrast: 18, mixLum: [45, 35, 20, -20, -45, -70, -20, 20] } },
  monoGreen: { name: 'B&W Green filter', add: { saturation: -100, contrast: 10, mixLum: [-35, -6, 22, 40, 15, -20, -25, -30] } },
};

/** The settings with the profile worked in. Works for full and partial settings. */
export function withProfile(s) {
  const p = PROFILES[s.profile], t = (s.profileAmount ?? 100) / 100;
  if (!p || s.profile === 'color' || !t) return s;
  const d = defaults(), out = { ...s };
  const lim = (v) => Math.max(-100, Math.min(100, v));
  for (const [k, v] of Object.entries(p.add)) {
    const own = s[k] ?? d[k];
    if (k.endsWith('Hue') && !Array.isArray(v)) { if (!(s[k.replace('Hue', 'Sat')] > 0)) out[k] = v; } // your own grading colour wins
    else if (Array.isArray(v)) out[k] = own.map((x, i) => lim(x + v[i] * t));
    // multiplied, so black and white stays black and white
    else if (k === 'saturation') out[k] = lim(((1 + own / 100) * (1 + Math.max(-1, v / 100 * t)) - 1) * 100);
    else out[k] = lim(own + v * t);
  }
  return out;
}
