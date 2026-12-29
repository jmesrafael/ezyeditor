// Starter looks made for ezyeditor.
import { COLORS } from '../settings.js';
const mix = (o) => COLORS.map((c) => o[c] || 0);
const L = (group, name, settings) => ({ id: 'look:' + name, group, name, settings, builtIn: true });

export const LOOKS = [
  L('Everyday', 'Clean', { exposure: 0.12, contrast: 8, highlights: -22, shadows: 22, whites: 10, blacks: -6, vibrance: 14, clarity: 6 }),
  L('Everyday', 'Bright', { exposure: 0.35, contrast: 4, highlights: -30, shadows: 34, whites: 14, vibrance: 16, temp: 4 }),
  L('Everyday', 'Punch', { contrast: 26, highlights: -30, shadows: 18, whites: 14, blacks: -16, vibrance: 26, clarity: 16, dehaze: 6 }),
  L('Portrait', 'Soft Skin', { exposure: 0.18, contrast: -6, highlights: -24, shadows: 18, texture: -22, clarity: -8, temp: 5, vibrance: 8, mixSat: mix({ Orange: -8, Red: -6 }), mixLum: mix({ Orange: 14 }) }),
  L('Portrait', 'Golden Hour', { temp: 20, tint: 4, highlights: -26, shadows: 16, vibrance: 10, gradeHighHue: 42, gradeHighSat: 26, gradeShadowHue: 24, gradeShadowSat: 10, glow: 16 }),
  L('Cinematic', 'Teal Orange', { contrast: 14, highlights: -28, shadows: 12, blacks: 8, gradeShadowHue: 196, gradeShadowSat: 34, gradeHighHue: 34, gradeHighSat: 26, mixHue: mix({ Blue: -30, Aqua: -10, Yellow: -20 }), vibrance: 8, vignette: -14 }),
  L('Cinematic', 'Night City', { exposure: -0.1, contrast: 18, highlights: -40, shadows: 14, temp: -14, tint: 8, gradeShadowHue: 226, gradeShadowSat: 34, gradeHighHue: 316, gradeHighSat: 14, clarity: 12, dehaze: 8 }),
  L('Film', 'Faded', { contrast: -10, curve: [[0, 26], [64, 70], [190, 194], [255, 240]], saturation: -14, temp: 5, grain: 22, gradeShadowHue: 210, gradeShadowSat: 12 }),
  L('Film', 'Warm Film', { curve: [[0, 14], [60, 54], [190, 202], [255, 246]], temp: 12, tint: 5, saturation: -6, mixHue: mix({ Green: -26, Yellow: -10 }), mixSat: mix({ Green: -24, Blue: -20 }), grain: 26, grainSize: 32 }),
  L('Outdoor', 'Landscape', { contrast: 12, highlights: -46, shadows: 32, whites: 14, blacks: -10, vibrance: 28, clarity: 20, dehaze: 14, mixLum: mix({ Blue: -18 }), mixSat: mix({ Blue: 10, Green: -6 }) }),
  L('Outdoor', 'Moody Green', { exposure: -0.15, contrast: 10, highlights: -34, blacks: 10, temp: -6, mixHue: mix({ Green: 26, Yellow: -14 }), mixSat: mix({ Green: -46, Yellow: -30 }), mixLum: mix({ Green: -20 }), vignette: -18 }),
  L('Food', 'Fresh Food', { exposure: 0.22, highlights: -20, shadows: 18, whites: 12, temp: 6, vibrance: 22, clarity: 10, texture: 12, mixSat: mix({ Red: 10, Orange: 8, Green: 6 }) }),
  L('B&W', 'Classic B&W', { saturation: -100, contrast: 20, highlights: -16, shadows: 10, whites: 12, blacks: -14, clarity: 12 }),
  L('B&W', 'Matte B&W', { saturation: -100, contrast: 4, curve: [[0, 30], [128, 126], [255, 236]], grain: 26, clarity: 8 }),
];
