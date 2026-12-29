// Draws brush strokes into a grey picture (white = selected). While painting only the
// new dabs are added, so long strokes stay fast.
const LONG = 1536;

export class BrushMap {
  constructor(W, H) {
    const k = LONG / Math.max(W, H), c = this.canvas = document.createElement('canvas');
    c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
    this.x = c.getContext('2d', { alpha: false }); this.strokes = null;
  }

  /** Returns true when the picture changed. */
  update(strokes) {
    if (this.strokes !== strokes) { this.strokes = strokes; this.stroke = 0; this.point = 0; this.x.globalCompositeOperation = 'source-over'; this.x.fillStyle = '#000'; this.x.fillRect(0, 0, this.canvas.width, this.canvas.height); this.fresh = true; }
    let drawn = this.fresh; this.fresh = false;
    for (; this.stroke < strokes.length; this.stroke++, this.point = 0) {
      const s = strokes[this.stroke];
      if (this.point < s.pts.length) { this.#dabs(s); drawn = true; }
      if (this.stroke === strokes.length - 1) break; // the last stroke may still grow
    }
    return drawn;
  }

  #stamp(s, r) {
    const key = [r, s.feather, s.flow, s.erase].join(); if (this.stampKey === key) return this.stampPic;
    const n = Math.ceil(r) * 2 + 2, c = document.createElement('canvas'); c.width = c.height = n;
    const x = c.getContext('2d'), hard = Math.min(0.96, 1 - s.feather / 100), g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, r);
    const grey = (a) => { const v = Math.round(255 * (s.erase ? 1 - a : a)); return `rgb(${v},${v},${v})`; };
    for (let i = 0; i <= 12; i++) { const t = i / 12; g.addColorStop(hard + (1 - hard) * t, grey((1 - t * t * (3 - 2 * t)) * s.flow / 100)); }
    x.fillStyle = g; x.fillRect(0, 0, n, n); this.stampKey = key; return this.stampPic = c;
  }

  #dabs(s) {
    const { width: W, height: H } = this.canvas, r = Math.max(0.8, s.size * Math.max(W, H)), pic = this.#stamp(s, r), x = this.x, half = pic.width / 2, step = Math.max(0.7, r * 0.16);
    x.globalCompositeOperation = s.erase ? 'darken' : 'lighten';
    for (; this.point < s.pts.length; this.point++) {
      const [px, py] = s.pts[this.point], [qx, qy] = s.pts[Math.max(0, this.point - 1)], n = Math.max(1, Math.ceil(Math.hypot((px - qx) * W, (py - qy) * H) / step));
      for (let i = 1; i <= n; i++) x.drawImage(pic, (qx + (px - qx) * i / n) * W - half, (qy + (py - qy) * i / n) * H - half);
    }
  }
}
