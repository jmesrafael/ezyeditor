// Runs the photo through the shaders. The same code draws the screen, the small
// previews and the full-size saved file, so what you see is what you save.
// Large photos are saved in tiles to keep memory use low.

import * as S from './shaders.js';
import { frameToSource, turned, outputSize } from './geometry.js';
import { defaults } from '../settings.js';
import { withProfile } from '../profiles.js';
import { MASK_SLIDERS, MAX_MASKS, activeMasks, rasterKey } from '../masks.js';
import { BrushMap } from './brush.js';

const PAD = 14;          // extra pixels around each tile for sharpening and noise reduction
const BASE = 640;        // long side of the small brightness map
const KIND = { linear: 0, radial: 1, brush: 2, subject: 2, background: 2, sky: 2, object: 2, depth: 3, lum: 4, color: 5 };
const REF = 2400;        // slider radii are set for a photo with this long side

/** Smooth monotone curve through the points, as 256 values 0..1. */
export function curveTable(points) {
  const p = [...points].sort((a, b) => a[0] - b[0]), n = p.length, out = new Float32Array(256);
  if (n < 2) return out.map((_, i) => i / 255);
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-6, p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = Math.hypot(a, b);
    if (h > 3) { m[i] = 3 * a / h * d[i]; m[i + 1] = 3 * b / h * d[i]; }
  }
  for (let x = 0; x < 256; x++) {
    let v;
    if (x <= p[0][0]) v = p[0][1]; else if (x >= p[n - 1][0]) v = p[n - 1][1]; else {
      let i = 0; while (x > p[i + 1][0]) i++;
      const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t;
      v = (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
    }
    out[x] = Math.max(0, Math.min(1, v / 255));
  }
  return out;
}

/** Colour gains for the Temp and Tint sliders, keeping brightness the same. */
export function whiteGains(temp, tint) {
  const t = temp / 100, g = tint / 100;
  const r = Math.pow(2, t * 0.55 + g * 0.16), b = Math.pow(2, -t * 0.7 + g * 0.16), gr = Math.pow(2, -g * 0.3 + t * 0.03);
  const l = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
  return [r / l, gr / l, b / l];
}

const linear = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

export class Engine {
  constructor(canvas = document.createElement('canvas')) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser cannot run the editor (WebGL2 is missing). Please update your browser.');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This device cannot run the editor (no high-precision color support).');
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.programs = {}; this.targets = {};
    gl.bindVertexArray(gl.createVertexArray());
    this.curveTex = this.#texture(gl.NEAREST);
    this.none = this.#texture(gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.image = null; this.rasters = new Map(); this.brushes = new Map();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.onlost?.(); });
  }

  #texture(filter) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter);
    return t;
  }

  #program(name) {
    if (this.programs[name]) return this.programs[name];
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, S.VERT], [gl.FRAGMENT_SHADER, S[name]]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(name + ': ' + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(name + ': ' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), k = a.name.replace('[0]', ''); u[k] = { at: gl.getUniformLocation(p, a.name), type: a.type }; }
    return this.programs[name] = { p, u };
  }

  /** A reusable drawing surface. half = 16-bit float, otherwise 8-bit. levels = also smaller copies of it. */
  #target(name, w, h, half = true, levels = 1) {
    const gl = this.gl; let t = this.targets[name];
    if (t && t.w === w && t.h === h) return t;
    if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); }
    const tex = this.#texture(half ? gl.LINEAR : gl.NEAREST);
    if (levels > 1) { levels = Math.min(levels, 1 + Math.floor(Math.log2(Math.max(w, h)))); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    gl.texStorage2D(gl.TEXTURE_2D, levels, half ? gl.RGBA16F : gl.RGBA8, w, h);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return this.targets[name] = { tex, fbo, w, h };
  }

  #draw(name, target, uniforms) {
    const gl = this.gl, { p, u } = this.#program(name); let unit = 0;
    gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : this.canvas.width, target ? target.h : this.canvas.height);
    for (const k in uniforms) {
      const loc = u[k], v = uniforms[k]; if (!loc) continue;
      switch (loc.type) {
        case gl.SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(loc.at, unit++); break;
        case gl.FLOAT: typeof v === 'number' ? gl.uniform1f(loc.at, v) : gl.uniform1fv(loc.at, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(loc.at, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(loc.at, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(loc.at, v); break;
        case gl.INT: gl.uniform1i(loc.at, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(loc.at, true, v); break;
        default: gl.uniform1i(loc.at, v ? 1 : 0);
      }
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Puts a photo (ImageBitmap or canvas) on the graphics chip. */
  setImage(bitmap) {
    const gl = this.gl, { width: W, height: H } = bitmap;
    if (Math.max(W, H) > this.maxTex) throw new Error('This photo is too large for this device.');
    if (this.src) gl.deleteTexture(this.src);
    for (const x of [...this.rasters.values(), ...this.brushes.values()]) gl.deleteTexture(x.tex);
    this.rasters.clear(); this.brushes.clear();
    this.src = this.#texture(gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.image = { W, H }; this.imageKey = (this.imageKey || 0) + 1;
  }

  #grey(pic) {
    const gl = this.gl, tex = this.#texture(gl.LINEAR); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, pic.width, pic.height, 0, gl.RED, gl.UNSIGNED_BYTE, pic.data); return tex;
  }
  /** Adds a picture made by the on-device AI: subject, sky, depth or an object. */
  setRaster(key, pic) {
    const old = this.rasters.get(key); if (old) this.gl.deleteTexture(old.tex);
    const r = { tex: this.#grey(pic), pic };
    if (key === 'depth') { // automatic focus: the nearest larger thing around the middle
      const n = new Uint32Array(256), { width: w, height: h } = pic; let all = 0, sum = 0;
      for (let y = h * 0.2 | 0; y < h * 0.85; y++) for (let x = w * 0.2 | 0; x < w * 0.8; x++) { n[pic.data[y * w + x]]++; all++; }
      let v = 255; while (v > 0 && (sum += n[v]) < all * 0.15) v--;
      r.focus = v / 255;
    }
    this.rasters.set(key, r);
  }
  #brush(part) {
    const gl = this.gl; let b = this.brushes.get(part.id);
    if (!b) this.brushes.set(part.id, b = { map: new BrushMap(this.image.W, this.image.H), tex: this.#texture(gl.LINEAR) });
    if (b.map.update(part.strokes)) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, b.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, b.map.canvas); }
    return b.tex;
  }

  /** True when a part cannot be drawn yet: nothing picked, or its AI picture is not ready. */
  #missing(p) { const key = rasterKey(p); return key ? !this.rasters.has(key) : p.type === 'object' || (p.type === 'color' && !p.samples.length); }

  /** Draws the masks for one surface: eight masks fit in the channels of two textures. */
  #masks(list, id, w, h, where) {
    const gl = this.gl, tex = [this.none, this.none];
    for (let at = 0; at < list.length; at += 4) {
      const t = this.#target('mask' + at + id, w, h, false); tex[at / 4] = t.tex;
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND);
      list.slice(at, at + 4).forEach((m, c) => {
        gl.colorMask(c === 0, c === 1, c === 2, c === 3);
        m.parts.forEach((p, i) => {
          const key = rasterKey(p), missing = this.#missing(p);
          if (i && p.op === 'intersect') { gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ZERO, gl.SRC_COLOR); }
          else if (i && p.op === 'subtract') { gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR); }
          else { gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE); }
          if (missing) { if (p.op !== 'intersect' || !i) return; }
          const u = { ...where, uKind: KIND[p.type], uInvert: p.invert !== (p.type === 'background'), uRaster: this.none, uP: [0, 0, 0, 0], uQ: [0, 0, 0, 0], uS: new Float32Array(20) };
          if (missing) Object.assign(u, { uKind: 9, uInvert: true });
          else if (key) u.uRaster = this.rasters.get(key).tex; else if (p.type === 'brush') u.uRaster = this.#brush(p);
          if (p.type === 'linear') u.uP = [p.x1, p.y1, p.x2, p.y2];
          else if (p.type === 'radial') { u.uP = [p.cx, p.cy, p.rx, p.ry]; u.uQ = [p.angle * Math.PI / 180, p.feather / 100, 0, 0]; }
          else if (p.type === 'lum' || p.type === 'depth') u.uP = [p.lo / 100, p.hi / 100, p.feather / 200, 0];
          else if (p.type === 'color') { u.uP = [p.range / 100, 0, 0, 0]; p.samples.slice(0, 5).forEach((q, n) => u.uS.set([...q.map(linear), 1], n * 4)); }
          this.#draw('PART', t, u);
        });
        if (m.invert && m.parts.some((p) => !this.#missing(p))) { gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ZERO); this.#draw('PART', t, { ...where, uKind: 9, uInvert: false, uRaster: this.none }); }
      });
      gl.colorMask(true, true, true, true); gl.disable(gl.BLEND);
    }
    return { uM0: tex[0], uM1: tex[1] };
  }

  #steps(input, total, tile, final, opts = {}) {
    const s = withProfile(input), { W, H } = this.image, crop = opts.wholeFrame ? { x: 0, y: 0, w: 1, h: 1 } : s.crop;
    const [OW, OH] = turned(s, W, H), full = Math.max(OW * crop.w, OH * crop.h), long = Math.max(total[0], total[1]);
    const px = long / full * full / REF;                         // radii follow the finished photo's size
    const near = Math.max(0.4, Math.min(3, long / Math.min(full, REF * 1.7)));  // sharpening and noise: close to real pixels
    const e = Math.pow(2, s.exposure);
    const pre = { uWB: whiteGains(s.temp, s.tint), uExposure: e, uLensVig: s.lensVignette / 100 * 0.9 };
    const geo = (tw, th) => ({
      uSrc: this.src, uMap: frameToSource(s, W, H), uCrop: [crop.x, crop.y, crop.w, crop.h], uDist: -s.distortion / 100 * 0.28,
      uAspect: W / H, uLod: Math.max(0, Math.log2(Math.max(OW * crop.w / tw, OH * crop.h / th)) - 0.35),
    });

    // small brightness map (whole photo, so tiles match each other)
    const k = Math.min(1, BASE / long), bw = Math.max(2, Math.round(total[0] * k)), bh = Math.max(2, Math.round(total[1] * k));
    const small = this.#target('small', bw, bh), a = this.#target('a', bw, bh), b = this.#target('b', bw, bh), base = this.#target('base', bw, bh);
    const key = JSON.stringify([total, crop, geo(bw, bh).uMap, pre, s.distortion, this.imageKey]);
    if (this.baseKey !== key) {
      this.#draw('GEOMETRY', small, { ...geo(bw, bh), uTile: [0, 0, bw, bh] });
      this.#draw('STATS', a, { uTex: small.tex, ...pre });
      const r = Math.max(bw, bh) * 0.035;
      const blur = (x, y, dir, rr) => this.#draw('BLUR', y, { uTex: x.tex, uDir: dir, uR: rr });
      blur(a, b, [1, 0], r); blur(b, a, [0, 1], r);
      this.#draw('GUIDE', b, { uTex: a.tex });
      blur(b, a, [1, 0], r); blur(a, base, [0, 1], r);
      this.baseKey = key;
    }

    const curved = s.curve.length !== 2 || s.curve[0][0] || s.curve[0][1] || s.curve[1][0] !== 255 || s.curve[1][1] !== 255;
    if (curved && this.curveKey !== JSON.stringify(s.curve)) {
      const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.curveTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 256, 1, 0, gl.RED, gl.FLOAT, curveTable(s.curve)); this.curveKey = JSON.stringify(s.curve);
    }
    const c = (v) => v / 100;
    const shown = opts.overlay && s.masks.find((m) => m.id === opts.overlay), masks = activeMasks(s.masks); if (shown && !masks.includes(shown)) masks.push(shown);
    masks.length = Math.min(masks.length, MAX_MASKS);
    const sliders = new Float32Array(MAX_MASKS * 16), blank = { uMasks: 0, uA: sliders, uM0: this.none, uM1: this.none };
    masks.forEach((m, i) => { if (m.on) MASK_SLIDERS.forEach(([k], j) => { sliders[i * 16 + j] = m.adj[k] * m.amount / 100 * (k === 'exposure' || k === 'hue' ? 1 : 0.01); }); });
    const local = (id, w, h, where) => masks.length ? { uMasks: masks.length, uA: sliders, ...this.#masks(masks, id, w, h, where) } : blank;
    const tone = {
      ...pre, uBase: base.tex, uCurve: this.curveTex, uStops: s.exposure, uPx: Math.max(0.6, px * 1.3), uHasCurve: curved,
      uContrast: c(s.contrast), uHigh: c(s.highlights), uShad: c(s.shadows), uWhite: c(s.whites), uBlack: c(s.blacks),
      uTexture: c(s.texture), uClarity: c(s.clarity), uDehaze: c(s.dehaze), uVib: c(s.vibrance), uSat: c(s.saturation),
      uHasMix: [...s.mixHue, ...s.mixSat, ...s.mixLum].some(Boolean), uMixH: s.mixHue.map(c), uMixS: s.mixSat.map(c), uMixL: s.mixLum.map(c),
      uGS: [s.gradeShadowHue, c(s.gradeShadowSat), c(s.gradeShadowLum)], uGH: [s.gradeHighHue, c(s.gradeHighSat), c(s.gradeHighLum)],
    };

    let glow = small;
    if (s.glow > 0) {
      glow = this.#target('glow', bw, bh); const g2 = this.#target('glow2', bw, bh), r = Math.max(bw, bh) * 0.045;
      this.#draw('TONE', glow, { ...tone, ...local('small', bw, bh, { ...geo(bw, bh), uTile: [0, 0, bw, bh] }), uTexture: 0, uTex: small.tex, uTile: [0, 0, bw, bh] });
      this.#draw('BLUR', g2, { uTex: glow.tex, uDir: [1, 0], uR: r }); this.#draw('BLUR', glow, { uTex: g2.tex, uDir: [0, 1], uR: r });
    }

    // the tile itself, with some margin
    const depth = s.lensBlur > 0 ? this.rasters.get('depth') : null, radius = depth ? c(s.lensBlur) * 0.02 * long : 0;
    // Lens Blur needs a wider margin, in steps of 32 so all tiles use the same smaller copies
    const pad = depth ? Math.ceil((radius + 4) / 32) * 32 : PAD, even = (v) => (depth ? Math.ceil(v / 32) * 32 : v);
    const [tx, ty, tw, th] = tile, w = even(tw + 2 * pad), h = even(th + 2 * pad), wide = [tx - pad, ty - pad, total[0], total[1]], where = { ...geo(total[0], total[1]), uTile: wide };
    let cur = this.#target('main', w, h);
    this.#draw('GEOMETRY', cur, where);
    const part = local('', w, h, where);
    if (s.noise > 0 || s.colorNoise > 0 || masks.some((m) => m.adj.noise > 0)) {
      const n = this.#target('clean', w, h);
      this.#draw('DENOISE', n, { ...part, uTex: cur.tex, uN: [c(s.noise), c(s.noiseDetail), c(s.noiseContrast)], uCN: [c(s.colorNoise), c(s.colorNoiseDetail), c(s.colorNoiseSmooth)], uPx: near });
      cur = n;
    }
    let out = this.#target('tone', w, h);
    this.#draw('TONE', out, { ...tone, ...part, uTex: cur.tex, uTile: wide });
    if (depth) {
      const gl = this.gl, soft = this.#target('lens', w, h, true, 6), done = this.#target('main', w, h), look = { ...where, uTex: out.tex, uDepth: depth.tex, uFocus: [s.lensFocus > 0 ? c(s.lensFocus) : depth.focus, c(s.lensRange) * 0.4] };
      this.#draw('LENS1', soft, look); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, soft.tex); gl.generateMipmap(gl.TEXTURE_2D);
      this.#draw('LENS2', done, { ...look, uWide: soft.tex, uR: radius }); out = done;
    }
    this.#draw('FINISH', final, {
      ...part, uShow: shown ? masks.indexOf(shown) : -1, uTex: out.tex, uGlowTex: glow.tex, uTile: [tx, ty, total[0], total[1]], uPad: [pad, pad], uFlipH: final ? 0 : this.canvas.height, uPx: near,
      uSharp: [s.sharpen / 100, s.sharpRadius, c(s.sharpDetail), c(s.sharpMask)], uFringe: c(s.fringe), uGlow: c(s.glow),
      uVig: opts.wholeFrame ? [0, 0, 0, 0, 0] : [c(s.vignette), c(s.vigMidpoint), c(s.vigFeather), c(s.vigRoundness), c(s.vigHighlights)],
      uGrain: [c(s.grain), c(s.grainSize), c(s.grainRough)],
    });
  }

  /** Draws the visible part. total = size of the whole photo on screen, view = [x, y, w, h] in it. */
  draw(settings, total, view, opts) {
    if (!this.image || this.lost) return;
    const [, , w, h] = view; if (this.canvas.width !== w) this.canvas.width = w; if (this.canvas.height !== h) this.canvas.height = h;
    this.#steps(settings, total, view, null, opts);
  }

  /** Finished pixels (RGBA) of a w x h version of the photo. */
  pixels(settings, w, h, opts) {
    const gl = this.gl, size = 1280, out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += size) for (let x = 0; x < w; x += size) {
      const tw = Math.min(size, w - x), th = Math.min(size, h - y), t = this.#target('read', tw, th, false);
      this.#steps(settings, [w, h], [x, y, tw, th], t, opts);
      const part = new Uint8Array(tw * th * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, part);
      if (tw === w) out.set(part, y * w * 4); else for (let r = 0; r < th; r++) out.set(part.subarray(r * tw * 4, (r + 1) * tw * 4), ((y + r) * w + x) * 4);
    }
    return { data: out, width: w, height: h };
  }

  /** Full-size finished photo. */
  full(settings) { const [w, h] = outputSize(settings, this.image.W, this.image.H); return this.pixels(settings, w, h); }

  /** Small finished photo that fits inside `long` pixels. */
  thumb(settings, long) {
    const [w, h] = outputSize(settings, this.image.W, this.image.H), k = Math.min(1, long / Math.max(w, h));
    return this.pixels(settings, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  }

  /** The photo with its crop but without any other edit, for before/after. */
  static unedited(s) {
    const d = defaults();
    for (const k of ['rot90', 'angle', 'aspect', 'crop', 'geoVertical', 'geoHorizontal', 'geoRotate', 'geoAspect', 'geoScale', 'geoX', 'geoY', 'distortion']) d[k] = s[k];
    return d;
  }

  /** Frees the big surfaces after saving. */
  trim() { const gl = this.gl; for (const k in this.targets) { gl.deleteTexture(this.targets[k].tex); gl.deleteFramebuffer(this.targets[k].fbo); } this.targets = {}; this.baseKey = null; }
}
