// Golf Toolkit core: pure functions, no dependencies. Works in browsers and Node.
// All distances are metres internally unless a name says otherwise.

export const M_PER_YD = 0.9144;
export const toYards = (m) => m / M_PER_YD;
export const toMetres = (yd) => yd * M_PER_YD;

/* ---------------- World Handicap System ---------------- */

export function scoreDifferential({ adjustedGross, courseRating, slope, pcc = 0 }) {
  return round1((113 / slope) * (adjustedGross - courseRating - pcc));
}

// Number of differentials counted, and the adjustment, by number of scores available (WHS table).
const WHS_TABLE = [
  [3, 1, -2.0], [4, 1, -1.0], [5, 1, 0], [6, 2, -1.0], [7, 2, 0], [8, 2, 0],
  [9, 3, 0], [10, 3, 0], [11, 3, 0], [12, 4, 0], [13, 4, 0], [14, 4, 0],
  [15, 5, 0], [16, 5, 0], [17, 6, 0], [18, 6, 0], [19, 7, 0], [20, 8, 0],
];

// differentials: most recent last or first, order does not matter beyond the 20 most recent.
// Pass at most the latest 20; extras are trimmed from the front.
export function handicapIndex(differentials) {
  const d = differentials.slice(-20);
  if (d.length < 3) return null;
  const [, count, adj] = WHS_TABLE[Math.min(d.length, 20) - 3];
  const best = [...d].sort((a, b) => a - b).slice(0, count);
  const avg = best.reduce((s, x) => s + x, 0) / best.length;
  return Math.min(54, round1(avg + adj));
}

// The full value before rounding. The playing handicap is worked out from this one (WHS rule 6.2).
export function courseHandicapExact({ index, slope, courseRating, par }) {
  return index * (slope / 113) + (courseRating - par);
}

export function courseHandicap(tee) {
  return Math.round(courseHandicapExact(tee));
}

export function playingHandicap(courseHcp, allowance = 0.95) {
  return Math.round(courseHcp * allowance);
}

// strokeIndexes: array of 18 (or 9) stroke indexes, 1 = hardest. Returns strokes received per hole.
export function strokesPerHole(playingHcp, strokeIndexes) {
  const n = strokeIndexes.length;
  const abs = Math.abs(playingHcp);
  const base = Math.floor(abs / n);
  const extra = abs % n;
  return strokeIndexes.map((si) => {
    if (playingHcp >= 0) return base + (si <= extra ? 1 : 0);
    // plus handicap: give strokes back on the easiest holes
    return -(base + (si > n - extra ? 1 : 0));
  });
}

export function stablefordPoints({ gross, par, strokes }) {
  if (gross == null) return 0;
  return Math.max(0, 2 + par + strokes - gross);
}

// Net double bogey cap used for handicap purposes.
export function adjustedHoleScore({ gross, par, strokes }) {
  return Math.min(gross, par + 2 + strokes);
}

// Net and Stableford use the playing handicap. The adjusted score for a differential uses the course handicap (WHS rule 3.1b).
export function scoreRound({ holes, playingHcp, courseHcp = playingHcp }) {
  // holes: [{par, si, gross}]
  const cap = strokesPerHole(courseHcp, holes.map((h) => h.si));
  const sp = strokesPerHole(playingHcp, holes.map((h) => h.si));
  let gross = 0, net = 0, points = 0, adjusted = 0, played = 0;
  const rows = holes.map((h, i) => {
    if (h.gross == null || Number.isNaN(h.gross)) return { ...h, strokes: sp[i], net: null, points: 0 };
    played++;
    gross += h.gross;
    const n = h.gross - sp[i];
    net += n;
    const p = stablefordPoints({ gross: h.gross, par: h.par, strokes: sp[i] });
    points += p;
    adjusted += adjustedHoleScore({ gross: h.gross, par: h.par, strokes: cap[i] });
    return { ...h, strokes: sp[i], net: n, points: p };
  });
  return { rows, played, gross, net, stableford: points, adjustedGross: adjusted };
}

/* ---------------- Geometry and GPS ---------------- */

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function haversine(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function bearing(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function destination(a, bearingDeg, distM) {
  const d = distM / R, br = rad(bearingDeg), lat1 = rad(a.lat), lon1 = rad(a.lon);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br));
  const lon2 = lon1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: deg(lat2), lon: deg(lon2) };
}

// Local flat projection (metres) around an origin. Fine for golf-hole scale.
function project(p, o) {
  return { x: rad(p.lon - o.lon) * R * Math.cos(rad(o.lat)), y: rad(p.lat - o.lat) * R };
}

export function centroid(poly) {
  const lat = poly.reduce((s, p) => s + p.lat, 0) / poly.length;
  const lon = poly.reduce((s, p) => s + p.lon, 0) / poly.length;
  return { lat, lon };
}

// Front / centre / back of a green polygon as seen from the player.
// Front and back are where the line from the player through the green centre enters and leaves the polygon.
export function greenDistances(player, polygon) {
  const c = centroid(polygon);
  const center = haversine(player, c);
  const o = c;
  const P = project(player, o);
  const dir = { x: -P.x, y: -P.y };
  const len = Math.hypot(dir.x, dir.y) || 1;
  dir.x /= len; dir.y /= len;
  const pts = polygon.map((p) => project(p, o));
  // intersect ray from player along dir with polygon edges
  const ts = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ex = b.x - a.x, ey = b.y - a.y;
    const den = dir.x * ey - dir.y * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - P.x) * ey - (a.y - P.y) * ex) / den;
    const u = ((a.x - P.x) * dir.y - (a.y - P.y) * dir.x) / den;
    if (t > 0 && u >= 0 && u <= 1) ts.push(t);
  }
  if (ts.length < 2) {
    // player is on the green or polygon is degenerate: fall back to vertex extremes
    const ds = polygon.map((p) => haversine(player, p));
    return { front: Math.min(...ds), center, back: Math.max(...ds) };
  }
  return { front: Math.min(...ts), center, back: Math.max(...ts) };
}

export function distanceToPolygon(player, polygon) {
  // nearest vertex or edge point, metres
  const o = player;
  const pts = polygon.map((p) => project(p, o));
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ex = b.x - a.x, ey = b.y - a.y;
    const l2 = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, (-a.x * ex - a.y * ey) / l2));
    best = Math.min(best, Math.hypot(a.x + t * ex, a.y + t * ey));
  }
  return best;
}

export function pointInPolygon(pt, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lon, yi = polygon[i].lat, xj = polygon[j].lon, yj = polygon[j].lat;
    if ((yi > pt.lat) !== (yj > pt.lat) && pt.lon < ((xj - xi) * (pt.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Hazard carry: how far to clear / reach each hazard along the line to the green centre.
export function hazardCarries(player, target, hazards) {
  const line = bearing(player, target);
  return hazards.map((h) => {
    const near = distanceToPolygon(player, h.polygon);
    const far = Math.max(...h.polygon.map((p) => haversine(player, p)));
    const c = centroid(h.polygon);
    const turn = angleDiff(line, bearing(player, c)), off = Math.abs(turn);
    return { type: h.type, front: near, back: far, inPlay: off < 35, offLineDeg: round1(off), side: turn < 0 ? 'left' : 'right' };
  }).sort((a, b) => a.front - b.front);
}

function angleDiff(a, b) {
  return ((b - a + 540) % 360) - 180;
}

// Layup planner: leave a preferred approach distance. bag = [{club, carry}] in metres.
export function layupPlan({ remaining, approach, bag }) {
  const want = remaining - approach;
  if (want <= 0) return { layup: 0, note: 'Within approach range, go for the green.' };
  const fit = bag.filter((c) => c.carry <= want).sort((a, b) => b.carry - a.carry)[0];
  const over = bag.filter((c) => c.carry > want).sort((a, b) => a.carry - b.carry)[0];
  return { layup: want, club: fit || null, alternative: over || null, leaves: fit ? remaining - fit.carry : remaining };
}

/* ---------------- Plays-like distance ---------------- */

// Approximate rules of thumb, documented in the README. Not a ballistic simulation.
export function playsLike({ distance, elevationDelta = 0, tempC = 20, windMs = 0, windDir = 'head', altitudeM = 0 }) {
  let d = distance;
  d += elevationDelta;                         // ~1 m extra per metre uphill
  d *= 1 + (20 - tempC) * 0.0012;              // ~0.12% longer per degree C colder than 20 C
  d *= 1 - altitudeM * 0.000038;               // ~1.16% shorter per 1000 ft (305 m) of altitude
  const mph = windMs * 2.23694;
  if (windDir === 'head') d *= 1 + mph * 0.01;
  else if (windDir === 'tail') d *= 1 - mph * 0.005;
  return round1(d);
}

/* ---------------- Putting ---------------- */

const G = 9.80665;
const K_ROLL = 5 / 7; // rolling solid sphere

// Simulate a putt: friction opposes the velocity vector, gravity pulls along the slopes.
// x runs from ball to hole, y is to the right. Returns lateral miss (m) and arrival speed at x = distance.
function simPutt({ distance, v0, angle, aDecel, accX, accY }) {
  let x = 0, y = 0, vx = v0 * Math.cos(angle), vy = v0 * Math.sin(angle);
  const dt = 0.004;
  for (let i = 0; i < 6000; i++) {
    const sp = Math.hypot(vx, vy);
    if (sp < 0.01) return { stopped: true, x, y, speed: 0 };
    const ax = -aDecel * (vx / sp) + accX, ay = -aDecel * (vy / sp) + accY;
    const nx = x + vx * dt, ny = y + vy * dt;
    if (nx >= distance) {
      const f = (distance - x) / (nx - x);
      return { stopped: false, x: distance, y: y + (ny - y) * f, speed: sp };
    }
    x = nx; y = ny; vx += ax * dt; vy += ay * dt;
  }
  return { stopped: true, x, y, speed: 0 };
}

// slopeAcross / slopeAlong in percent. slopeAcross > 0: ball breaks left-to-right.
// slopeAlong > 0: uphill. stimp in feet.
export function puttRead({ distance, stimp = 10, slopeAcross = 0, slopeAlong = 0 }) {
  const aDecel = (1.83 * 1.83) / (2 * stimp * 0.3048); // stimpmeter release speed ~1.83 m/s
  const accX = -K_ROLL * G * (slopeAlong / 100);        // uphill slows the ball
  const accY = K_ROLL * G * (slopeAcross / 100);
  const aNet = aDecel - accX;
  if (aNet <= 0.02) return { error: 'Too steep downhill: the ball will not stop at the hole.' };
  const vEnd = 0.3; // arrive at the hole slowly, dying at the cup
  const v0 = Math.sqrt(2 * aNet * distance + vEnd * vEnd);
  // bisection on start angle so the ball crosses the hole's distance at y = 0
  let lo = -0.5, hi = 0.5;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    const r = simPutt({ distance, v0, angle: mid, aDecel, accX, accY });
    // aiming further right (larger angle) moves the arrival point right
    if (r.y > 0) hi = mid; else lo = mid;
  }
  const angle = (lo + hi) / 2;
  const fin = simPutt({ distance, v0, angle, aDecel, accX, accY });
  const aim = distance * Math.tan(angle);
  return {
    aimOffsetCm: round1(Math.abs(aim) * 100),
    side: Math.abs(aim) < 0.005 ? 'none' : slopeAcross > 0 ? 'left-to-right' : 'right-to-left',
    aimDirection: Math.abs(aim) < 0.005 ? 'straight' : aim < 0 ? 'left of the hole' : 'right of the hole',
    playsLikeDistance: round1((distance * aNet) / aDecel),
    startSpeedMs: round1(v0),
    arrivalSpeedMs: round1(fin.speed),
  };
}

/* ---------------- Shot dispersion ---------------- */

// shots: [{carry, offline}] in metres. offline positive = right.
export function dispersion(shots) {
  const n = shots.length;
  if (n < 2) return null;
  const mean = (f) => shots.reduce((s, x) => s + f(x), 0) / n;
  const sd = (f, m) => Math.sqrt(shots.reduce((s, x) => s + (f(x) - m) ** 2, 0) / (n - 1));
  const mc = mean((s) => s.carry), mo = mean((s) => s.offline);
  const sc = sd((s) => s.carry, mc), so = sd((s) => s.offline, mo);
  return {
    shots: n,
    meanCarry: round1(mc), carrySD: round1(sc),
    meanOffline: round1(mo), offlineSD: round1(so),
    // ~90% box: 1.645 SD each side
    carryRange90: [round1(mc - 1.645 * sc), round1(mc + 1.645 * sc)],
    lateralRange90: [round1(mo - 1.645 * so), round1(mo + 1.645 * so)],
  };
}

// Build a bag of average carries from logged shots: {club: [carry,...]} -> [{club, carry}] sorted long to short.
export function bagFromShots(byClub) {
  return Object.entries(byClub)
    .filter(([, v]) => v.length)
    .map(([club, v]) => ({ club, carry: round1(v.reduce((s, x) => s + x, 0) / v.length) }))
    .sort((a, b) => b.carry - a.carry);
}

export function recommendClub(distance, bag) {
  if (!bag.length) return null;
  return [...bag].sort((a, b) => Math.abs(a.carry - distance) - Math.abs(b.carry - distance))[0];
}

export function round1(x) {
  return Math.round(x * 10) / 10;
}

/* ---------- performance statistics from saved rounds ---------- */
// rounds: [{ holes: [{par, gross, putts?, fir?, gir?}] }]. Rounds without hole data are skipped.
export function roundStats(rounds) {
  const rs = rounds.filter((r) => Array.isArray(r.holes) && r.holes.some((h) => h.gross != null));
  const out = { rounds: rs.length, holes: 0, avgGross: null, avgToPar: null, dist: { eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0 }, byPar: {}, putts: null, firPct: null, girPct: null, puttsPerGir: null, scrambling: null };
  if (!rs.length) return out;
  let gross = 0, toPar = 0, pRounds = 0, pSum = 0, fOk = 0, fAll = 0, gOk = 0, gAll = 0, gp = 0, gpN = 0, sOk = 0, sAll = 0;
  const bp = { 3: [0, 0], 4: [0, 0], 5: [0, 0] };
  for (const r of rs) {
    let rg = 0, rp = 0, rPutts = 0, allPutts = true;
    // If a round has any fairway or green marked, holes left blank count as missed.
    const anyFir = r.holes.some((h) => h.fir != null), anyGir = r.holes.some((h) => h.gir != null);
    for (const raw of r.holes) {
      if (raw.gross == null) continue;
      const h = { ...raw, fir: raw.fir ?? (anyFir ? false : null), gir: raw.gir ?? (anyGir ? false : null) };
      out.holes++; rg += h.gross; rp += h.par;
      const d = h.gross - h.par;
      if (d <= -2) out.dist.eagle++; else if (d === -1) out.dist.birdie++; else if (d === 0) out.dist.par++; else if (d === 1) out.dist.bogey++; else out.dist.double++;
      if (bp[h.par]) { bp[h.par][0] += d; bp[h.par][1]++; }
      if (h.putts == null) allPutts = false; else rPutts += h.putts;
      if (h.par > 3 && h.fir != null) { fAll++; if (h.fir) fOk++; }
      if (h.gir != null) {
        gAll++; if (h.gir) { gOk++; if (h.putts != null) { gp += h.putts; gpN++; } }
        else { sAll++; if (d <= 0) sOk++; }
      }
    }
    gross += rg; toPar += rg - rp;
    if (allPutts && r.holes.every((h) => h.gross != null)) { pRounds++; pSum += rPutts; }
  }
  out.avgGross = gross / rs.length; out.avgToPar = toPar / rs.length;
  for (const k of [3, 4, 5]) out.byPar[k] = bp[k][1] ? bp[k][0] / bp[k][1] : null;
  out.putts = pRounds ? pSum / pRounds : null;
  out.firPct = fAll ? (100 * fOk) / fAll : null;
  out.girPct = gAll ? (100 * gOk) / gAll : null;
  out.puttsPerGir = gpN ? gp / gpN : null;
  out.scrambling = sAll ? (100 * sOk) / sAll : null;
  return out;
}

// Plain-language pointers taken only from the player's own numbers.
export function focusAreas(st) {
  const tips = [];
  if (!st.holes) return tips;
  const worst = [3, 4, 5].filter((k) => st.byPar[k] != null).sort((a, b) => st.byPar[b] - st.byPar[a])[0];
  if (worst) tips.push(`You lose the most strokes on par ${worst}s (${st.byPar[worst] >= 0 ? '+' : ''}${st.byPar[worst].toFixed(2)} a hole against par).`);
  if (st.dist.double / st.holes > 0.12) tips.push(`Doubles or worse on ${Math.round((100 * st.dist.double) / st.holes)}% of holes. Playing the safe side of trouble saves the most.`);
  if (st.putts != null && st.putts > 33) tips.push(`${st.putts.toFixed(1)} putts a round. Lag putting inside 10 m is the fastest gain.`);
  if (st.girPct != null && st.girPct < 25) tips.push(`Greens in regulation ${Math.round(st.girPct)}%. Approach distance control comes before anything else.`);
  if (st.firPct != null && st.firPct < 40) tips.push(`Fairways hit ${Math.round(st.firPct)}%. A club that stays in play off the tee may score better than the driver.`);
  if (st.scrambling != null && st.scrambling < 20) tips.push(`Up and down ${Math.round(st.scrambling)}% of the time after missing a green. Short game practice pays.`);
  return tips.slice(0, 3);
}
