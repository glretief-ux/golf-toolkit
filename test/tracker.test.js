import test from 'node:test';
import assert from 'node:assert/strict';
import { ShotTracker, findBlobs } from '../src/tracker.js';
import { simulateFlight, makeCamera, focalFromFov, fitShot } from '../src/flight.js';

const W = 640, H = 360;

function frame(balls, noiseSeed) {
  const g = new Uint8Array(W * H);
  let s = noiseSeed;
  for (let i = 0; i < g.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; g[i] = 70 + (s % 9); } // dark grass with sensor noise
  for (const b of balls) {
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
      if (x * x + y * y <= b.r * b.r) { const px = Math.round(b.x) + x, py = Math.round(b.y) + y; if (px >= 0 && px < W && py >= 0 && py < H) g[py * W + px] = 235; }
    }
  }
  return g;
}

test('blob finder sees a small moving ball', () => {
  const a = frame([{ x: 100, y: 100, r: 1.5 }], 1), b = frame([{ x: 112, y: 96, r: 1.5 }], 2);
  const blobs = findBlobs(b, a, W, H);
  const best = blobs.reduce((m, x) => (!m || x.peak > m.peak ? x : m), null);
  assert.ok(Math.abs(best.x - 112) < 1.5 && Math.abs(best.y - 96) < 1.5);
});

test('tracker follows a synthetic shot and the fit recovers it', () => {
  const f = focalFromFov(W, 65);
  const ball = { u: W / 2, v: H * 0.62 };
  const camera = makeCamera({ view: 'behind', distance: 5, f, w: W, h: H, ballPx: ball });
  const truth = { speed: 46, launch: 16, azimuth: 3, back: 6000, side: 0 };
  const sim = simulateFlight({ ...truth, dt: 0.002 });
  const tr = new ShotTracker({ w: W, h: H, ball, fps: 60 });
  const fps = 60;
  tr.arm(frame([{ x: ball.u, y: ball.v, r: 2 }], 5));
  let t = 0, seed = 10, launched = false;
  const T0 = 0.5; // launch happens half a second in
  for (let i = 0; i < 400 && tr.state !== 'done'; i++, t += 1 / fps) {
    const since = t - T0;
    const balls = [];
    if (since < 0) balls.push({ x: ball.u, y: ball.v, r: 2 });
    else {
      launched = true;
      const k = sim[Math.min(sim.length - 1, Math.round(since / 0.002))];
      const p = camera.project([k.x, k.y, k.z]);
      if (p && p.u > 0 && p.u < W && p.v > 0 && p.v < H) balls.push({ x: p.u, y: p.v, r: 1.6 });
    }
    tr.feed(frame(balls, ++seed), t);
  }
  assert.ok(launched);
  assert.ok(tr.points.length >= 15, 'points ' + tr.points.length);
  const r = fitShot({ obs: tr.points, camera, club: '7i' });
  assert.ok(Math.abs(r.speed - truth.speed) < 8, 'speed ' + r.speed);
  assert.ok(Math.abs(r.azimuth - truth.azimuth) < 3, 'az ' + r.azimuth);
});
