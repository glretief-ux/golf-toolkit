// What the watch says. Pure functions: a saved state and a position go in, the state is updated and a sentence comes out.
import { haversine, greenDistances, centroid, bearing, recommendClub, toYards } from '../src/core.js';
import { toHoleLine, pointInPolygon } from '../src/osm.js';

const HOUR = 3600e3;
const NAMES = { Driver: 'Driver', '3W': '3 wood', '5W': '5 wood', PW: 'Pitching wedge', GW: 'Gap wedge', SW: 'Sand wedge', LW: 'Lob wedge' };
export const clubName = (c) => NAMES[c] || c.replace(/^(\d)i$/, '$1 iron');
export const newState = () => ({ units: 'm', bag: [], greens: {}, shots: [], rounds: [], round: null, hole: null, mark: null, seen: 0 });

// A phone set to South African or Belgian style sends -33,99 where others send -33.99.
export function readNumber(v) {
  const m = String(v ?? '').replace(/[\u2212\u2013]/g, '-').replace(/[\s\u00a0\u202f\u200e]/g, '').match(/^-?\d+(?:[.,]\d+)?/);
  return m && m[0].length === String(v).replace(/[\s\u00a0\u202f\u200e°]/g, '').length ? parseFloat(m[0].replace(',', '.')) : null;
}

const dist = (st, m) => Math.round(st.units === 'yd' ? toYards(m) : m);
const unitWord = (st) => (st.units === 'yd' ? 'yards' : 'metres');
const gkey = (course, h) => `${course.name}#${h.ref ?? course.holes.indexOf(h) + 1}`;
export function greenOf(st, course, h) {
  if (h.green) return { polygon: h.green, at: centroid(h.green) };
  const g = st.greens[gkey(course, h)];
  if (g) return { at: g, marked: true };
  return h.line.length ? { at: h.line[h.line.length - 1] } : null;
}

// How far is this position from the course itself? Used to pick between courses that lie next to each other.
export const offCourse = (course, entry, pos) => {
  const d = Math.min(...course.holes.map((h) => toHoleLine(pos, h.line)));
  return Number.isFinite(d) ? d : Math.max(0, haversine(pos, entry) - 600);
};

export function startRound(st, entry, now) {
  if (st.round && st.round.id === entry.id && now - st.seen < 5 * HOUR) { st.seen = now; return; }
  if (st.round && Object.keys(st.round.scores).length) st.rounds = [...st.rounds, st.round].slice(-10);
  st.round = { id: entry.id, name: entry.name, start: now, scores: {} }; st.hole = null; st.mark = null; st.seen = now;
}

// The hole being played. Prefers to stay on the current hole, so a ball on the neighbouring fairway does not confuse it.
export function pickHole(st, course, pos) {
  const known = course.holes.map((h) => {
    const g = greenOf(st, course, h);
    let d = toHoleLine(pos, h.line);
    if (!h.line.length && g) d = Math.min(d, haversine(pos, g.at) * 0.5);
    if (h.ref === st.hole) d -= 35;
    return { h, d };
  });
  const current = course.holes.find((h) => h.ref === st.hole);
  if (current && !current.line.length) return current; // an unmapped hole: only a score moves on from it
  const best = known.sort((a, b) => a.d - b.d)[0];
  if (Number.isFinite(best.d) && best.h.line.length && best.d < 400) return best.h;
  return current || course.holes[0];
}

function holeText(st, course, h, pos) {
  const g = greenOf(st, course, h), head = `Hole ${h.ref ?? course.holes.indexOf(h) + 1}${h.par ? `, par ${h.par}` : ''}.`;
  if (!g) return `${head} Green not known yet. Enter your score while you stand on it and I will remember it.`;
  if (g.polygon && pointInPolygon(pos, g.polygon)) return `${head} You are on the green, ${dist(st, haversine(pos, g.at))} ${unitWord(st)} from the middle.`;
  const d = g.polygon ? greenDistances(pos, g.polygon) : { center: haversine(pos, g.at) };
  const club = d.center > 30 && d.center < 260 ? recommendClub(d.center, st.bag) : null;
  const say = g.polygon ? `Front ${dist(st, d.front)}, centre ${dist(st, d.center)}, back ${dist(st, d.back)}.` : `${dist(st, d.center)} ${unitWord(st)} to the green.`;
  return `${head} ${say}${club ? ` ${clubName(club.club)}.` : ''}`;
}

export function sayDistance(st, course, pos) {
  const h = pickHole(st, course, pos); st.hole = h.ref ?? st.hole;
  return holeText(st, course, h, pos);
}

// Press once at every ball, before the shot. Each press closes the previous shot and starts the next.
export function sayShot(st, course, pos, now) {
  const before = st.hole, h = pickHole(st, course, pos); st.hole = h.ref ?? st.hole;
  const g = greenOf(st, course, h), last = st.mark;
  let said = 'Ball marked.';
  if (last && last.hole === st.hole && before === st.hole && now - last.t < 0.75 * HOUR) {
    const d = haversine(last, pos);
    if (d < 8) said = 'Ball marked again.';
    else if (d < 350) {
      let offline = 0;
      if (g) { const a = ((bearing(last, pos) - bearing(last, g.at) + 540) % 360) - 180; offline = Math.sin((a * Math.PI) / 180) * d; }
      const shot = { id: `w${last.t.toString(36)}`, club: last.club || '7i', carry: Math.round(d * 10) / 10, offline: Math.round(offline * 10) / 10, t: now, hole: st.hole, sure: false };
      st.shots = [...st.shots, shot].slice(-300);
      said = `${dist(st, d)} ${unitWord(st)}${last.club ? ` with ${clubName(last.club)}` : ''}.`;
    }
  }
  const left = g ? haversine(pos, g.at) : null;
  const club = left != null && left > 30 ? (left < 260 ? recommendClub(left, st.bag) : [...st.bag].sort((a, b) => b.carry - a.carry)[0]) : null;
  st.mark = { lat: pos.lat, lon: pos.lon, t: now, hole: st.hole, club: club?.club || null };
  return `${said}${left != null ? ` ${dist(st, left)} to go.` : ''}${club ? ` ${clubName(club.club)}.` : ''}`;
}

const total = (r, course) => {
  let n = 0, par = 0, all = true;
  for (const [ref, s] of Object.entries(r.scores)) { n += s; const p = course.holes.find((h) => h.ref === +ref)?.par; if (p) par += p; else all = false; }
  return { n, diff: all ? n - par : null };
};
const toPar = (d) => (d === 0 ? 'level par' : `${Math.abs(d)} ${d > 0 ? 'over' : 'under'}`);

export function sayScore(st, course, pos, n) {
  if (!Number.isInteger(n) || n < 1 || n > 20) return 'Say or type a score from 1 to 20.';
  // the hole whose green you stand on (also when you correct the score you just gave), otherwise the hole being played
  const near = course.holes.map((h) => ({ h, g: greenOf(st, course, h) })).filter((x) => x.g && (x.h.green || x.g.marked))
    .map((x) => ({ h: x.h, d: haversine(pos, x.g.at) })).sort((a, b) => a.d - b.d)[0];
  const current = course.holes.find((h) => h.ref === st.hole);
  const h = near && near.d < (near.h.green ? 45 : 25) ? near.h : current || pickHole(st, course, pos);
  let learned = '';
  if (!h.green && !st.greens[gkey(course, h)]) { st.greens[gkey(course, h)] = { lat: pos.lat, lon: pos.lon }; learned = ' Green remembered.'; }
  const again = st.round.scores[h.ref] != null;
  st.round.scores[h.ref] = n; st.mark = null;
  const refs = course.holes.map((x) => x.ref), next = refs[(refs.indexOf(h.ref) + 1) % refs.length];
  st.hole = next;
  const t = total(st.round, course), played = Object.keys(st.round.scores).length;
  const d = h.par ? n - h.par : null, word = { '-2': 'eagle', '-1': 'birdie', 0: 'par', 1: 'bogey', 2: 'double bogey' }[d];
  const sum = `${t.n}${t.diff == null ? '' : `, ${toPar(t.diff)}`}`;
  return `Hole ${h.ref}: ${n}${word ? `, ${word}` : ''}${again ? ', corrected' : ''}.${learned} ${played >= refs.length ? `Round finished: ${sum}. Well played.` : `Total ${sum} after ${played}.`}`;
}
