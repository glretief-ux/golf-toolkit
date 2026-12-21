// Builds data/za/ (all South African golf courses) from an OpenStreetMap extract. Run by .github/workflows/courses.yml.
// Input: courses.geojsonseq made by osmium. Data © OpenStreetMap contributors, ODbL.
import { createReadStream, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

const NOT = /\bmini|putt|adventure golf|driving range|virtual|simulator|indoor|academy|\bshop|store|disc golf|frisbee|abandoned|disused|closed|golf bar|club ?house|golfvilla|world of golf|golf village|midrange|cozinha|augasta/i;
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
// Some courses are drawn as separate pieces, one per hole. Join pieces that lie next to each other into one course.
const sizeKm2 = (o) => (o.g.type === 'Point' ? 0 : (o.b[2] - o.b[0]) * 94 * (o.b[3] - o.b[1]) * 111);
const piece = (o) => o.g.type !== 'Point' && (!o.t.name || /^\d+$/.test(o.t.name)) && sizeKm2(o) < 0.45;
let joined = 0;
for (const o of [...kept].filter(piece)) {
  const host = kept.filter((q) => q !== o && q.g.type !== 'Point' && km(o.c, q.c) < 3)
    .map((q) => [Math.min(edge(o.c, q), ...rings(o.g)[0].filter((_, i, r) => i % Math.ceil(r.length / 12) === 0).map((p) => edge(p, q))), q])
    .filter(([d, q]) => d < (piece(q) ? 0.6 : 0.15)).sort((x, y) => x[0] - y[0])[0]?.[1];
  if (!host) continue;
  const all = [...rings(host.g), ...rings(o.g)];
  host.g = { type: 'MultiPolygon', coordinates: all.map((r) => [r]) }; host.b = box(host.g); host.c = mid(host.b);
  if (/^\d+$/.test(host.t.name || '')) delete host.t.name;
  kept.splice(kept.indexOf(o), 1); joined++;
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
// Names from the published list of affiliated clubs (names only), used to name unnamed courses and to see what is missing.
const clubs = JSON.parse(readFileSync(new URL('./za-clubs.json', import.meta.url), 'utf8'));
const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
const same = (a, b) => a && b && (a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a) || a.endsWith(b) || b.endsWith(a))) || (Math.min(a.length, b.length) >= 7 && lev(a, b) <= 1));
kept.forEach((o) => { o.prov = feats.prov.find((p) => inside(o.c, p)); });
const provName = (o) => (o.prov ? o.prov.t['name:en'] || o.prov.t.name : '');
const placeNames = (p) => [p.t.name, p.t['name:en'], p.t['name:af'], p.t.old_name, p.t.alt_name].filter(Boolean).flatMap((x) => x.split(/[;(]/)).map((x) => x.replace(/\W/g, '').toLowerCase());
const missing = [], named = [];
for (const c of clubs) c.done = null;
for (const strict of [true, false]) for (const c of clubs) {
  if (c.done) continue;
  const names = [c.name, ...(c.also || [])].map(key);
  c.done = kept.find((o) => !o.club && o.t.name && provName(o) === c.prov && names.some((n) => (strict ? n === key(o.t.name) || n === key(o.t.alt_name) : same(n, key(o.t.name)))));
  if (c.done) c.done.club = c;
}
for (const c of clubs) {
  if (c.done) continue;
  const names = [c.name, ...(c.also || []), ...(c.near || [])].map((x) => x.replace(/\W/g, '').toLowerCase());
  const also = new Set([...(c.also || []), ...(c.near || [])].map((x) => x.replace(/\W/g, '').toLowerCase()));
  c.towns = PLACES.filter((p) => { const pn = placeNames(p); return pn.some((n) => names.includes(n)) && (pn.some((n) => also.has(n)) || feats.prov.some((q) => (q.t['name:en'] || q.t.name) === c.prov && inside(p.c, q))); })
    .sort((x, y) => weight[x.t.place] - weight[y.t.place]);
  c.town = c.towns[0];
}
const open = kept.filter((o) => !o.club && !o.t.name && o.prov);
const full = (o) => o.parts.filter((f) => f.t.golf === 'hole').length >= 9;
const pairs = clubs.filter((c) => !c.done && c.town).flatMap((c) => open.map((o) => [Math.min(...c.towns.map((p) => km(o.c, p.c))), c, o])).filter(([d]) => d < 12)
  .sort((x, y) => x[0] - (full(x[2]) ? 2 : 0) - y[0] + (full(y[2]) ? 2 : 0)); // a fully mapped course is more likely to be the club
for (const [d, c, o] of pairs) {
  if (c.done || o.club) continue;
  // sure when it is close to the town, or when it is the only candidate for the only club there
  const alone = pairs.filter((q) => q[1] === c).length === 1 && pairs.filter((q) => q[2] === o).length === 1;
  c.done = o; o.club = c;
  if ((d < 2.5 && pairs.filter((q) => q[2] === o && q[0] < d + 1).length === 1) || alone) { o.t.name = c.name; o.guess = true; } else o.maybe = c.name;
  named.push(`${o.maybe ? '?' : ''}${c.name} ${d.toFixed(1)}km`);
}
// "West Course" and the like say nothing on their own
const VAGUE = /^((east|west|north|south|blue|red|green|championship)\s*)*(golf )?(course|club)$/i;
for (const o of kept) if (VAGUE.test(o.t.name || '')) {
  const host = o.club ? o : kept.find((q) => q !== o && q.club && km(q.c, o.c) < 2);
  if (host) { o.t.name = /^golf /i.test(o.t.name) || (host === o && !/^blue/i.test(o.t.name)) ? host.club.name : `${host.club.name} (${o.t.name})`; } else o.vague = true;
}
for (const c of clubs) if (!c.done) {
  if (c.town) kept.push({ id: `x${key(c.name)}`, t: { name: c.name }, g: { type: 'Point', coordinates: c.town.c }, c: c.town.c, b: [...c.town.c, ...c.town.c], parts: [], club: c, approx: true, prov: feats.prov.find((p) => (p.t['name:en'] || p.t.name) === c.prov) });
  missing.push(`${c.name} (${c.prov})${c.town ? ' town' : ' NOWHERE'}`);
}
const nice = (n) => (/golf|club|links|estate|course|park|resort|gc\b/i.test(n) ? n : `${n} Golf Club`);
const index = [];
for (const o of kept) {
  const prov = o.prov;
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
  const raw = (o.t['name:en'] || o.t.name || '').replace(/[\u200b-\u200d]/g, '').trim();
  const name = o.guess || o.approx ? nice(raw) : o.vague ? `${raw} near ${town}` : raw.replace('Golg', 'Golf') || `Golf course near ${town}`;
  const e = { id, name, town, prov: prov.t['name:en'] || prov.t.name, lat: +o.c[1].toFixed(5), lon: +o.c[0].toFixed(5), holes, greens };
  if (o.t.alt_name || o.t.old_name) e.alt = [o.t.alt_name, o.t.old_name].filter(Boolean).join(' ');
  const of = o.club?.holes || +o.t.holes; if (of) e.of = of;
  if (o.club && !o.maybe && !name.toLowerCase().includes(o.club.name.toLowerCase())) e.alt = [e.alt, o.club.name].filter(Boolean).join(' ');
  if (o.approx) e.approx = 1; else if (o.club && !o.maybe && o.club.also) e.alt = [e.alt, ...o.club.also].filter(Boolean).join(' ');
  if (o.maybe) e.maybe = o.maybe;
  if (!o.t.name) e.unnamed = 1;
  index.push(e);
  if (holes || greens) writeFileSync(`data/za/${id}.json`, JSON.stringify(parts));
}
index.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync('data/za/index.json', JSON.stringify({ made: new Date().toISOString().slice(0, 10), source: '© OpenStreetMap contributors, ODbL', courses: index }));
const by = {}; index.forEach((e) => { (by[e.prov] ||= [0, 0])[0]++; if (e.holes >= 9) by[e.prov][1]++; });
console.log(JSON.stringify({ courses: index.length, full9plus: index.filter((e) => e.holes >= 9).length, some: index.filter((e) => e.holes && e.holes < 9).length, greensOnly: index.filter((e) => !e.holes && e.greens).length, unnamed: index.filter((e) => e.unnamed).length, clubsAdded, orphanHoles, joined, clubs: clubs.length, onMap: clubs.filter((c) => c.done).length, approx: index.filter((e) => e.approx).length, by }));
console.log('NAMED ' + named.join('; '));
console.log('MISSING ' + missing.join('; '));
console.log('UNNAMED ' + index.filter((e) => e.unnamed).map((e) => `${e.town}[${e.holes}]`).join('; '));
console.log('NOTINLIST ' + kept.filter((o) => !o.club && o.t.name && o.prov).map((o) => o.t.name).join('; '));
if (index.length < 200) { console.error('Too few courses: something went wrong, nothing is published.'); process.exit(1); }
