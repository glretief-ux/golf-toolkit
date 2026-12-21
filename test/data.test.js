import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { cleanShot, cleanBackup } from '../src/backup.js';
import { ballLook, findRestingBall } from '../src/tracker.js';
import { scoreRound, playingHandicap, courseHandicapExact, courseHandicap } from '../src/core.js';

const shot = { club: '7i', t: 1, ball: 50, launch: 17, carry: 140, dir: 1, offline: 2, apex: 25, est: { spin: true } };

test('a shot from another device cannot carry markup or odd values', () => {
  assert.equal(cleanShot({ ...shot, club: '<img src=x onerror=alert(1)>' }), null);
  assert.equal(cleanShot({ ...shot, ball: '50' }), null);
  assert.equal(cleanShot({ ...shot, carry: Infinity }), null);
  assert.equal(cleanShot(null), null);
  const ok = cleanShot({ ...shot, id: '"><b>', extra: 'x', src: '<i>' });
  assert.equal(ok.id, undefined); assert.equal(ok.extra, undefined); assert.equal(ok.src, 'typed'); assert.equal(ok.est.spin, true);
});

test('backup restore keeps good data and drops bad data', () => {
  const b = cleanBackup({ units: 'yd', shots: [{ club: 'PW', carry: 90, t: 5 }, { club: 'nope', carry: 1 }], rounds: [{ date: '2026-05-01', course: 'Home', gross: 90, diff: 17.1, holes: [{ par: 4, gross: 5 }] }, { diff: 'x' }], diffs: [12.5, { v: 14, t: 9 }], mon: { shots: [shot, {}] } });
  assert.equal(b.units, 'yd'); assert.equal(b.shots.length, 1); assert.equal(b.rounds.length, 1); assert.equal(b.mon.shots.length, 1);
  assert.deepEqual(b.diffs, [{ v: 12.5, t: 0 }, { v: 14, t: 9 }]);
  assert.throws(() => cleanBackup({ hello: 1 }), /not a Golf Toolkit backup/);
  assert.throws(() => cleanBackup([1]), /not a Golf Toolkit backup/);
});

test('playing handicap is worked out from the unrounded course handicap (USGA rule 6.2a example)', () => {
  // published example: 8.6 index gives 9.5132 and a playing handicap of 8; 10.3 gives 11.3938 and 10
  const tee = { slope: 125, courseRating: 71, par: 71 };
  assert.equal(playingHandicap(courseHandicapExact({ ...tee, index: 8.6 }), 0.85), 8);
  assert.equal(playingHandicap(courseHandicapExact({ ...tee, index: 10.3 }), 0.85), 10);
  assert.equal(courseHandicap({ ...tee, index: 8.6 }), 10);
});

test('net double bogey cap uses the course handicap, points use the playing handicap', () => {
  const holes = Array.from({ length: 18 }, (_, i) => ({ par: 4, si: i + 1, gross: 10 }));
  const r = scoreRound({ holes, playingHcp: 17, courseHcp: 18 });
  assert.equal(r.adjustedGross, 18 * 7);
  assert.equal(r.net, 180 - 17);
});

test('the next ball is found near the old spot, and an empty mat or a shoe is not', () => {
  const W = 640, H = 360, near = { u: 320, v: 223 };
  const pic = (draw) => { const g = new Uint8Array(W * H).fill(80); draw((x, y) => { g[y * W + x] = 235; }); return g; };
  const ballAt = (bx, by) => pic((p) => { for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (x * x + y * y <= 5) p(bx + x, by + y); });
  const look = ballLook(ballAt(320, 223), W, H, near);
  const hit = findRestingBall(ballAt(331, 219), W, H, near, look);
  assert.ok(Math.abs(hit.u - 331) < 1 && Math.abs(hit.v - 219) < 1);
  assert.equal(findRestingBall(pic(() => {}), W, H, near, look), null);
  assert.equal(findRestingBall(pic((p) => { for (let y = 200; y < 250; y++) for (let x = 290; x < 350; x++) p(x, y); }), W, H, near, look), null);
});

test('one version number everywhere, and every file the app loads is saved for offline use', () => {
  const root = new URL('../', import.meta.url), rd = (f) => readFileSync(new URL(f, root), 'utf8');
  const sw = rd('sw.js'), v = sw.match(/golf-toolkit-v(\d+)/)[1];
  const files = ['app.js', ...readdirSync(new URL('src/', root)).map((f) => `src/${f}`)];
  for (const f of ['index.html', ...files]) for (const m of rd(f).matchAll(/\?v=(\d+)/g)) assert.equal(m[1], v, f);
  assert.ok(rd('index.html').includes(`· v${v}</small>`));
  const shell = [...sw.match(/SHELL = \[(.*?)\]/s)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const s of shell) assert.ok(existsSync(new URL(s, root)), s);
  for (const f of files.filter((x) => !/fx\.js|link\.js/.test(x))) {
    assert.ok(shell.includes(f), `${f} missing from the offline list`);
    for (const m of rd(f).matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) assert.match(m[1], /\?v=\d+$/, `${f} loads ${m[1]} without a version`);
  }
});
