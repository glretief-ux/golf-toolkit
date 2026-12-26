// Free course data from OpenStreetMap (Nominatim + Overpass). Data is ODbL, credit OpenStreetMap contributors.
import { centroid, haversine, pointInPolygon } from './core.js?v=27';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const OSM_API = 'https://api.openstreetmap.org/api/0.6/map.json';
const REGION = 'https://ovp.dresel.systems/';
const WORLD = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

// The regional servers each hold one continent. A wrong guess near a border only costs a moment: the next server is tried.
export function regionServer({ lat, lon }) {
  let r = 'api-as';
  if (lon < -25) r = lat < 7 || (lat < 13 && lon > -82 && lon < -59) ? 'api-sa' : lat < 24 && lon > -93 ? 'api-ca' : 'api-na';
  else if (lon < 52 && lat < 36) r = lon > 34.5 && lat > 12.5 ? 'api-as' : 'api-af';
  else if (lon < 45) r = 'api';
  else if (lon > 110 && lat < -10) r = 'api-oc';
  return `${REGION}${r}/interpreter`;
}

// The free map servers are often busy or down. Start with the first, and bring in the next one when it fails or takes
// longer than `wait`. The first usable answer wins. An empty answer only counts when no server knows better.
export async function firstGood(tries, { wait = 5000, limit = 25000 } = {}) {
  const ctl = new AbortController(), errors = [];
  let empty = null;
  return new Promise((resolve, reject) => {
    let next = 0, open = 0, done = false, timer = null;
    const finish = (fn, v) => { done = true; clearTimeout(timer); ctl.abort(); fn(v); };
    const start = () => {
      clearTimeout(timer);
      if (done) return;
      if (next >= tries.length) {
        if (!open) { if (empty) finish(resolve, empty); else finish(reject, new Error(errors.join('; ') || 'no server')); }
        return;
      }
      const run = tries[next++]; open++;
      let slow;
      Promise.race([run(ctl.signal), new Promise((_, no) => { slow = setTimeout(() => no(new Error('timeout')), limit); })])
        .then((v) => { clearTimeout(slow); open--; if (done) return; if (v.holes.length) finish(resolve, v); else { empty = empty || v; start(); } },
          (e) => { clearTimeout(slow); open--; if (done) return; errors.push(e.message); start(); });
      if (next < tries.length) timer = setTimeout(start, wait);
    };
    start();
  });
}

export async function searchCourses(query, fetchImpl = fetch) {
  const url = `${NOMINATIM}?q=${encodeURIComponent(query + ' golf')}&format=json&limit=10&extratags=1`;
  const r = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Course search failed: ' + r.status);
  const rows = await r.json();
  return rows
    .filter((x) => /golf/i.test(`${x.type} ${x.class} ${x.display_name}`) || x.extratags?.leisure === 'golf_course')
    .map((x) => ({ name: x.display_name.split(',')[0], place: x.display_name, lat: +x.lat, lon: +x.lon, box: courseBox(x.boundingbox) }));
}

// Nominatim gives [south, north, west, east]. Only an outline the size of a golf course is useful.
export function courseBox(bb) {
  const [s, n, w, e] = (bb || []).map(Number);
  if (![s, n, w, e].every(Number.isFinite)) return null;
  const tall = n - s, wide = (e - w) * Math.cos((s * Math.PI) / 180);
  if (tall < 0.002 || wide < 0.002 || tall > 0.05 || wide > 0.05) return null;
  return [s - 0.0005, w - 0.0005, n + 0.0005, e + 0.0005];
}

export async function fetchCourseFeatures({ lat, lon, box = null, radius = 1800 }, fetchImpl = fetch, timing) {
  const area = box ? box.map((v) => v.toFixed(5)).join(',') : `around:${radius},${lat},${lon}`;
  const q = `[out:json][timeout:25];way["golf"](${area});out tags geom;`;
  const overpass = (url) => async (signal) => {
    const r = await fetchImpl(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal });
    if (!r.ok) throw new Error('busy ' + r.status);
    const j = await r.json();
    if (/error/i.test(j.remark || '')) throw new Error('server error'); // a timeout comes back as a normal, empty answer
    return parseOverpass(j);
  };
  // Last resort: OpenStreetMap's own server. It returns everything in the area, so keep the area small.
  const direct = async (signal) => {
    const dLat = 0.012, dLon = dLat / Math.cos((lat * Math.PI) / 180);
    const [s, w, n, e] = box || [lat - dLat, lon - dLon, lat + dLat, lon + dLon];
    const r = await fetchImpl(`${OSM_API}?bbox=${[w, s, e, n].map((v) => v.toFixed(5)).join(',')}`, { signal });
    if (!r.ok) throw new Error('busy ' + r.status);
    return parseOverpass(withGeometry(await r.json()));
  };
  return firstGood([overpass(regionServer({ lat, lon })), ...WORLD.map(overpass), direct], timing);
}

// OpenStreetMap's own format lists points separately. Put them back into each golf shape.
export function withGeometry(json) {
  const at = new Map((json.elements || []).filter((e) => e.type === 'node').map((e) => [e.id, { lat: e.lat, lon: e.lon }]));
  return { elements: (json.elements || []).filter((e) => e.type === 'way' && e.tags?.golf).map((e) => ({ tags: e.tags, geometry: (e.nodes || []).map((id) => at.get(id)).filter(Boolean) })) };
}

const toPts = (geom) => (geom || []).map((g) => ({ lat: g.lat, lon: g.lon }));

// Turn raw Overpass output into holes with their green, tees and hazards.
export function parseOverpass(json) {
  const holes = [], greens = [], tees = [], hazards = [];
  for (const e of json.elements || []) {
    const t = e.tags || {};
    const pts = toPts(e.geometry);
    if (!pts.length) continue;
    switch (t.golf) {
      case 'hole':
        holes.push({ ref: parseInt(t.ref, 10) || null, par: parseInt(t.par, 10) || null, si: parseInt(t.handicap, 10) || null, line: pts, name: t.name || null });
        break;
      case 'green': greens.push(pts); break;
      case 'tee': tees.push({ polygon: pts, ref: parseInt(t.ref, 10) || null }); break;
      case 'bunker': hazards.push({ type: 'bunker', polygon: pts }); break;
      case 'water_hazard': case 'lateral_water_hazard': hazards.push({ type: 'water', polygon: pts }); break;
      default: break;
    }
  }
  holes.sort((a, b) => (a.ref ?? 99) - (b.ref ?? 99));
  for (const h of holes) {
    const end = h.line[h.line.length - 1];
    let best = null, bd = Infinity;
    for (const g of greens) {
      const d = haversine(end, centroid(g));
      if (d < bd) { bd = d; best = g; }
    }
    h.green = bd < 80 ? best : null;
    h.tee = h.line[0];
    h.length = h.line.reduce((s, p, i) => (i ? s + haversine(h.line[i - 1], p) : 0), 0);
  }
  return { holes, greens, tees, hazards };
}

// Metres from a point to a hole's line (tee to green), measured to the whole line and not only its corners.
export function toHoleLine(pos, line) {
  if (!line.length) return Infinity;
  const kx = 111320 * Math.cos((pos.lat * Math.PI) / 180), ky = 110950;
  const P = line.map((p) => [(p.lon - pos.lon) * kx, (p.lat - pos.lat) * ky]);
  let best = Math.hypot(...P[0]);
  for (let i = 1; i < P.length; i++) {
    const [ax, ay] = P[i - 1], dx = P[i][0] - ax, dy = P[i][1] - ay, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

// Which hole is the player on? The hole whose line is closest.
export function nearestHole(course, pos) {
  let best = null, bd = Infinity;
  for (const h of course.holes) { const d = toHoleLine(pos, h.line); if (d < bd) { bd = d; best = h; } }
  return best;
}

// Measured to the whole hole line, so a bunker halfway down a straight hole counts too.
export function hazardsNear(course, hole, radius = 50) {
  if (!hole.green && !hole.line.length) return [];
  const end = hole.green ? centroid(hole.green) : hole.line[hole.line.length - 1];
  return course.hazards.filter((h) => {
    const c = centroid(h.polygon);
    return toHoleLine(c, hole.line) < radius || haversine(end, c) < radius;
  });
}

export { pointInPolygon };
