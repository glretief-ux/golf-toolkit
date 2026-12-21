// The small server behind the Apple Watch shortcuts. Runs on a free Cloudflare account.
// Every player has a private link with a random key. Each key has its own storage; there is nothing else to set up.
import { DurableObject } from 'cloudflare:workers';
import { haversine } from '../src/core.js';
import { unpackCourse, fillHoles } from '../src/courses.js';
import { newState, readNumber, offCourse, startRound, sayDistance, sayShot, sayScore } from './logic.js';

const MAX_PLAYERS = 8;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'cache-control': 'no-store' };
const say = (text, status = 200) => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...CORS } });
const json = (data, status = 200) => Response.json(data, { status, headers: CORS });
const memory = new Map(); // course files already read by this server
async function data(env, file) {
  if (memory.has(file)) return memory.get(file);
  const r = await fetch(`${env.DATA}/${file}`, { cf: { cacheTtl: 86400, cacheEverything: true } });
  if (!r.ok) throw new Error('data');
  const j = await r.json();
  if (memory.size > 30) memory.clear();
  memory.set(file, j);
  return j;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const m = new URL(req.url).pathname.match(/^\/w\/([a-z0-9]{20,40})\/(go|shot|score|state)$/);
    if (!m) return say('Golf Toolkit watch server is running.', new URL(req.url).pathname === '/' ? 200 : 404);
    const door = env.PLAYERS.get(env.PLAYERS.idFromName('door'));
    if (!(await door.admit(m[1]))) return say('This server is full.', 403);
    return env.PLAYERS.get(env.PLAYERS.idFromName(`p:${m[1]}`)).fetch(req);
  },
};

export class Player extends DurableObject {
  // keeps strangers from filling up someone else's free account
  async admit(key) {
    const keys = (await this.ctx.storage.get('keys')) || [];
    if (keys.includes(key)) return true;
    if (keys.length >= MAX_PLAYERS) return false;
    await this.ctx.storage.put('keys', [...keys, key]);
    return true;
  }

  async fetch(req) {
    // one request at a time, so two quick presses cannot overwrite each other
    this.queue = (this.queue || Promise.resolve()).then(() => this.answer(req), () => this.answer(req));
    return this.queue;
  }

  async answer(req) {
    const url = new URL(req.url), what = url.pathname.split('/').pop();
    const st = { ...newState(), ...(await this.ctx.storage.get('state')) };
    if (what === 'state') return this.sync(req, st);
    const pos = { lat: readNumber(url.searchParams.get('lat')), lon: readNumber(url.searchParams.get('lon')) };
    if (pos.lat == null || pos.lon == null || Math.abs(pos.lat) > 90 || Math.abs(pos.lon) > 180) {
      return say('The shortcut did not send your position. In the link, LAT must be the Latitude of Current Location, and LON the Longitude.');
    }
    const now = Date.now();
    st.last = { what, t: now };
    let text;
    try {
      const found = await this.findCourse(st, pos);
      if (!found.course) text = found.text;
      else {
        startRound(st, found.entry, now);
        const n = readNumber(url.searchParams.get('n'));
        text = what === 'go' ? sayDistance(st, found.course, pos) : what === 'shot' ? sayShot(st, found.course, pos, now) : sayScore(st, found.course, pos, n);
      }
    } catch (e) { console.error(e); return say('The course map did not load. Try again.'); }
    await this.ctx.storage.put('state', st);
    return say(text);
  }

  async findCourse(st, pos) {
    const own = await this.ctx.storage.get('course'); // the course open in the app, for courses outside South Africa
    const { courses } = await data(this.env, 'index.json');
    const near = courses.filter((c) => !c.approx).map((c) => ({ c, d: haversine(pos, c) })).sort((a, b) => a.d - b.d);
    const picks = near.filter((x) => x.d < 3500).slice(0, 5).map((x) => x.c);
    const all = await Promise.all(picks.map(async (entry) => ({ entry, course: fillHoles(unpackCourse(entry.holes || entry.greens ? await data(this.env, `${entry.id}.json`) : []), entry.of) })));
    all.forEach((x) => { x.course.name = x.entry.name; });
    if (own?.holes?.length && !all.some((x) => x.entry.name === own.name)) all.push({ entry: { id: `own:${own.name}`, name: own.name, ...(own.holes.find((h) => h.line.length)?.line[0] || { lat: 0, lon: 0 }) }, course: own });
    const ranked = all.map((x) => ({ ...x, d: offCourse(x.course, x.entry, pos) })).filter((x) => x.d < 1200).sort((a, b) => a.d - b.d);
    const stay = ranked.find((x) => x.entry.id === st.round?.id && x.d < 300);
    if (stay || ranked[0]) return stay || ranked[0];
    const d = near[0].d / 1000;
    return { text: d < 300 ? `Connected. You are not on a course. The closest is ${near[0].c.name}, ${Math.round(d)} kilometres away.` : 'Connected. Your watch works. You are not on a course right now.' };
  }

  // the app sends units, club distances and marked greens, and gets back shots, scores and greens found by the watch
  async sync(req, st) {
    if (req.method === 'POST') {
      const raw = await req.text();
      if (raw.length > 900000) return json({ error: 'too big' }, 413);
      let b; try { b = JSON.parse(raw); } catch { return json({ error: 'bad json' }, 400); }
      if (b.units === 'm' || b.units === 'yd') st.units = b.units;
      const good = (p) => p && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
      if (Array.isArray(b.bag)) st.bag = b.bag.filter((c) => /^[A-Za-z0-9]{2,6}$/.test(c?.club) && c.carry > 0 && c.carry < 400).slice(0, 14).map((c) => ({ club: c.club, carry: +c.carry }));
      if (b.greens && typeof b.greens === 'object') for (const [k, p] of Object.entries(b.greens).slice(0, 3000)) if (good(p) && k.length < 120) st.greens[k] = { lat: +p.lat, lon: +p.lon };
      if (b.course?.name && Array.isArray(b.course.holes) && b.course.holes.length <= 60 && b.course.holes.every((h) => Array.isArray(h.line))) await this.ctx.storage.put('course', { name: String(b.course.name).slice(0, 100), holes: b.course.holes });
      await this.ctx.storage.put('state', st);
    }
    return json({ ok: true, last: st.last || null, round: st.round, rounds: st.rounds, shots: st.shots, greens: st.greens });
  }
}
