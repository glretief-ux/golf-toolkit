import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../src/core.js';
import { parseOverpass } from '../src/osm.js';

test('score differential', () => {
  assert.equal(g.scoreDifferential({ adjustedGross: 90, courseRating: 71.2, slope: 128 }), 16.6);
});

test('handicap index from 20 scores uses best 8', () => {
  const d = Array.from({ length: 20 }, (_, i) => 10 + i); // 10..29
  assert.equal(g.handicapIndex(d), 13.5); // avg of 10..17
  assert.equal(g.handicapIndex([12, 15]), null);
  assert.equal(g.handicapIndex([12, 15, 20]), 10); // lowest 12 - 2.0
});

test('course and playing handicap', () => {
  const ch = g.courseHandicap({ index: 18.4, slope: 130, courseRating: 72.1, par: 72 });
  assert.equal(ch, 21);
  assert.equal(g.playingHandicap(ch), 20);
});

test('strokes per hole', () => {
  const si = Array.from({ length: 18 }, (_, i) => i + 1);
  const s = g.strokesPerHole(20, si);
  assert.equal(s.reduce((a, b) => a + b, 0), 20);
  assert.deepEqual(s.slice(0, 3), [2, 2, 1]);
  const p = g.strokesPerHole(-2, si);
  assert.equal(p.reduce((a, b) => a + b, 0), -2);
  assert.equal(p[17], -1);
});

test('stableford and net double bogey', () => {
  assert.equal(g.stablefordPoints({ gross: 5, par: 4, strokes: 1 }), 2);
  assert.equal(g.stablefordPoints({ gross: 9, par: 4, strokes: 0 }), 0);
  assert.equal(g.adjustedHoleScore({ gross: 9, par: 4, strokes: 1 }), 7);
});

test('round scoring', () => {
  const holes = Array.from({ length: 18 }, (_, i) => ({ par: 4, si: i + 1, gross: 5 }));
  const r = g.scoreRound({ holes, playingHcp: 18 });
  assert.equal(r.gross, 90);
  assert.equal(r.net, 72);
  assert.equal(r.stableford, 36);
});

test('geo distances', () => {
  const a = { lat: 0, lon: 0 }, b = { lat: 0, lon: 0.001 };
  assert.ok(Math.abs(g.haversine(a, b) - 111.2) < 0.5);
  assert.ok(Math.abs(g.bearing(a, b) - 90) < 0.01);
  const c = g.destination(a, 90, 111.2);
  assert.ok(Math.abs(c.lon - 0.001) < 1e-5);
});

test('green front / centre / back', () => {
  const player = { lat: 0, lon: 0 };
  const m = 1 / 111195; // degrees per metre
  const poly = [
    { lat: 100 * m, lon: -10 * m }, { lat: 100 * m, lon: 10 * m },
    { lat: 130 * m, lon: 10 * m }, { lat: 130 * m, lon: -10 * m },
  ];
  const d = g.greenDistances(player, poly);
  assert.ok(Math.abs(d.front - 100) < 1.5);
  assert.ok(Math.abs(d.back - 130) < 1.5);
  assert.ok(Math.abs(d.center - 115) < 1.5);
});

test('plays like', () => {
  assert.ok(g.playsLike({ distance: 150, elevationDelta: 10 }) > 155);
  assert.ok(g.playsLike({ distance: 150, windMs: 5, windDir: 'tail' }) < 150);
  assert.ok(g.playsLike({ distance: 150, windMs: 5, windDir: 'head' }) > 150);
});

test('putt read', () => {
  const flat = g.puttRead({ distance: 3, slopeAcross: 0 });
  assert.equal(flat.aimOffsetCm, 0);
  const slope = g.puttRead({ distance: 3, slopeAcross: 2 });
  assert.ok(slope.aimOffsetCm > 3 && slope.aimOffsetCm < 40);
  assert.equal(slope.side, 'left-to-right');
  const up = g.puttRead({ distance: 3, slopeAlong: 3 });
  assert.ok(up.playsLikeDistance > 3);
});

test('dispersion and clubs', () => {
  const d = g.dispersion([{ carry: 150, offline: 2 }, { carry: 155, offline: -3 }, { carry: 145, offline: 4 }]);
  assert.equal(d.meanCarry, 150);
  const bag = g.bagFromShots({ '7i': [140, 150], '9i': [120] });
  assert.equal(bag[0].club, '7i');
  assert.equal(g.recommendClub(125, bag).club, '9i');
  const plan = g.layupPlan({ remaining: 400, approach: 100, bag });
  assert.equal(plan.club.club, '7i');
});

test('overpass parsing assigns green to hole', () => {
  const m = 1 / 111195;
  const json = { elements: [
    { type: 'way', tags: { golf: 'hole', ref: '1', par: '4', handicap: '7' }, geometry: [{ lat: 0, lon: 0 }, { lat: 300 * m, lon: 0 }] },
    { type: 'way', tags: { golf: 'green' }, geometry: [{ lat: 295 * m, lon: -10 * m }, { lat: 295 * m, lon: 10 * m }, { lat: 310 * m, lon: 10 * m }, { lat: 310 * m, lon: -10 * m }] },
    { type: 'way', tags: { golf: 'bunker' }, geometry: [{ lat: 290 * m, lon: 15 * m }, { lat: 292 * m, lon: 18 * m }, { lat: 288 * m, lon: 18 * m }] },
  ] };
  const c = parseOverpass(json);
  assert.equal(c.holes[0].par, 4);
  assert.equal(c.holes[0].si, 7);
  assert.ok(c.holes[0].green);
  assert.equal(c.hazards.length, 1);
});

test('roundStats and focusAreas', async () => {
  const { roundStats, focusAreas } = await import('../src/core.js');
  const h = (par, gross, putts, fir, gir) => ({ par, gross, putts, fir, gir });
  const rounds = [{ holes: [h(4, 5, 2, true, false), h(3, 3, 2, null, true), h(5, 8, 3, false, false), h(4, 4, 1, true, true)] }, { diff: 10 }];
  const s = roundStats(rounds);
  assert.equal(s.rounds, 1); assert.equal(s.holes, 4);
  assert.equal(s.avgGross, 20); assert.equal(s.avgToPar, 4);
  assert.equal(s.firPct, 200 / 3); assert.equal(s.girPct, 50);
  assert.equal(s.putts, 8); assert.equal(s.puttsPerGir, 1.5);
  assert.equal(s.dist.par, 2); assert.equal(s.dist.double, 1);
  assert.equal(s.scrambling, 0);
  assert.ok(focusAreas(s).length >= 1);
  assert.equal(roundStats([]).rounds, 0);
});

test('blank fairways and greens count as misses once any are marked', async () => {
  const { roundStats } = await import('../src/core.js');
  const h = (par, gross, gir) => ({ par, gross, putts: 2, fir: null, gir });
  const s = roundStats([{ holes: [h(4, 4, true), h(4, 5, null), h(3, 3, null), h(5, 5, true)] }]);
  assert.equal(s.girPct, 50);
  assert.equal(roundStats([{ holes: [h(4, 4, null)] }]).girPct, null);
});
