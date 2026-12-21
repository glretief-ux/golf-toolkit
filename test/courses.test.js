import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { findCourses, nearCourses, openCourse, fillHoles, courseNote, loadCourses } from '../src/courses.js';
import { nearestHole, hazardsNear } from '../src/osm.js';

const file = (u) => new URL(`../${u}`, import.meta.url);
const get = async (u) => ({ ok: existsSync(file(u)), json: async () => JSON.parse(readFileSync(file(u), 'utf8')) });
const all = await loadCourses(get);

test('the built-in list covers every province and every map file opens', async () => {
  assert.ok(all.length > 450, `${all.length}`);
  assert.equal(new Set(all.map((c) => c.prov)).size, 9);
  assert.equal(new Set(all.map((c) => c.id)).size, all.length);
  for (const c of all) {
    assert.ok(c.lat > -35 && c.lat < -22 && c.lon > 16 && c.lon < 33, c.name);
    const m = await openCourse(c, get);
    assert.ok(m.holes.length >= 1, c.name);
  }
});
test('every club on the affiliated list can be found by name', () => {
  const lost = JSON.parse(readFileSync(file('scripts/za-clubs.json'), 'utf8')).filter((c) => !findCourses(all, c.name).length).map((c) => c.name);
  // small private courses that are not on OpenStreetMap and whose town is not known
  const known = ['Sandonia', 'SAPS Training Centre', 'Sesambos', 'Kruger Lodge', 'Sandy Lane', 'Arendskraal', 'Xamarin', 'Bosch Hoek'];
  assert.deepEqual(lost.filter((n) => !known.includes(n)), []);
});
test('search by name, town and accents, and courses nearby', () => {
  assert.match(findCourses(all, 'humewood')[0].name, /Humewood/);
  assert.match(findCourses(all, 'Durban Country Club')[0].name, /Durban Country Club/);
  assert.ok(findCourses(all, 'knysna').length);
  assert.equal(findCourses(all, 'golf club').length, 0);
  assert.match(nearCourses(all, { lat: -33.996, lon: 25.675 })[0].name, /Humewood/);
});
test('Humewood opens with 18 playable holes', async () => {
  const m = await openCourse(findCourses(all, 'humewood')[0], get);
  assert.equal(m.holes.length, 18); assert.ok(m.holes.every((h) => h.par && (h.green || h.line.length)));
});
test('courses without a map get holes to mark, and nothing trips over them', () => {
  const c = fillHoles({ holes: [], greens: [], tees: [], hazards: [{ type: 'bunker', polygon: [{ lat: 0, lon: 0 }] }] }, 9);
  assert.equal(c.holes.length, 9);
  assert.equal(nearestHole(c, { lat: 0, lon: 0 }), null); assert.deepEqual(hazardsNear(c, c.holes[0]), []);
  assert.equal(courseNote({ holes: 0 }), 'No hole map yet, mark the greens');
});
