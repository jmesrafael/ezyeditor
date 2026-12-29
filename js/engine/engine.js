// Runs the photo through the shaders. The same code draws the screen, the small
// previews and the full-size saved file, so what you see is what you save.
// Large photos are saved in tiles to keep memory use low.

import * as S from './shaders.js';
import { frameToSource, turned, outputSize } from './geometry.js';
import { defaults } from '../settings.js';

const PAD = 14;          // extra pixels around each tile for sharpening and noise reduction
const BASE = 640;        // long side of the small brightness map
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
    this.fboRead = null; this.image = null;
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

  /** A reusable drawing surface. half = 16-bit float, otherwise 8-bit. */
  #target(name, w, h, half = true) {
    const gl = this.gl; let t = this.targets[name];
    if (t && t.w === w && t.h === h) return t;
    if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); }
    const tex = this.#texture(half ? gl.LINEAR : gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 1, half ? gl.RGBA16F : gl.RGBA8, w, h);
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
    this.src = this.#texture(gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.image = { W, H }; this.imageKey = (this.imageKey || 0) + 1;
  }

  #steps(s, total, tile, final, opts = {}) {
    const { W, H } = this.image, crop = opts.wholeFrame ? { x: 0, y: 0, w: 1, h: 1 } : s.crop;
    const [OW, OH] = turned(s, W, H), full = Math.max(OW * crop.w, OH * crop.h), long = Math.max(total[0], total[1]);
    const px = long / full * full / REF;                         // radii follow the finished photo's size
    const near = Math.max(0.4, Math.min(3, long / Math.min(full, REF * 1.7)));  // sharpening and noise: close to real pixels
    const e = Math.pow(2, s.exposure);
    const pre = { uWB: whiteGains(s.temp, s.tint), uExposure: e, uShoulder: s.exposure > 0 ? Math.pow(2, s.exposure / 2.2) : 1, uLensVig: s.lensVignette / 100 * 0.9 };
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
    const tone = {
      ...pre, uBase: base.tex, uCurve: this.curveTex, uPx: Math.max(0.6, px * 1.3), uHasCurve: curved,
      uContrast: c(s.contrast), uHigh: c(s.highlights), uShad: c(s.shadows), uWhite: c(s.whites), uBlack: c(s.blacks),
      uTexture: c(s.texture), uClarity: c(s.clarity), uDehaze: c(s.dehaze), uVib: c(s.vibrance), uSat: c(s.saturation),
      uHasMix: [...s.mixHue, ...s.mixSat, ...s.mixLum].some(Boolean), uMixH: s.mixHue.map(c), uMixS: s.mixSat.map(c), uMixL: s.mixLum.map(c),
      uGS: [s.gradeShadowHue, c(s.gradeShadowSat), c(s.gradeShadowLum)], uGH: [s.gradeHighHue, c(s.gradeHighSat), c(s.gradeHighLum)],
    };

    let glow = small;
    if (s.glow > 0) {
      glow = this.#target('glow', bw, bh); const g2 = this.#target('glow2', bw, bh), r = Math.max(bw, bh) * 0.045;
      this.#draw('TONE', glow, { ...tone, uTexture: 0, uTex: small.tex, uTile: [0, 0, bw, bh] });
      this.#draw('BLUR', g2, { uTex: glow.tex, uDir: [1, 0], uR: r }); this.#draw('BLUR', glow, { uTex: g2.tex, uDir: [0, 1], uR: r });
    }

    // the tile itself, with some margin
    const [tx, ty, tw, th] = tile, w = tw + 2 * PAD, h = th + 2 * PAD, wide = [tx - PAD, ty - PAD, total[0], total[1]];
    let cur = this.#target('main', w, h);
    this.#draw('GEOMETRY', cur, { ...geo(total[0], total[1]), uTile: wide });
    if (s.noise > 0 || s.colorNoise > 0) {
      const n = this.#target('clean', w, h);
      this.#draw('DENOISE', n, { uTex: cur.tex, uN: [c(s.noise), c(s.noiseDetail), c(s.noiseContrast)], uCN: [c(s.colorNoise), c(s.colorNoiseDetail), c(s.colorNoiseSmooth)], uPx: near });
      cur = n;
    }
    const out = this.#target('tone', w, h);
    this.#draw('TONE', out, { ...tone, uTex: cur.tex, uTile: wide });
    this.#draw('FINISH', final, {
      uTex: out.tex, uGlowTex: glow.tex, uTile: [tx, ty, total[0], total[1]], uPad: [PAD, PAD], uFlipH: final ? 0 : this.canvas.height, uPx: near,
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
