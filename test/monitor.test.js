import test from 'node:test';
import assert from 'node:assert/strict';
import { completeShot, estimateTotal, sessionStats } from '../src/monitor.js';

test('roll-out is small for steep wedges and bigger for driver', () => {
  const driver = estimateTotal(200, 12), wedge = estimateTotal(100, 26);
  assert.ok(driver / 200 > wedge / 100);
  assert.ok(driver > 200 && driver < 235);
});

test('completeShot fills estimates and flags them', () => {
  const s = completeShot({ club: '7i', ball: 55, launch: 17, carry: 150, offline: 4 });
  assert.ok(s.est.swing && s.est.spin && s.est.total);
  assert.ok(Math.abs(s.smash - 1.32) < 0.001);
  assert.ok(s.total > 150);
});

test('typed swing speed gives a measured smash factor', () => {
  const s = completeShot({ club: 'Driver', ball: 70, swing: 47.5, spin: 2500, total: 260, launch: 13, carry: 240, offline: 0 });
  assert.equal(s.est.swing, undefined);
  assert.ok(Math.abs(s.smash - 70 / 47.5) < 1e-9);
  assert.equal(s.total, 260);
});

test('session stats', () => {
  const st = sessionStats([{ carry: 100, ball: 40, launch: 20, offline: -4 }, { carry: 120, ball: 44, launch: 22, offline: 4 }]);
  assert.equal(st.n, 2); assert.equal(st.carry, 110); assert.equal(st.best, 120); assert.equal(st.offlineSd, 4);
  assert.equal(sessionStats([]), null);
});
