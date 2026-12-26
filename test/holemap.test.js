import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { holeView, pointFromGreen, saXY, saLatLon, awayFrom } from '../src/holemap.js';
import { hazardsNear } from '../src/osm.js';
import { unpackCourse } from '../src/courses.js';
import { centroid, haversine, hazardCarries } from '../src/core.js';

const at = (f) => JSON.parse(readFileSync(new URL(`../data/za/${f}.json`, import.meta.url), 'utf8'));
const humewood = unpackCourse(at('a8613146'));

test('every hole fits the picture with the tee below the green, and a tap maps back to the same spot', () => {
  for (const [w, h] of [[416, 560], [640, 632], [350, 400]]) for (const hole of humewood.holes) {
    const v = holeView(humewood, hole, w, h);
    const inside = [...hole.line, ...(hole.green || [])].map(v.to);
    assert.ok(inside.every(([x, y]) => x >= 0 && y >= 0 && x <= w && y <= h), `hole ${hole.ref} at ${w}x${h}`);
    assert.ok(v.to(v.tee)[1] > v.to(v.end)[1]);
    for (const p of hole.line) assert.ok(haversine(p, v.back(...v.to(p))) < 0.5);
  }
});
test('the picture is to scale', () => {
  const hole = humewood.holes[0], v = holeView(humewood, hole, 600, 600), a = v.to(v.tee), b = v.to(v.end);
  assert.ok(Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1]) / v.s - haversine(v.tee, v.end)) < 2);
});
test('distance marks sit at the right distance from the green', () => {
  for (const hole of humewood.holes) { const c = hole.green ? centroid(hole.green) : hole.line.at(-1), p = pointFromGreen(hole.line, c, 100); if (p) assert.ok(Math.abs(haversine(p, c) - 100) < 1); }
  assert.ok(pointFromGreen(humewood.holes[0].line, centroid(humewood.holes[0].green), 150));
});
test('a bunker halfway down a straight hole is listed', () => {
  const hole = { line: [{ lat: 0, lon: 0 }, { lat: 0.003, lon: 0 }], green: null }, near = { polygon: [{ lat: 0.0015, lon: 0.0002 }] }, far = { polygon: [{ lat: 0.0015, lon: 0.001 }] };
  assert.deepEqual(hazardsNear({ hazards: [near, far] }, hole), [near]);
});
test('country map converts both ways', () => {
  const p = saLatLon(...saXY(-33.96, 25.6));
  assert.ok(Math.abs(p.lat + 33.96) < 0.01 && Math.abs(p.lon - 25.6) < 0.01);
});
test('distance from a course', () => {
  assert.ok(awayFrom(humewood, humewood.holes[4].line[0]) < 1);
  assert.ok(awayFrom(humewood, { lat: 50.85, lon: 4.35 }) > 9e6);
  assert.equal(awayFrom({ holes: [{ line: [] }] }, { lat: 0, lon: 0 }), 0);
});
test('hazards know their side', () => {
  const box = (lat, lon) => ({ type: 'bunker', polygon: [{ lat, lon }, { lat: lat + 1e-4, lon }, { lat, lon: lon + 1e-4 }] });
  const r = hazardCarries({ lat: 0, lon: 0 }, { lat: 0.003, lon: 0 }, [box(0.001, 0.0005), box(0.002, -0.0005)]);
  assert.deepEqual(r.map((x) => x.side), ['right', 'left']);
});
