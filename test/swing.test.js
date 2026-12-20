import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseSwing, LM } from '../src/swing.js';

// Build a synthetic face-on swing: still address, backswing 0.9 s, downswing 0.3 s, finish.
function makeSwing({ backSec = 0.9, downSec = 0.3, turnTop = 0.6, sway = 0 } = {}) {
  const fps = 30, frames = [];
  const total = 0.6 + backSec + downSec + 0.5;
  for (let t = 0; t <= total; t += 1 / fps) {
    let phase; // 0 address, 1 top, 2 impact-ish
    const tb = 0.6, tt = tb + backSec, ti = tt + downSec;
    let k;
    if (t < tb) k = 0; else if (t < tt) k = (t - tb) / backSec; else if (t < ti) k = 1 - (t - tt) / downSec; else k = -0.6 * Math.min(1, (t - ti) / 0.4);
    const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
    const shW = 0.18 * (1 - (1 - turnTop) * Math.max(0, Math.abs(k)));
    const hipW = 0.12 * (1 - 0.3 * Math.max(0, k));
    const cx = 0.5 + sway * Math.max(0, k);
    p[LM.lSh] = { x: cx - shW / 2, y: 0.3 }; p[LM.rSh] = { x: cx + shW / 2, y: 0.3 };
    p[LM.lHip] = { x: cx - hipW / 2, y: 0.55 }; p[LM.rHip] = { x: cx + hipW / 2, y: 0.55 };
    p[LM.nose] = { x: 0.5, y: 0.2 };
    const hy = 0.5 - 0.35 * Math.max(0, k) + (k < 0 ? 0.35 * 0.6 * 0 + 0.2 * k : 0); // hands rise on the backswing and finish high
    const hx = 0.5 + 0.1 * k;
    p[LM.lWr] = { x: hx - 0.01, y: hy }; p[LM.rWr] = { x: hx + 0.01, y: hy };
    frames.push({ t, p });
  }
  return frames;
}

test('finds phases and a 3:1 tempo', () => {
  const r = analyseSwing(makeSwing(), { view: 'face', hand: 'right', aspect: 1 });
  assert.ok(!r.error, r.error);
  assert.ok(Math.abs(r.tempo - 3) < 0.45, 'tempo ' + r.tempo);
  assert.ok(r.phases.start < r.phases.top && r.phases.top < r.phases.impact && r.phases.impact <= r.phases.finish);
  const tempo = r.metrics.find((m) => m.key === 'tempo');
  assert.equal(tempo.status, 'good');
});

test('flags a rushed backswing', () => {
  const r = analyseSwing(makeSwing({ backSec: 0.45, downSec: 0.3 }), { view: 'face', aspect: 1 });
  assert.equal(r.metrics.find((m) => m.key === 'tempo').status, 'work');
  assert.ok(r.tips.length > 0);
});

test('estimates shoulder turn and sway', () => {
  const r = analyseSwing(makeSwing({ turnTop: 0.4, sway: 0.1 }), { view: 'face', hand: 'right', aspect: 1 });
  const sh = r.metrics.find((m) => m.key === 'shoulder');
  assert.ok(sh.value > 55 && sh.value < 75, 'turn ' + sh.value); // acos(0.4) = 66 degrees
  const sway = r.metrics.find((m) => m.key === 'sway');
  assert.ok(Math.abs(sway.value) > 0.3, 'sway ' + sway.value);
});

test('errors cleanly on a still clip', () => {
  const fr = makeSwing().map((f) => ({ ...f, p: makeSwing()[0].p }));
  assert.ok(analyseSwing(fr, { aspect: 1 }).error);
  assert.ok(analyseSwing(fr.slice(0, 5)).error);
});
