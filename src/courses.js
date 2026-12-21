// The built-in list of South African golf courses (data/za, made from OpenStreetMap by scripts/build-courses.mjs).
import { parseOverpass } from './osm.js?v=20';
import { haversine } from './core.js?v=20';

const KIND = { h: 'hole', g: 'green', t: 'tee', b: 'bunker', w: 'water_hazard' };
let listing = null;
export function loadCourses(fetchImpl = fetch) {
  listing ||= fetchImpl('data/za/index.json').then((r) => { if (!r.ok) throw new Error('list'); return r.json(); }).then((j) => j.courses);
  listing.catch(() => { listing = null; });
  return listing;
}

const plain = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Every word must start a word in the name, town or province. Matches in the name come first.
export function findCourses(all, query, max = 40) {
  const words = plain(query).split(' ').filter((w) => w && !['golf', 'club', 'course', 'the', 'and', 'country'].includes(w));
  if (!words.length) return [];
  return all.map((c) => {
    const name = ` ${plain(`${c.name} ${c.maybe || ''} ${c.alt || ''}`)}`, rest = ` ${plain(`${c.town} ${c.prov}`)}`;
    if (!words.every((w) => name.includes(` ${w}`) || rest.includes(` ${w}`))) return null;
    return { c, s: words.filter((w) => name.includes(` ${w}`)).length * 10 + (c.holes >= 9 ? 2 : 0) - (c.approx ? 3 : 0) };
  }).filter(Boolean).sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name)).slice(0, max).map((x) => x.c);
}
export function nearCourses(all, pos, max = 15) {
  return all.map((c) => ({ ...c, dist: haversine(pos, c) })).sort((a, b) => a.dist - b.dist).slice(0, max);
}
export function courseNote(c) {
  const of = Math.max(c.of || 0, c.holes);
  if (c.approx) return 'Not on the map yet, town only';
  if (!c.holes) return 'No hole map yet, mark the greens';
  return c.holes >= 9 ? `${c.holes} holes mapped` : `${c.holes} of ${of > c.holes ? of : 18} holes mapped`;
}

// Points are stored as steps in millionths of a degree.
export function unpackCourse(parts) {
  return parseOverpass({ elements: parts.map(([k, d, ref, par, si]) => {
    let lat = 0, lon = 0; const geometry = [];
    for (let i = 0; i < d.length; i += 2) { lat += d[i]; lon += d[i + 1]; geometry.push({ lat: lat / 1e6, lon: lon / 1e6 }); }
    return { tags: { golf: KIND[k], ref: ref || '', par: par || '', handicap: si || '' }, geometry };
  }) });
}
// Adds the holes that are not on the map, so every course can be played by marking the greens.
export function fillHoles(course, of) {
  const refs = course.holes.map((h) => h.ref);
  if (refs.some((r) => !r || r > 18) || new Set(refs).size !== refs.length) return course;
  const total = of === 9 && !refs.some((r) => r > 9) ? 9 : 18;
  for (let r = 1; r <= total; r++) if (!refs.includes(r)) course.holes.push({ ref: r, par: null, si: null, line: [], name: null, green: null, tee: null, length: null });
  course.holes.sort((a, b) => a.ref - b.ref);
  return course;
}
export async function openCourse(c, fetchImpl = fetch) {
  let parts = [];
  if (c.holes || c.greens) { const r = await fetchImpl(`data/za/${c.id}.json`); if (!r.ok) throw new Error('map'); parts = await r.json(); }
  return fillHoles(unpackCourse(parts), c.of);
}
