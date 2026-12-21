import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchCourseFeatures, regionServer, courseBox, withGeometry, parseOverpass } from '../src/osm.js';

const ok = (body) => ({ ok: true, json: async () => body });
const pt = (lat, lon) => ({ lat, lon });
const hole = { type: 'way', tags: { golf: 'hole', ref: '4', par: '4' }, geometry: [pt(-33.9955, 25.676), pt(-33.9965, 25.678)] };
const at = { lat: -33.996, lon: 25.676 }, fast = { wait: 30, limit: 200 };

test('uses the next server when one is down, broken or silent', async () => {
  const seen = [];
  const c = await fetchCourseFeatures(at, async (url) => {
    seen.push(new URL(url).host);
    if (seen.length === 1) throw new TypeError('Load failed');
    if (seen.length === 2) return { ok: false, status: 504 };
    if (seen.length === 3) return ok({ elements: [], remark: 'runtime error: Query timed out' });
    return ok({ elements: [{ type: 'node', id: 1, ...hole.geometry[0] }, { type: 'node', id: 2, ...hole.geometry[1] }, { type: 'way', tags: hole.tags, nodes: [1, 2] }, { type: 'way', tags: { highway: 'path' }, nodes: [1] }] });
  }, fast);
  assert.deepEqual(seen, ['ovp.dresel.systems', 'overpass-api.de', 'overpass.private.coffee', 'api.openstreetmap.org']);
  assert.equal(c.holes.length, 1); assert.equal(c.holes[0].ref, 4); assert.ok(c.holes[0].length > 150);
});
test('a silent server does not hold everything up', async () => {
  let n = 0; const t = Date.now();
  const c = await fetchCourseFeatures(at, () => (n++ ? Promise.resolve(ok({ elements: [hole] })) : new Promise(() => {})), fast);
  assert.equal(c.holes.length, 1); assert.ok(Date.now() - t < 150);
});
test('says so when nothing answers, and reports an unmapped course as empty', async () => {
  await assert.rejects(fetchCourseFeatures(at, async () => { throw new TypeError('Load failed'); }, fast));
  let n = 0;
  assert.equal((await fetchCourseFeatures(at, async () => (n++ ? ok({ elements: [] }) : { ok: false, status: 429 }), fast)).holes.length, 0);
});
test('picks the right continent', () => {
  const r = (lat, lon) => regionServer({ lat, lon }).split('/')[3];
  assert.equal(r(-33.99, 25.67), 'api-af'); assert.equal(r(50.8, 4.3), 'api'); assert.equal(r(56.3, -2.8), 'api'); assert.equal(r(33.5, -82), 'api-na');
  assert.equal(r(-34.6, -58.4), 'api-sa'); assert.equal(r(35.6, 139.7), 'api-as'); assert.equal(r(-37.8, 145), 'api-oc'); assert.equal(r(25.2, 55.2), 'api-as');
});
test('only course-sized outlines are used', () => {
  assert.ok(courseBox(['-34.0', '-33.99', '25.67', '25.68']));
  assert.equal(courseBox(['-33.9901', '-33.99', '25.67', '25.6701']), null); assert.equal(courseBox(undefined), null);
  assert.equal(parseOverpass(withGeometry({})).holes.length, 0);
});
