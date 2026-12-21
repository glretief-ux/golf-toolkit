// Ball tracking from camera frames by frame differencing. Pure functions on grayscale arrays.

export function toGray(rgba, n, out = new Uint8Array(n)) {
  for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return out;
}

export function boxMean(gray, w, h, cx, cy, r) {
  let s = 0, n = 0;
  for (let y = Math.max(0, cy - r | 0); y <= Math.min(h - 1, cy + r | 0); y++) {
    for (let x = Math.max(0, cx - r | 0); x <= Math.min(w - 1, cx + r | 0); x++) { s += gray[y * w + x]; n++; }
  }
  return n ? s / n : 0;
}

export function boxMax(gray, w, h, cx, cy, r) {
  let m = 0;
  for (let y = Math.max(0, cy - r | 0); y <= Math.min(h - 1, cy + r | 0); y++) {
    for (let x = Math.max(0, cx - r | 0); x <= Math.min(w - 1, cx + r | 0); x++) if (gray[y * w + x] > m) m = gray[y * w + x];
  }
  return m;
}

// Moving bright blobs between two frames. A ball that arrives somewhere brighter than before shows as a positive difference.
export function findBlobs(cur, prev, w, h, { thr = 26, minArea = 1, maxArea = 500, maxSize = 45, roi = null, absolute = false } = {}) {
  const x0 = roi ? Math.max(1, roi.x0 | 0) : 1, x1 = roi ? Math.min(w - 2, roi.x1 | 0) : w - 2;
  const y0 = roi ? Math.max(1, roi.y0 | 0) : 1, y1 = roi ? Math.min(h - 2, roi.y1 | 0) : h - 2;
  const seen = new Uint8Array(w * h);
  const blobs = [];
  const stack = [];
  const hit = (i) => { const d = cur[i] - prev[i]; return absolute ? d > thr || d < -thr : d > thr; };
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (seen[i] || !hit(i)) continue;
      let area = 0, sx = 0, sy = 0, sw = 0, bx0 = x, bx1 = x, by0 = y, by1 = y, peak = 0;
      stack.length = 0; stack.push(i); seen[i] = 1;
      let tooBig = false;
      while (stack.length) {
        const k = stack.pop();
        const kx = k % w, ky = (k / w) | 0;
        const d = Math.abs(cur[k] - prev[k]);
        area++; sx += kx * d; sy += ky * d; sw += d; if (d > peak) peak = d;
        if (kx < bx0) bx0 = kx; if (kx > bx1) bx1 = kx; if (ky < by0) by0 = ky; if (ky > by1) by1 = ky;
        if (area > maxArea) { tooBig = true; }
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = kx + dx, ny = ky + dy;
            if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
            const ni = ny * w + nx;
            if (!seen[ni] && hit(ni)) { seen[ni] = 1; stack.push(ni); }
          }
        }
        if (tooBig && stack.length > 2000) break;
      }
      const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
      if (tooBig || area < minArea || bw > maxSize || bh > maxSize) continue;
      blobs.push({ x: sx / sw, y: sy / sw, area, w: bw, h: bh, peak, cur: cur[Math.round(sy / sw) * w + Math.round(sx / sw)] });
    }
  }
  return blobs;
}

// Remembers what the ball looked like, so the next one can be recognised in about the same place.
export function ballLook(gray, w, h, ball) {
  const k = w / 640, r = Math.max(4, Math.round(7 * k));
  const peak = boxMax(gray, w, h, ball.u, ball.v, r);
  return { peak, contrast: peak - boxMean(gray, w, h, ball.u, ball.v, Math.round(r * 2)) };
}

// Looks for a resting ball near the old spot. Returns its centre {u, v}, or null when there is none.
export function findRestingBall(gray, w, h, near, look, reach = 26) {
  const k = w / 640, R = Math.round(reach * k);
  const x0 = Math.max(0, Math.round(near.u) - R), x1 = Math.min(w - 1, Math.round(near.u) + R);
  const y0 = Math.max(0, Math.round(near.v) - R), y1 = Math.min(h - 1, Math.round(near.v) + R);
  const cut = look.peak - Math.max(12, look.contrast * 0.4);
  let best = null, bd = Infinity;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (gray[y * w + x] < cut) continue;
    const d = Math.hypot(x - near.u, y - near.v);
    if (d < bd) { bd = d; best = { x, y }; }
  }
  if (!best) return null;
  let su = 0, sv = 0, n = 0; const r = Math.round(12 * k);
  for (let y = Math.max(0, best.y - r); y <= Math.min(h - 1, best.y + r); y++) for (let x = Math.max(0, best.x - r); x <= Math.min(w - 1, best.x + r); x++) {
    if (gray[y * w + x] >= cut) { su += x; sv += y; n++; }
  }
  if (n > 0.6 * (2 * r + 1) ** 2) return null; // a large bright area (a shoe, a towel), not a ball
  const hit = { u: su / n, v: sv / n }, now = ballLook(gray, w, h, hit);
  return now.contrast > look.contrast * 0.55 ? hit : null;
}

// Watches the resting ball, notices when it leaves, then follows it frame by frame.
export class ShotTracker {
  constructor({ w, h, ball, fps = 60, maxSeconds = 7 }) {
    Object.assign(this, { w, h, ball, fps, maxSeconds });
    this.k = w / 640; // thresholds below were tuned at 640 px wide
    this.state = 'idle';
    this.points = [];
  }

  arm(gray) {
    this.base = boxMax(gray, this.w, this.h, this.ball.u, this.ball.v, Math.round(7 * this.k));
    this.baseMean = boxMean(gray, this.w, this.h, this.ball.u, this.ball.v, Math.round(7 * this.k));
    this.prev = gray.slice();
    this.state = 'armed'; this.changed = 0; this.misses = 0; this.points = []; this.t0 = null;
  }

  // Returns the current state. Call once per camera frame with the frame time in seconds.
  feed(gray, t) {
    if (this.state === 'armed') {
      const m = boxMax(gray, this.w, this.h, this.ball.u, this.ball.v, Math.round(7 * this.k));
      if (Math.abs(m - this.base) > Math.max(24, 0.4 * (this.base - this.baseMean))) this.changed++; else this.changed = 0;
      if (this.changed >= 2) { this.state = 'tracking'; this.t0 = t; this.lastT = t; }
      this.prev.set(gray);
      return this.state;
    }
    if (this.state !== 'tracking') return this.state;
    const dt = Math.max(0.001, t - this.lastT);
    const n = this.points.length;
    let roi = null, pred = null, gate;
    if (n === 0) {
      gate = this.h * 0.4;
      pred = { x: this.ball.u, y: this.ball.v };
    } else {
      const a = this.points[n - 1], b = this.points[n - 2];
      let vx = 0, vy = 0;
      if (b) { vx = (a.u - b.u) / (a.t - b.t); vy = (a.v - b.v) / (a.t - b.t); }
      const gap = t - (this.t0 + a.t);
      pred = { x: a.u + vx * gap, y: a.v + vy * gap };
      gate = n === 1 ? this.h * 0.3 : (14 + 10 * this.misses) * this.k + 1.2 * Math.hypot(vx, vy) * dt;
      roi = { x0: pred.x - gate, x1: pred.x + gate, y0: pred.y - gate, y1: pred.y + gate };
    }
    const blobs = findBlobs(gray, this.prev, this.w, this.h, { roi, maxArea: (n ? 120 : 400) * this.k * this.k, maxSize: (n ? 30 : 45) * this.k, minArea: 1 });
    let best = null, bd = Infinity;
    for (const b of blobs) {
      const d = Math.hypot(b.x - pred.x, b.y - pred.y);
      if (d < gate && d < bd) { bd = d; best = b; }
    }
    if (best) {
      this.points.push({ t: t - this.t0, u: best.x, v: best.y, area: best.area });
      this.misses = 0; this.lastT = t;
    } else {
      this.misses++;
      this.lastT = t;
    }
    this.prev.set(gray);
    const give = Math.max(5, Math.round(this.fps * 0.25));
    if ((this.points.length >= 5 && this.misses > give) || t - this.t0 > this.maxSeconds || (this.points.length === 0 && t - this.t0 > 1.2)) {
      this.state = 'done';
    }
    return this.state;
  }
}
