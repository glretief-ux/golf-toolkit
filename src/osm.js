// Free course data from OpenStreetMap (Nominatim + Overpass). Data is ODbL, credit OpenStreetMap contributors.
import { centroid, haversine, pointInPolygon } from './core.js?v=15';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const OVERPASS = 'https://overpass-api.de/api/interpreter';

export async function searchCourses(query, fetchImpl = fetch) {
  const url = `${NOMINATIM}?q=${encodeURIComponent(query + ' golf')}&format=json&limit=10&extratags=1`;
  const r = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Course search failed: ' + r.status);
  const rows = await r.json();
  return rows
    .filter((x) => /golf/i.test(`${x.type} ${x.class} ${x.display_name}`) || x.extratags?.leisure === 'golf_course')
    .map((x) => ({ name: x.display_name.split(',')[0], place: x.display_name, lat: +x.lat, lon: +x.lon }));
}

export async function fetchCourseFeatures({ lat, lon, radius = 1800 }, fetchImpl = fetch) {
  const q = `[out:json][timeout:30];(way["golf"](around:${radius},${lat},${lon}););out tags geom;`;
  const r = await fetchImpl(OVERPASS, {
    method: 'POST',
    body: 'data=' + encodeURIComponent(q),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  if (!r.ok) throw new Error('Course map failed: ' + r.status);
  return parseOverpass(await r.json());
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

// Which hole is the player on? Nearest hole centre-line vertex.
export function nearestHole(course, pos) {
  let best = null, bd = Infinity;
  for (const h of course.holes) {
    for (const p of h.line) {
      const d = haversine(pos, p);
      if (d < bd) { bd = d; best = h; }
    }
  }
  return best;
}

export function hazardsNear(course, hole, radius = 60) {
  const end = hole.green ? centroid(hole.green) : hole.line[hole.line.length - 1];
  return course.hazards.filter((h) => {
    const c = centroid(h.polygon);
    return hole.line.some((p) => haversine(p, c) < radius) || haversine(end, c) < radius;
  });
}

export { pointInPolygon };
