import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../watch/logic.js';
import { loadCourses, openCourse, findCourses, fillHoles } from '../src/courses.js';
import { haversine, centroid, destination } from '../src/core.js';
import { readLink, fullBag, cleanState } from '../src/watch.js';

const get = async (u) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(`../${u}`, import.meta.url), 'utf8')) });
const all = await loadCourses(get);
const load = async (q) => { const e = findCourses(all, q)[0], c = await openCourse(e, get); c.name = e.name; return [e, c]; };
const along = (line, f) => { const i = Math.min(line.length - 2, Math.floor(f * (line.length - 1))), t = f * (line.length - 1) - i, a = line[i], b = line[i + 1]; return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }; };
const say = (r) => r;

test('positions are read with a dot or a comma', () => {
  assert.equal(L.readNumber('-33,996'), -33.996); assert.equal(L.readNumber('25.67'), 25.67); assert.equal(L.readNumber('\u221233,9'), -33.9);
  assert.equal(L.readNumber('LAT'), null); assert.equal(L.readNumber('12 Marine Drive'), null); assert.equal(L.readNumber(null), null);
});

test('a full round at Humewood follows the right hole all the way', async () => {
  const [entry, course] = await load('humewood'); const st = { ...L.newState(), bag: fullBag([]) }; let now = 1e12;
  for (const h of course.holes) {
    for (const f of [0.02, 0.5, 0.85]) {
      now += 4 * 60000; const p = destination(along(h.line, f), 90, 12); L.startRound(st, entry, now);
      const s = say(L.sayDistance(st, course, p)); assert.ok(s.startsWith(`Hole ${h.ref}, par ${h.par}.`), `${h.ref} at ${f}: ${s}`);
    }
    now += 60000; const s = L.sayScore(st, course, h.green ? centroid(h.green) : h.line.at(-1), h.par + 1);
    assert.ok(s.startsWith(`Hole ${h.ref}: ${h.par + 1}, bogey.`), s);
  }
  assert.equal(Object.keys(st.round.scores).length, 18);
  assert.equal(st.hole, 1);
});
test('the right hole is found without entering any scores, on every fully mapped course', async () => {
  let ok = 0, n = 0;
  for (const e of all.filter((x) => x.holes === 18 && x.greens >= 18)) {
    const c = await openCourse(e, get); c.name = e.name; const st = L.newState();
    if (new Set(c.holes.map((h) => h.ref)).size !== 18) continue;
    for (const h of c.holes) for (const f of [0.02, 0.35, 0.65, 0.95]) { const p = along(h.line, f), got = L.pickHole(st, c, p); st.hole = got.ref; n++; if (got === h) ok++; }
  }
  assert.ok(n > 1500 && ok / n > 0.97, `${ok}/${n}`);
});
test('shots are measured from ball to ball, and the walk to the next tee is not a shot', async () => {
  const [entry, course] = await load('humewood'); const st = { ...L.newState(), bag: fullBag([]) }; const h = course.holes[0]; let now = 1e12;
  L.startRound(st, entry, now); const tee = h.line[0], ball = along(h.line, 0.6);
  assert.match(L.sayShot(st, course, tee, now), /^Ball marked\. \d+ to go\. Driver\.$/);
  const s = L.sayShot(st, course, ball, now + 3e5); assert.match(s, /^\d+ metres with Driver\. \d+ to go\./);
  assert.ok(Math.abs(st.shots[0].carry - haversine(tee, ball)) < 0.1);
  L.sayScore(st, course, centroid(h.green), 4);
  assert.match(L.sayShot(st, course, course.holes[1].line[0], now + 6e5), /^Ball marked\./); assert.equal(st.shots.length, 1);
});
test('a score can be corrected on the green, and silly scores are refused', async () => {
  const [entry, course] = await load('humewood'); const st = L.newState(); L.startRound(st, entry, 1e12); const g = centroid(course.holes[4].green);
  assert.match(L.sayDistance(st, course, g), /^Hole 5, par 4\. You are on the green, \d+ metres from the middle\.$/); L.sayScore(st, course, g, 6); assert.match(L.sayScore(st, course, g, 5), /^Hole 5: 5, bogey, corrected\. Total 5, 1 over after 1\./);
  assert.match(L.sayScore(st, course, g, 0), /1 to 20/); assert.match(L.sayScore(st, course, g, null), /1 to 20/); assert.deepEqual(st.round.scores, { 5: 5 });
});
test('an unmapped course learns its greens from the scores', () => {
  const course = fillHoles({ name: 'Test', holes: [], greens: [], tees: [], hazards: [] }, 9), entry = { id: 't', name: 'Test' }, st = L.newState(), at = { lat: -31, lon: 22 }; let now = 1e12;
  const greens = course.holes.map((_, i) => destination(at, i * 40, 200 + i * 60));
  L.startRound(st, entry, now); assert.match(L.sayDistance(st, course, at), /^Hole 1\. Green not known yet/);
  greens.forEach((g, i) => { now += 6e5; L.startRound(st, entry, now); assert.match(L.sayScore(st, course, g, 5), new RegExp(`^Hole ${i + 1}: 5\\. Green remembered`)); });
  now += 864e5; L.startRound(st, entry, now); assert.equal(st.rounds.length, 1); assert.deepEqual(st.round.scores, {});
  assert.match(L.sayDistance(st, course, at), /^Hole 1\. 200 metres to the green\.$/);
  L.sayScore(st, course, greens[0], 4); assert.match(L.sayDistance(st, course, greens[0]), /^Hole 2\./);
});
test('watch links and server answers are checked', () => {
  assert.deepEqual(readLink('golf-watch.me.workers.dev'), { url: 'https://golf-watch.me.workers.dev', key: null });
  assert.equal(readLink('https://a.workers.dev/w/abcdefghjkmnpqrstuvwxyz2/go?lat=LAT').key, 'abcdefghjkmnpqrstuvwxyz2');
  assert.equal(readLink('http://evil.example'), null); assert.equal(readLink('hello'), null);
  const s = cleanState({ shots: [{ id: 'w1', club: '<b>', carry: 100 }, { id: 'w2', club: '7i', carry: 130, t: 5 }], round: { id: 'x', name: 'A', scores: { 1: 4, 2: 'x', '<': 3 } }, greens: { a: { lat: 1, lon: 2 }, b: { lat: 'x' } } });
  assert.equal(s.shots.length, 1); assert.deepEqual(s.rounds[0].scores, { 1: 4 }); assert.deepEqual(Object.keys(s.greens), ['a']);
  assert.equal(fullBag([{ club: '7i', carry: 150 }]).find((c) => c.club === '7i').carry, 150); assert.equal(fullBag([]).length, 13);
});
