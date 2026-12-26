// Draws the hole you are playing, and a map of South Africa to pick a course from. Both are plain SVG and work offline.
// With a connection, real aerial photos lie over the drawing. Where a photo is missing the drawing shows through.
import { centroid, haversine, toMetres } from './core.js?v=28';
import { hazardsNear, toHoleLine } from './osm.js?v=28';
import { SA } from './sa-outline.js?v=28';

const KY = 111195, kx = (lat) => KY * Math.cos((lat * Math.PI) / 180);
const n1 = (v) => Math.round(v * 10) / 10;

// Fits a hole in a w x h box with the tee at the bottom and the green at the top.
// `also` holds extra points that must be visible, such as the player.
export function holeView(course, hole, w, h, also = []) {
  const end = hole.green ? centroid(hole.green) : hole.line[hole.line.length - 1];
  const tee = hole.line[0] || end;
  if (!end) return null;
  const k = kx(tee.lat), flat = (p) => [(p.lon - tee.lon) * k, (p.lat - tee.lat) * KY];
  const [ex, ey] = flat(end), len = Math.hypot(ex, ey) || 1, dx = len > 1 ? ex / len : 0, dy = len > 1 ? ey / len : 1;
  const turn = (p) => { const [x, y] = flat(p); return [x * dy - y * dx, x * dx + y * dy]; };
  const pts = [tee, end, ...hole.line, ...(hole.green || []), ...hazardsNear(course, hole, 45).flatMap((z) => z.polygon), ...also].map(turn);
  // Long water can run far away from the hole. It may be cut off, the hole itself may not.
  const own = [tee, end, ...hole.line, ...(hole.green || []), ...also].map(turn);
  const lim = (i, f, pad) => { const a = pts.map((p) => p[i]), b = own.map((p) => p[i]); return f === Math.min ? Math.max(f(...a), f(...b) - pad) : Math.min(f(...a), f(...b) + pad); };
  const x0 = lim(0, Math.min, 45), x1 = lim(0, Math.max, 45), y0 = lim(1, Math.min, 15), y1 = lim(1, Math.max, 25);
  const pad = 30, s = Math.min((w - 2 * pad) / Math.max(x1 - x0, 60), (h - 2 * pad) / Math.max(y1 - y0, 60));
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  return {
    s, end, tee, w, h,
    to: (p) => { const [x, y] = turn(p); return [n1(w / 2 + (x - mx) * s), n1(h / 2 - (y - my) * s)]; },
    back: (X, Y) => {
      const x = (X - w / 2) / s + mx, y = (h / 2 - Y) / s + my, fx = x * dy + y * dx, fy = -x * dx + y * dy;
      return { lat: tee.lat + fy / KY, lon: tee.lon + fx / k };
    },
  };
}

// The point on the hole line that is `dist` metres from the green, searched from the green back to the tee.
export function pointFromGreen(line, green, dist) {
  for (let i = line.length - 1; i > 0; i--) {
    const a = line[i], b = line[i - 1];
    if (haversine(b, green) < dist || haversine(a, green) > dist) continue;
    let lo = 0, hi = 1;
    for (let j = 0; j < 25; j++) { const t = (lo + hi) / 2; if (haversine({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }, green) < dist) lo = t; else hi = t; }
    return { lat: a.lat + (b.lat - a.lat) * lo, lon: a.lon + (b.lon - a.lon) * lo };
  }
  return null;
}

/* ---------- aerial photos ---------- */
// Photos by the South African government mapping agency (CD:NGI), served free by the OpenStreetMap community.
export const PHOTO = { url: (z, x, y) => `https://aerial.openstreetmap.org.za/layer/ngi-aerial/${z}/${x}/${y}.jpg`, box: [-35, 16.3, -22.1, 33.1], min: 15, max: 19 };
export const hasPhoto = (p) => !!p && p.lat > PHOTO.box[0] && p.lon > PHOTO.box[1] && p.lat < PHOTO.box[2] && p.lon < PHOTO.box[3];
export const tileXY = (p, z) => { const s = Math.sin((p.lat * Math.PI) / 180); return [((p.lon + 180) / 360) * 2 ** z, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z]; };
export const tileCorner = (x, y, z) => ({ lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI, lon: (x / 2 ** z) * 360 - 180 });
// The photo squares that cover a view, each with the matrix that turns it so the hole points up.
export function photoTiles(v) {
  const m = 156543.03 * Math.cos((v.tee.lat * Math.PI) / 180), z = Math.max(PHOTO.min, Math.min(PHOTO.max, Math.round(Math.log2(m * v.s * 1.3))));
  const c = [[0, 0], [v.w, 0], [v.w, v.h], [0, v.h]].map(([x, y]) => tileXY(v.back(x, y), z)), xs = c.map((p) => p[0]), ys = c.map((p) => p[1]), out = [];
  for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
    const [o, a, b, d] = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => v.to(tileCorner(x + i, y + j, z))), q = [o, a, b, d];
    if (Math.max(...q.map((p) => p[0])) < 0 || Math.max(...q.map((p) => p[1])) < 0 || Math.min(...q.map((p) => p[0])) > v.w || Math.min(...q.map((p) => p[1])) > v.h) continue;
    const f = (n) => (n / 256).toFixed(5);
    out.push({ x, y, z, at: `matrix(${f(a[0] - o[0])} ${f(a[1] - o[1])} ${f(b[0] - o[0])} ${f(b[1] - o[1])} ${o[0]} ${o[1]})` });
  }
  return out;
}
function layPhotos(g, v, onFail) {
  const list = v ? photoTiles(v) : [], key = list.map((t) => `${t.z}/${t.x}/${t.y}${t.at}`).join();
  if (g.dataset.key === key) return; // walking redraws the numbers every second, the photos stay
  g.dataset.key = key; g.replaceChildren();
  let left = list.length;
  for (const t of list) {
    const i = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    i.setAttribute('width', 257); i.setAttribute('height', 257); i.setAttribute('preserveAspectRatio', 'none'); i.setAttribute('transform', t.at); // 1 extra pixel hides the seams
    i.addEventListener('error', () => { i.remove(); if (!--left && g.dataset.key === key) onFail(); });
    i.setAttribute('href', PHOTO.url(t.z, t.x, t.y)); g.append(i);
  }
}

const tag = (x, y, t, cls, w, h) => { // a label that stays inside the picture
  const wide = t.length * 9.5 + 18, X = Math.max(wide / 2 + 4, Math.min(w - wide / 2 - 4, x)), Y = Math.max(18, Math.min(h - 18, y));
  return `<g class="${cls}"><rect x="${n1(X - wide / 2)}" y="${n1(Y - 14)}" width="${n1(wide)}" height="28" rx="14"/><text x="${n1(X)}" y="${n1(Y + 5.5)}">${t}</text></g>`;
};

// me: the player (or null), from: where distances start, plan: a spot the player tapped, pin: a marked pin.
export function drawHole(svg, { course, hole, me, from, plan, pin, fmt, unit, photo = false, onFail = () => {} }) {
  const w = svg.clientWidth, h = svg.clientHeight;
  if (!w || !h) return null;
  const v = holeView(course, hole, w, h, me ? [me] : []);
  if (!v) return null;
  const P = (p) => v.to(p).join(','), poly = (pts, cls) => `<polygon class="${cls}" points="${pts.map(P).join(' ')}"/>`;
  const seen = (pts) => pts.some((p) => { const [x, y] = v.to(p); return x > -20 && y > -20 && x < w + 20 && y < h + 20; });
  const strip = (l, cls, m) => (l.length > 1 ? `<polyline class="${cls}" stroke-width="${n1(m * v.s)}" points="${l.map(P).join(' ')}"/>` : '');
  const cup = pin || v.end;
  let o = `<rect class="hm-rough" width="${w}" height="${h}"/>`;
  o += course.holes.filter((x) => x !== hole && x.line.length > 1 && seen(x.line)).map((x) => strip(x.line, 'hm-other', 26)).join('');
  o += strip(hole.line, 'hm-edge', 42) + strip(hole.line, 'hm-fair', 32);
  o += course.greens.filter((x) => x !== hole.green && seen(x)).map((x) => poly(x, 'hm-green2')).join('');
  o += (course.tees || []).filter((t) => seen(t.polygon)).map((t) => poly(t.polygon, 'hm-tee')).join('');
  o += course.hazards.filter((z) => seen(z.polygon)).map((z) => poly(z.polygon, z.type === 'water' ? 'hm-water' : 'hm-sand')).join('');
  if (hole.green) o += poly(hole.green, 'hm-green');
  const base = o; o = '';
  if (photo) {
    o += strip(hole.line, 'hm-line', 0) + course.hazards.filter((z) => seen(z.polygon)).map((z) => poly(z.polygon, z.type === 'water' ? 'hm-owater' : 'hm-osand')).join('');
    if (hole.green) o += poly(hole.green, 'hm-ogreen');
  }
  // distance marks to the green, only where the hole is long enough
  for (const d of unit === 'yd' ? [100, 150, 200].map(toMetres) : [100, 150, 200]) {
    if (d > haversine(v.tee, v.end) - 25) continue;
    const at = pointFromGreen(hole.line, v.end, d);
    if (!at) continue;
    const [x, y] = v.to(at), r = 21 * v.s;
    o += `<line class="hm-mark" x1="${n1(x - r)}" y1="${y}" x2="${n1(x + r)}" y2="${y}"/><text class="hm-num" x="${n1(x + r + 7)}" y="${n1(y + 5)}">${fmt(d)}</text>`;
  }
  const [tx, ty] = v.to(v.tee), [cx, cy] = v.to(cup);
  if (hole.line.length) o += `<circle class="hm-start" cx="${tx}" cy="${ty}" r="6"/>`;
  if (plan && from) {
    const [ax, ay] = v.to(from), [px, py] = v.to(plan);
    o += `<polyline class="hm-plan" points="${ax},${ay} ${px},${py} ${cx},${cy}"/><circle class="hm-ring" cx="${px}" cy="${py}" r="15"/><circle class="hm-dot" cx="${px}" cy="${py}" r="4"/>`;
  }
  o += `<g transform="translate(${cx} ${cy})"><circle r="3.5" fill="#fff"/><path d="M0 0V-32" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><path d="M0-32l19 7L0-18z" fill="#ff4d3d"/></g>`;
  if (me) { const [x, y] = v.to(me); o += `<circle class="hm-halo" cx="${x}" cy="${y}" r="17"/><circle class="hm-me" cx="${x}" cy="${y}" r="8.5"/>`; }
  if (plan && from) {
    const a = v.to(from), p = v.to(plan), side = p[0] > w / 2 ? -1 : 1; // labels go to the roomier side
    const mid = (q) => [(p[0] + q[0]) / 2 + side * 46, (p[1] + q[1]) / 2];
    o += tag(...mid(a), `${fmt(haversine(from, plan))} ${unit}`, 'hm-tag', w, h) + tag(...mid([cx, cy]), `${fmt(haversine(plan, cup))} ${unit}`, 'hm-tag', w, h);
  }
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  if (svg.children.length !== 3) svg.innerHTML = '<g></g><g></g><g></g>';
  svg.children[0].innerHTML = base; layPhotos(svg.children[1], photo ? v : null, onFail); svg.children[2].innerHTML = o;
  return v;
}

/* ---------- South Africa ---------- */
const BOX = { w: 16.2, e: 33.1, n: -22, s: -35 }, SQ = Math.cos((28.5 * Math.PI) / 180);
export const SA_SIZE = [1000, Math.round((1000 * (BOX.n - BOX.s)) / ((BOX.e - BOX.w) * SQ))];
export const saXY = (lat, lon) => [n1(((lon - BOX.w) / (BOX.e - BOX.w)) * SA_SIZE[0]), n1(((BOX.n - lat) / (BOX.n - BOX.s)) * SA_SIZE[1])];
export const saLatLon = (x, y) => ({ lat: BOX.n - (y / SA_SIZE[1]) * (BOX.n - BOX.s), lon: BOX.w + (x / SA_SIZE[0]) * (BOX.e - BOX.w) });
const TOWNS = [['Cape Town', -33.93, 18.42, 'e'], ['Port Elizabeth', -33.96, 25.6, 's'], ['Durban', -29.86, 31.02, 'w'], ['Bloemfontein', -29.12, 26.21, 'w'], ['Johannesburg', -26.2, 28.05, 'w'], ['Polokwane', -23.9, 29.45, 'w']];
export function drawCountry(svg, courses) {
  const ring = (r) => { let d = ''; for (let i = 0; i < r.length; i += 2) d += `${i ? 'L' : 'M'}${saXY(r[i + 1], r[i]).join(' ')}`; return `${d}Z`; };
  // One path per kind of dot keeps 500 courses light.
  const dots = (list, r) => list.map((c) => { const [x, y] = saXY(c.lat, c.lon); return `M${n1(x - r)} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`; }).join('');
  const full = (c) => c.holes >= 9;
  svg.setAttribute('viewBox', `0 0 ${SA_SIZE.join(' ')}`);
  svg.innerHTML = `<path class="sa-land" fill-rule="evenodd" d="${SA.map(ring).join('')}"/><path class="sa-some" d="${dots(courses.filter((c) => !full(c)), 5)}"/><path class="sa-full" d="${dots(courses.filter(full), 9)}"/>`
    + TOWNS.map(([t, lat, lon, side]) => { const [x, y] = saXY(lat, lon); return `<text class="sa-town" x="${side === 'w' ? x - 20 : side === 'e' ? x + 20 : x}" y="${side === 's' ? y + 52 : y + 10}" text-anchor="${side === 'w' ? 'end' : side === 'e' ? 'start' : 'middle'}">${t}</text>`; }).join('');
}

// Metres from a player to the closest part of a course. 0 when nothing on the course is mapped.
export function awayFrom(course, pos) {
  const lines = course.holes.filter((h) => h.line.length);
  return lines.length ? Math.min(...lines.map((h) => (haversine(pos, h.line[0]) > 5000 ? haversine(pos, h.line[0]) : toHoleLine(pos, h.line)))) : 0;
}
