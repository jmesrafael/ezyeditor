// Masks as Lightroom writes them (crs:MaskGroupBasedCorrections). Only masks Lightroom
// can hold exactly: linear, radial and luminance parts that are added together. All other
// masks stay in our own copy of the settings.
import { KINDS, activeMasks } from '../masks.js';

const CAN = ['linear', 'radial', 'lum'];
export const forAdobe = (masks) => activeMasks(masks).filter((m) => m.parts.every((p) => CAN.includes(p.type) && p.op === 'add') && (!m.invert || m.parts.length === 1));

const LOCAL = {
  LocalExposure2012: ['exposure', 4], LocalContrast2012: ['contrast', 100], LocalHighlights2012: ['highlights', 100], LocalShadows2012: ['shadows', 100], LocalWhites2012: ['whites', 100], LocalBlacks2012: ['blacks', 100],
  LocalTemperature: ['temp', 100], LocalTint: ['tint', 100], LocalSaturation: ['saturation', 100], LocalHue: ['hue', 180], LocalTexture: ['texture', 100], LocalClarity2012: ['clarity', 100], LocalDehaze: ['dehaze', 100],
  LocalSharpness: ['sharpen', 100], LocalLuminanceNoise: ['noise', 100],
};
const ZERO = ['LocalExposure', 'LocalContrast', 'LocalClarity', 'LocalBrightness', 'LocalToningHue', 'LocalToningSaturation', 'LocalMoire', 'LocalDefringe', 'LocalGrain'];
const n6 = (v) => String(+v.toFixed(6) || 0), lim = (v) => Math.max(0, Math.min(1, v));

/** XMP element for the masks, or ''. aspect = width / height of the photo, id() makes a new 32 digit id. */
export function masksToXmp(masks, { aspect = 1.5, id, esc }) {
  const list = forAdobe(masks); if (!list.length) return '';
  const attrs = (o, pad) => Object.entries(o).map(([k, v]) => `\n${pad}crs:${k}="${esc(v)}"`).join('');
  const part = (p, i, invert) => {
    const base = { What: { linear: 'Mask/Gradient', radial: 'Mask/CircularGradient', lum: 'Mask/RangeMask' }[p.type], MaskActive: 'true', MaskName: `${KINDS[p.type]} ${i + 1}`, MaskBlendMode: '0', MaskInverted: String(p.invert !== invert), MaskSyncID: id(), MaskValue: '1' };
    let inside = '';
    if (p.type === 'linear') Object.assign(base, { ZeroX: n6(p.x2), ZeroY: n6(p.y2), FullX: n6(p.x1), FullY: n6(p.y1) });
    else if (p.type === 'radial') Object.assign(base, { Top: n6(p.cy - p.ry), Left: n6(p.cx - p.rx / aspect), Bottom: n6(p.cy + p.ry), Right: n6(p.cx + p.rx / aspect), Angle: n6(p.angle), Midpoint: '50', Roundness: '0', Feather: n6(p.feather), Flipped: 'true', Version: '2' });
    else { const f = p.feather / 200, r = [p.lo / 100 - f, p.lo / 100, p.hi / 100, p.hi / 100 + f].map((v) => lim(v).toFixed(6)).join(' '); inside = `\n         <crs:CorrectionRangeMask${attrs({ Version: '3', Type: '2', Invert: 'false', SampleType: '0', LumRange: r }, '          ')}/>\n        `; }
    return `       <rdf:li>\n        <rdf:Description${attrs(base, '         ')}>${inside}</rdf:Description>\n       </rdf:li>\n`;
  };
  const one = (m) => {
    const o = { What: 'Correction', CorrectionAmount: '1', CorrectionActive: 'true', CorrectionName: m.name, CorrectionSyncID: id() };
    for (const k of ZERO) o[k] = '0';
    for (const [k, [key, by]] of Object.entries(LOCAL)) o[k] = n6(Math.max(-1, Math.min(1, m.adj[key] * m.amount / 100 / by)));
    return `    <rdf:li>\n     <rdf:Description${attrs(o, '      ')}>\n     <crs:CorrectionMasks>\n      <rdf:Seq>\n${m.parts.map((p, i) => part(p, i, m.invert)).join('')}      </rdf:Seq>\n     </crs:CorrectionMasks>\n     </rdf:Description>\n    </rdf:li>\n`;
  };
  return `   <crs:MaskGroupBasedCorrections>\n    <rdf:Seq>\n${list.map(one).join('')}    </rdf:Seq>\n   </crs:MaskGroupBasedCorrections>\n`;
}
