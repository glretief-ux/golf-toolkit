// Builds data/za/ (all South African golf courses) from an OpenStreetMap extract. Run by .github/workflows/courses.yml.
// Input: courses.geojsonseq made by osmium. Data © OpenStreetMap contributors, ODbL.
import { createReadStream, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const feats = { course: [], club: [], golf: [], water: [], place: [], prov: [] };
const rl = createInterface({ input: createReadStream(process.argv[2]) });
for await (const raw of rl) {
  const line = raw.replace(/^\x1e/, '').trim(); if (!line) continue;
  const f = JSON.parse(line), t = f.properties, g = f.geometry; if (!g) continue;
  const o = { id: f.id, t, g };
  const area = g.type === 'Polygon' || g.type === 'MultiPolygon';
  if (t.leisure === 'golf_course' && (area || g.type === 'Point')) feats.course.push(o);
  else if (t.golf && t.leisure !== 'golf_course' && ((t.golf === 'hole' && g.type === 'LineString') || (t.golf !== 'hole' && area))) feats.golf.push(o);
  else if ((t.club === 'golf' || t.sport === 'golf') && t.name && (area || g.type === 'Point')) feats.club.push(o);
  else if (t.natural === 'water' && area) feats.water.push(o);
  else if (t.place && t.name && g.type === 'Point') feats.place.push(o);
  else if (t.admin_level === '4' && t.name && area) feats.prov.push(o);
}

const rings = (g) => (g.type === 'Point' ? [[g.coordinates]] : g.type === 'LineString' ? [g.coordinates] : g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map((p) => p[0]));
const box = (g) => { let b = [180, 90, -180, -90]; for (const r of rings(g)) for (const [x, y] of r) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; return b; };
const mid = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const km = (a, b) => Math.hypot((a[0] - b[0]) * 111.3 * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * 110.9);
const inRing = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const inside = (p, o) => o.g.type !== 'Point' && p[0] >= o.b[0] && p[0] <= o.b[2] && p[1] >= o.b[1] && p[1] <= o.b[3] && rings(o.g).some((r) => inRing(p, r));
const edge = (p, o) => Math.min(...rings(o.g).flatMap((r) => r.map((q) => km(p, q))));
for (const k of Object.keys(feats)) for (const o of feats[k]) { o.b = box(o.g); o.c = mid(o.b); }

const NOT = /mini|putt|adventure golf|driving range|virtual|simulator|indoor|academy|shop|store|disc golf|frisbee/i;
let courses = feats.course.filter((o) => !NOT.test(o.t.name || '') && !/disc_golf|miniature/.test(o.t.sport || ''));
// the same course drawn twice (a point next to an outline, or an outline inside another with the same name)
const key = (n) => (n || '').toLowerCase().replace(/\b(the|golf|course|club|country|estate|and|&)\b|[^a-z0-9]/g, '');
courses.sort((a, b) => (b.b[2] - b.b[0]) * (b.b[3] - b.b[1]) - (a.b[2] - a.b[0]) * (a.b[3] - a.b[1]));
const kept = [];
for (const o of courses) {
  const twin = kept.find((q) => (o.g.type === 'Point' || !o.t.name || (key(o.t.name) && key(o.t.name) === key(q.t.name))) && (inside(o.c, q) || (key(o.t.name) && key(o.t.name) === key(q.t.name) && km(o.c, q.c) < 1.5)));
  if (twin) { if (!twin.t.name && o.t.name) twin.t.name = o.t.name; } else kept.push(o);
}
// clubs that exist on the map only as a name or a building
let clubsAdded = 0;
for (const o of feats.club) {
  if (NOT.test(o.t.name) || o.t.shop || o.t.golf === 'driving_range') continue;
  const near = kept.find((q) => inside(o.c, q) || km(o.c, q.c) < 1.2 || (q.g.type !== 'Point' && edge(o.c, q) < 0.3));
  if (near) { if (!near.t.name) near.t.name = o.t.name; continue; }
  if (/golf|country club/i.test(o.t.name)) { kept.push(o); clubsAdded++; }
}
kept.forEach((o) => { o.parts = []; });
let orphanHoles = 0;
for (const f of feats.golf) {
  const pts = rings(f.g)[0], p = f.t.golf === 'hole' ? pts[Math.floor(pts.length / 2)] : f.c;
  let home = kept.filter((o) => inside(p, o)).pop();
  if (!home) { const near = kept.map((o) => [o.g.type === 'Point' ? km(p, o.c) - 0.7 : edge(p, o), o]).sort((a, b) => a[0] - b[0])[0]; if (near && near[0] < 0.25) home = near[1]; }
  if (home) home.parts.push(f); else if (f.t.golf === 'hole') orphanHoles++;
}
for (const w of feats.water) { const home = kept.find((o) => inside(w.c, o)); if (home) home.parts.push({ ...w, t: { golf: 'water_hazard' } }); }

const KIND = { hole: 'h', green: 'g', tee: 't', bunker: 'b', water_hazard: 'w', lateral_water_hazard: 'w' };
const pack = (ring) => { let px = 0, py = 0; const out = []; for (const [x, y] of ring) { const X = Math.round(x * 1e6), Y = Math.round(y * 1e6); out.push(Y - py, X - px); px = X; py = Y; } return out; };
rmSync('data/za', { recursive: true, force: true }); mkdirSync('data/za', { recursive: true });
const PLACES = feats.place.filter((p) => /^(city|town|village|suburb|hamlet)$/.test(p.t.place));
const weight = { city: 0.35, town: 0.4, suburb: 0.9, village: 0.9, hamlet: 1.6 };
const index = [];
for (const o of kept) {
  const prov = feats.prov.find((p) => inside(o.c, p));
  if (!prov) continue; // Lesotho, Eswatini and other neighbours in the extract
  const near = PLACES.map((p) => [km(o.c, p.c) * weight[p.t.place], p]).sort((a, b) => a[0] - b[0])[0]?.[1];
  const town = o.t['addr:city'] || near?.t['name:en'] || near?.t.name || '';
  const seen = new Set();
  const parts = o.parts.filter((f) => KIND[f.t.golf] && !seen.has(f.id) && seen.add(f.id)).map((f) => {
    const a = [KIND[f.t.golf], pack(rings(f.g)[0])];
    if (f.t.golf === 'hole') a.push(parseInt(f.t.ref, 10) || 0, parseInt(f.t.par, 10) || 0, parseInt(f.t.handicap, 10) || 0);
    return a;
  });
  const holes = parts.filter((p) => p[0] === 'h').length, greens = parts.filter((p) => p[0] === 'g').length;
  const id = String(o.id).replace(/\W/g, '');
  const name = o.t['name:en'] || o.t.name || `Golf course near ${town}`;
  const e = { id, name, town, prov: prov.t['name:en'] || prov.t.name, lat: +o.c[1].toFixed(5), lon: +o.c[0].toFixed(5), holes, greens };
  if (o.t.alt_name || o.t.old_name) e.alt = [o.t.alt_name, o.t.old_name].filter(Boolean).join(' ');
  if (+o.t.holes) e.of = +o.t.holes;
  if (!o.t.name) e.unnamed = 1;
  index.push(e);
  if (holes || greens) writeFileSync(`data/za/${id}.json`, JSON.stringify(parts));
}
index.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync('data/za/index.json', JSON.stringify({ made: new Date().toISOString().slice(0, 10), source: '© OpenStreetMap contributors, ODbL', courses: index }));
const by = {}; index.forEach((e) => { (by[e.prov] ||= [0, 0])[0]++; if (e.holes >= 9) by[e.prov][1]++; });
console.log(JSON.stringify({ courses: index.length, full9plus: index.filter((e) => e.holes >= 9).length, some: index.filter((e) => e.holes && e.holes < 9).length, greensOnly: index.filter((e) => !e.holes && e.greens).length, unnamed: index.filter((e) => e.unnamed).length, clubsAdded, orphanHoles, by }, null, 1));
if (index.length < 200) { console.error('Too few courses: something went wrong, nothing is published.'); process.exit(1); }
