var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
import { DurableObject } from "cloudflare:workers";

// ../src/core.js
var M_PER_YD = 0.9144;
var toYards = /* @__PURE__ */ __name((m) => m / M_PER_YD, "toYards");
var R = 63710088e-1;
var rad = /* @__PURE__ */ __name((d) => d * Math.PI / 180, "rad");
var deg = /* @__PURE__ */ __name((r) => r * 180 / Math.PI, "deg");
function haversine(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
__name(haversine, "haversine");
function bearing(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
__name(bearing, "bearing");
function project(p, o) {
  return { x: rad(p.lon - o.lon) * R * Math.cos(rad(o.lat)), y: rad(p.lat - o.lat) * R };
}
__name(project, "project");
function centroid(poly) {
  const lat = poly.reduce((s, p) => s + p.lat, 0) / poly.length;
  const lon = poly.reduce((s, p) => s + p.lon, 0) / poly.length;
  return { lat, lon };
}
__name(centroid, "centroid");
function greenDistances(player, polygon) {
  const c = centroid(polygon);
  const center = haversine(player, c);
  const o = c;
  const P = project(player, o);
  const dir = { x: -P.x, y: -P.y };
  const len = Math.hypot(dir.x, dir.y) || 1;
  dir.x /= len;
  dir.y /= len;
  const pts = polygon.map((p) => project(p, o));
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
    const ds = polygon.map((p) => haversine(player, p));
    return { front: Math.min(...ds), center, back: Math.max(...ds) };
  }
  return { front: Math.min(...ts), center, back: Math.max(...ts) };
}
__name(greenDistances, "greenDistances");
var K_ROLL = 5 / 7;
function recommendClub(distance, bag) {
  if (!bag.length) return null;
  return [...bag].sort((a, b) => Math.abs(a.carry - distance) - Math.abs(b.carry - distance))[0];
}
__name(recommendClub, "recommendClub");

// ../src/core.js?v=24
var R2 = 63710088e-1;
var rad2 = /* @__PURE__ */ __name((d) => d * Math.PI / 180, "rad");
function haversine2(a, b) {
  const dLat = rad2(b.lat - a.lat), dLon = rad2(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad2(a.lat)) * Math.cos(rad2(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R2 * Math.asin(Math.sqrt(h));
}
__name(haversine2, "haversine");
function centroid2(poly) {
  const lat = poly.reduce((s, p) => s + p.lat, 0) / poly.length;
  const lon = poly.reduce((s, p) => s + p.lon, 0) / poly.length;
  return { lat, lon };
}
__name(centroid2, "centroid");
function pointInPolygon(pt, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lon, yi = polygon[i].lat, xj = polygon[j].lon, yj = polygon[j].lat;
    if (yi > pt.lat !== yj > pt.lat && pt.lon < (xj - xi) * (pt.lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
__name(pointInPolygon, "pointInPolygon");
var K_ROLL2 = 5 / 7;

// ../src/osm.js?v=24
var toPts = /* @__PURE__ */ __name((geom) => (geom || []).map((g) => ({ lat: g.lat, lon: g.lon })), "toPts");
function parseOverpass(json2) {
  const holes = [], greens = [], tees = [], hazards = [];
  for (const e of json2.elements || []) {
    const t = e.tags || {};
    const pts = toPts(e.geometry);
    if (!pts.length) continue;
    switch (t.golf) {
      case "hole":
        holes.push({ ref: parseInt(t.ref, 10) || null, par: parseInt(t.par, 10) || null, si: parseInt(t.handicap, 10) || null, line: pts, name: t.name || null });
        break;
      case "green":
        greens.push(pts);
        break;
      case "tee":
        tees.push({ polygon: pts, ref: parseInt(t.ref, 10) || null });
        break;
      case "bunker":
        hazards.push({ type: "bunker", polygon: pts });
        break;
      case "water_hazard":
      case "lateral_water_hazard":
        hazards.push({ type: "water", polygon: pts });
        break;
      default:
        break;
    }
  }
  holes.sort((a, b) => (a.ref ?? 99) - (b.ref ?? 99));
  for (const h of holes) {
    const end = h.line[h.line.length - 1];
    let best = null, bd = Infinity;
    for (const g of greens) {
      const d = haversine2(end, centroid2(g));
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    h.green = bd < 80 ? best : null;
    h.tee = h.line[0];
    h.length = h.line.reduce((s, p, i) => i ? s + haversine2(h.line[i - 1], p) : 0, 0);
  }
  return { holes, greens, tees, hazards };
}
__name(parseOverpass, "parseOverpass");

// ../src/courses.js
var KIND = { h: "hole", g: "green", t: "tee", b: "bunker", w: "water_hazard" };
function unpackCourse(parts) {
  return parseOverpass({ elements: parts.map(([k, d, ref, par, si]) => {
    let lat = 0, lon = 0;
    const geometry = [];
    for (let i = 0; i < d.length; i += 2) {
      lat += d[i];
      lon += d[i + 1];
      geometry.push({ lat: lat / 1e6, lon: lon / 1e6 });
    }
    return { tags: { golf: KIND[k], ref: ref || "", par: par || "", handicap: si || "" }, geometry };
  }) });
}
__name(unpackCourse, "unpackCourse");
function fillHoles(course, of) {
  const refs = course.holes.map((h) => h.ref);
  if (refs.some((r) => !r || r > 18) || new Set(refs).size !== refs.length) return course;
  const total2 = of === 9 && !refs.some((r) => r > 9) ? 9 : 18;
  for (let r = 1; r <= total2; r++) if (!refs.includes(r)) course.holes.push({ ref: r, par: null, si: null, line: [], name: null, green: null, tee: null, length: null });
  course.holes.sort((a, b) => a.ref - b.ref);
  return course;
}
__name(fillHoles, "fillHoles");

// ../src/osm.js
function toHoleLine(pos, line) {
  if (!line.length) return Infinity;
  const kx = 111320 * Math.cos(pos.lat * Math.PI / 180), ky = 110950;
  const P = line.map((p) => [(p.lon - pos.lon) * kx, (p.lat - pos.lat) * ky]);
  let best = Math.hypot(...P[0]);
  for (let i = 1; i < P.length; i++) {
    const [ax, ay] = P[i - 1], dx = P[i][0] - ax, dy = P[i][1] - ay, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
__name(toHoleLine, "toHoleLine");

// logic.js
var HOUR = 36e5;
var NAMES = { Driver: "Driver", "3W": "3 wood", "5W": "5 wood", PW: "Pitching wedge", GW: "Gap wedge", SW: "Sand wedge", LW: "Lob wedge" };
var clubName = /* @__PURE__ */ __name((c) => NAMES[c] || c.replace(/^(\d)i$/, "$1 iron"), "clubName");
var newState = /* @__PURE__ */ __name(() => ({ units: "m", bag: [], greens: {}, shots: [], rounds: [], round: null, hole: null, mark: null, seen: 0 }), "newState");
function readNumber(v) {
  const m = String(v ?? "").replace(/[\u2212\u2013]/g, "-").replace(/[\s\u00a0\u202f\u200e]/g, "").match(/^-?\d+(?:[.,]\d+)?/);
  return m && m[0].length === String(v).replace(/[\s\u00a0\u202f\u200e°]/g, "").length ? parseFloat(m[0].replace(",", ".")) : null;
}
__name(readNumber, "readNumber");
var dist = /* @__PURE__ */ __name((st, m) => Math.round(st.units === "yd" ? toYards(m) : m), "dist");
var unitWord = /* @__PURE__ */ __name((st) => st.units === "yd" ? "yards" : "metres", "unitWord");
var gkey = /* @__PURE__ */ __name((course, h) => `${course.name}#${h.ref ?? course.holes.indexOf(h) + 1}`, "gkey");
function greenOf(st, course, h) {
  if (h.green) return { polygon: h.green, at: centroid(h.green) };
  const g = st.greens[gkey(course, h)];
  if (g) return { at: g, marked: true };
  return h.line.length ? { at: h.line[h.line.length - 1] } : null;
}
__name(greenOf, "greenOf");
var offCourse = /* @__PURE__ */ __name((course, entry, pos) => {
  const d = Math.min(...course.holes.map((h) => toHoleLine(pos, h.line)));
  return Number.isFinite(d) ? d : Math.max(0, haversine(pos, entry) - 600);
}, "offCourse");
function startRound(st, entry, now) {
  if (st.round && st.round.id === entry.id && now - st.seen < 5 * HOUR) {
    st.seen = now;
    return;
  }
  if (st.round && Object.keys(st.round.scores).length) st.rounds = [...st.rounds, st.round].slice(-10);
  st.round = { id: entry.id, name: entry.name, start: now, scores: {} };
  st.hole = null;
  st.mark = null;
  st.seen = now;
}
__name(startRound, "startRound");
function pickHole(st, course, pos) {
  const known = course.holes.map((h) => {
    const g = greenOf(st, course, h);
    let d = toHoleLine(pos, h.line);
    if (!h.line.length && g) d = Math.min(d, haversine(pos, g.at) * 0.5);
    if (h.ref === st.hole) d -= 35;
    return { h, d };
  });
  const current = course.holes.find((h) => h.ref === st.hole);
  if (current && !current.line.length) return current;
  const best = known.sort((a, b) => a.d - b.d)[0];
  if (Number.isFinite(best.d) && best.h.line.length && best.d < 400) return best.h;
  return current || course.holes[0];
}
__name(pickHole, "pickHole");
function holeText(st, course, h, pos) {
  const g = greenOf(st, course, h), head = `Hole ${h.ref ?? course.holes.indexOf(h) + 1}${h.par ? `, par ${h.par}` : ""}.`;
  if (!g) return `${head} Green not known yet. Enter your score while you stand on it and I will remember it.`;
  if (g.polygon && pointInPolygon(pos, g.polygon)) return `${head} You are on the green, ${dist(st, haversine(pos, g.at))} ${unitWord(st)} from the middle.`;
  const d = g.polygon ? greenDistances(pos, g.polygon) : { center: haversine(pos, g.at) };
  const club = d.center > 30 && d.center < 260 ? recommendClub(d.center, st.bag) : null;
  const say2 = g.polygon ? `Front ${dist(st, d.front)}, centre ${dist(st, d.center)}, back ${dist(st, d.back)}.` : `${dist(st, d.center)} ${unitWord(st)} to the green.`;
  return `${head} ${say2}${club ? ` ${clubName(club.club)}.` : ""}`;
}
__name(holeText, "holeText");
function sayDistance(st, course, pos) {
  const h = pickHole(st, course, pos);
  st.hole = h.ref ?? st.hole;
  return holeText(st, course, h, pos);
}
__name(sayDistance, "sayDistance");
function sayShot(st, course, pos, now) {
  const before = st.hole, h = pickHole(st, course, pos);
  st.hole = h.ref ?? st.hole;
  const g = greenOf(st, course, h), last = st.mark;
  let said = "Ball marked.";
  if (last && last.hole === st.hole && before === st.hole && now - last.t < 0.75 * HOUR) {
    const d = haversine(last, pos);
    if (d < 8) said = "Ball marked again.";
    else if (d < 350) {
      let offline = 0;
      if (g) {
        const a = (bearing(last, pos) - bearing(last, g.at) + 540) % 360 - 180;
        offline = Math.sin(a * Math.PI / 180) * d;
      }
      const shot = { id: `w${last.t.toString(36)}`, club: last.club || "7i", carry: Math.round(d * 10) / 10, offline: Math.round(offline * 10) / 10, t: now, hole: st.hole, sure: false };
      st.shots = [...st.shots, shot].slice(-300);
      said = `${dist(st, d)} ${unitWord(st)}${last.club ? ` with ${clubName(last.club)}` : ""}.`;
    }
  }
  const left = g ? haversine(pos, g.at) : null;
  const club = left != null && left > 30 ? left < 260 ? recommendClub(left, st.bag) : [...st.bag].sort((a, b) => b.carry - a.carry)[0] : null;
  st.mark = { lat: pos.lat, lon: pos.lon, t: now, hole: st.hole, club: club?.club || null };
  return `${said}${left != null ? ` ${dist(st, left)} to go.` : ""}${club ? ` ${clubName(club.club)}.` : ""}`;
}
__name(sayShot, "sayShot");
var total = /* @__PURE__ */ __name((r, course) => {
  let n = 0, par = 0, all = true;
  for (const [ref, s] of Object.entries(r.scores)) {
    n += s;
    const p = course.holes.find((h) => h.ref === +ref)?.par;
    if (p) par += p;
    else all = false;
  }
  return { n, diff: all ? n - par : null };
}, "total");
var toPar = /* @__PURE__ */ __name((d) => d === 0 ? "level par" : `${Math.abs(d)} ${d > 0 ? "over" : "under"}`, "toPar");
function sayScore(st, course, pos, n) {
  if (!Number.isInteger(n) || n < 1 || n > 20) return "Say or type a score from 1 to 20.";
  const near = course.holes.map((h2) => ({ h: h2, g: greenOf(st, course, h2) })).filter((x) => x.g && (x.h.green || x.g.marked)).map((x) => ({ h: x.h, d: haversine(pos, x.g.at) })).sort((a, b) => a.d - b.d)[0];
  const current = course.holes.find((h2) => h2.ref === st.hole);
  const h = near && near.d < (near.h.green ? 45 : 25) ? near.h : current || pickHole(st, course, pos);
  let learned = "";
  if (!h.green && !st.greens[gkey(course, h)]) {
    st.greens[gkey(course, h)] = { lat: pos.lat, lon: pos.lon };
    learned = " Green remembered.";
  }
  const again = st.round.scores[h.ref] != null;
  st.round.scores[h.ref] = n;
  st.mark = null;
  const refs = course.holes.map((x) => x.ref), next = refs[(refs.indexOf(h.ref) + 1) % refs.length];
  st.hole = next;
  const t = total(st.round, course), played = Object.keys(st.round.scores).length;
  const d = h.par ? n - h.par : null, word = { "-2": "eagle", "-1": "birdie", 0: "par", 1: "bogey", 2: "double bogey" }[d];
  const sum = `${t.n}${t.diff == null ? "" : `, ${toPar(t.diff)}`}`;
  return `Hole ${h.ref}: ${n}${word ? `, ${word}` : ""}${again ? ", corrected" : ""}.${learned} ${played >= refs.length ? `Round finished: ${sum}. Well played.` : `Total ${sum} after ${played}.`}`;
}
__name(sayScore, "sayScore");

// worker.js
var MAX_PLAYERS = 8;
var CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type", "cache-control": "no-store" };
var say = /* @__PURE__ */ __name((text, status = 200) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", ...CORS } }), "say");
var json = /* @__PURE__ */ __name((data2, status = 200) => Response.json(data2, { status, headers: CORS }), "json");
var memory = /* @__PURE__ */ new Map();
async function data(env, file) {
  if (memory.has(file)) return memory.get(file);
  const r = await fetch(`${env.DATA}/${file}`, { cf: { cacheTtl: 86400, cacheEverything: true } });
  if (!r.ok) throw new Error("data");
  const j = await r.json();
  if (memory.size > 30) memory.clear();
  memory.set(file, j);
  return j;
}
__name(data, "data");
var worker_default = {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const m = new URL(req.url).pathname.match(/^\/w\/([a-z0-9]{20,40})\/(go|shot|score|state)$/);
    if (!m) return say("Golf Toolkit watch server is running.", new URL(req.url).pathname === "/" ? 200 : 404);
    const door = env.PLAYERS.get(env.PLAYERS.idFromName("door"));
    if (!await door.admit(m[1])) return say("This server is full.", 403);
    return env.PLAYERS.get(env.PLAYERS.idFromName(`p:${m[1]}`)).fetch(req);
  }
};
var Player = class extends DurableObject {
  static {
    __name(this, "Player");
  }
  // keeps strangers from filling up someone else's free account
  async admit(key) {
    const keys = await this.ctx.storage.get("keys") || [];
    if (keys.includes(key)) return true;
    if (keys.length >= MAX_PLAYERS) return false;
    await this.ctx.storage.put("keys", [...keys, key]);
    return true;
  }
  async fetch(req) {
    this.queue = (this.queue || Promise.resolve()).then(() => this.answer(req), () => this.answer(req));
    return this.queue;
  }
  async answer(req) {
    const url = new URL(req.url), what = url.pathname.split("/").pop();
    const st = { ...newState(), ...await this.ctx.storage.get("state") };
    if (what === "state") return this.sync(req, st);
    const pos = { lat: readNumber(url.searchParams.get("lat")), lon: readNumber(url.searchParams.get("lon")) };
    if (pos.lat == null || pos.lon == null || Math.abs(pos.lat) > 90 || Math.abs(pos.lon) > 180) {
      return say("The shortcut did not send your position. In the link, LAT must be the Latitude of Current Location, and LON the Longitude.");
    }
    const now = Date.now();
    st.last = { what, t: now };
    let text;
    try {
      const found = await this.findCourse(st, pos);
      if (!found.course) text = found.text;
      else {
        startRound(st, found.entry, now);
        const n = readNumber(url.searchParams.get("n"));
        text = what === "go" ? sayDistance(st, found.course, pos) : what === "shot" ? sayShot(st, found.course, pos, now) : sayScore(st, found.course, pos, n);
      }
    } catch (e) {
      console.error(e);
      return say("The course map did not load. Try again.");
    }
    await this.ctx.storage.put("state", st);
    return say(text);
  }
  async findCourse(st, pos) {
    const own = await this.ctx.storage.get("course");
    const { courses } = await data(this.env, "index.json");
    const near = courses.filter((c) => !c.approx).map((c) => ({ c, d: haversine(pos, c) })).sort((a, b) => a.d - b.d);
    const picks = near.filter((x) => x.d < 3500).slice(0, 5).map((x) => x.c);
    const all = await Promise.all(picks.map(async (entry) => ({ entry, course: fillHoles(unpackCourse(entry.holes || entry.greens ? await data(this.env, `${entry.id}.json`) : []), entry.of) })));
    all.forEach((x) => {
      x.course.name = x.entry.name;
    });
    if (own?.holes?.length && !all.some((x) => x.entry.name === own.name)) all.push({ entry: { id: `own:${own.name}`, name: own.name, ...own.holes.find((h) => h.line.length)?.line[0] || { lat: 0, lon: 0 } }, course: own });
    const ranked = all.map((x) => ({ ...x, d: offCourse(x.course, x.entry, pos) })).filter((x) => x.d < 1200).sort((a, b) => a.d - b.d);
    const stay = ranked.find((x) => x.entry.id === st.round?.id && x.d < 300);
    if (stay || ranked[0]) return stay || ranked[0];
    const d = near[0].d / 1e3;
    return { text: d < 300 ? `Connected. You are not on a course. The closest is ${near[0].c.name}, ${Math.round(d)} kilometres away.` : "Connected. Your watch works. You are not on a course right now." };
  }
  // the app sends units, club distances and marked greens, and gets back shots, scores and greens found by the watch
  async sync(req, st) {
    if (req.method === "POST") {
      const raw = await req.text();
      if (raw.length > 9e5) return json({ error: "too big" }, 413);
      let b;
      try {
        b = JSON.parse(raw);
      } catch {
        return json({ error: "bad json" }, 400);
      }
      if (b.units === "m" || b.units === "yd") st.units = b.units;
      const good = /* @__PURE__ */ __name((p) => p && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180, "good");
      if (Array.isArray(b.bag)) st.bag = b.bag.filter((c) => /^[A-Za-z0-9]{2,6}$/.test(c?.club) && c.carry > 0 && c.carry < 400).slice(0, 14).map((c) => ({ club: c.club, carry: +c.carry }));
      if (b.greens && typeof b.greens === "object") {
        for (const [k, p] of Object.entries(b.greens).slice(0, 3e3)) if (good(p) && k.length < 120) st.greens[k] = { lat: +p.lat, lon: +p.lon };
      }
      if (b.course?.name && Array.isArray(b.course.holes) && b.course.holes.length <= 60 && b.course.holes.every((h) => Array.isArray(h.line))) await this.ctx.storage.put("course", { name: String(b.course.name).slice(0, 100), holes: b.course.holes });
      await this.ctx.storage.put("state", st);
    }
    return json({ ok: true, last: st.last || null, round: st.round, rounds: st.rounds, shots: st.shots, greens: st.greens });
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-eZtdiz/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-eZtdiz/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  Player,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
