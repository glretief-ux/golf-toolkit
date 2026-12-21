#!/usr/bin/env node
// Minimal dependency-free MCP server (stdio, newline-delimited JSON-RPC) exposing the golf toolkit.
// Add to Claude Code:  claude mcp add golf-toolkit -- node /path/to/golf-toolkit/mcp/server.js
import * as g from '../src/core.js';
import { searchCourses, fetchCourseFeatures } from '../src/osm.js';

const num = (d) => ({ type: 'number', description: d });
const arr = (d) => ({ type: 'array', description: d });

const TOOLS = [
  { name: 'score_differential', description: 'WHS score differential for a round.', schema: { adjustedGross: num('Adjusted gross score'), courseRating: num('Course rating'), slope: num('Slope rating'), pcc: num('Playing conditions calculation, default 0') }, required: ['adjustedGross', 'courseRating', 'slope'], run: (a) => ({ differential: g.scoreDifferential(a) }) },
  { name: 'handicap_index', description: 'WHS handicap index from up to 20 recent score differentials.', schema: { differentials: arr('List of score differentials') }, required: ['differentials'], run: (a) => ({ index: g.handicapIndex(a.differentials) }) },
  { name: 'course_handicap', description: 'Course and playing handicap for a tee.', schema: { index: num('Handicap index'), slope: num('Slope'), courseRating: num('Course rating'), par: num('Par'), allowance: num('Allowance 0-1, default 0.95') }, required: ['index', 'slope', 'courseRating', 'par'], run: (a) => { return { courseHandicap: g.courseHandicap(a), playingHandicap: g.playingHandicap(g.courseHandicapExact(a), a.allowance ?? 0.95) }; } },
  { name: 'strokes_per_hole', description: 'Strokes received on each hole.', schema: { playingHandicap: num('Playing handicap'), strokeIndexes: arr('Stroke index of each hole in order') }, required: ['playingHandicap', 'strokeIndexes'], run: (a) => ({ strokes: g.strokesPerHole(a.playingHandicap, a.strokeIndexes) }) },
  { name: 'score_round', description: 'Gross, net and Stableford totals. holes: [{par, si, gross}].', schema: { holes: arr('Hole objects with par, si, gross'), playingHandicap: num('Playing handicap'), courseHandicap: num('Course handicap, used for the adjusted gross score. Defaults to the playing handicap') }, required: ['holes', 'playingHandicap'], run: (a) => g.scoreRound({ holes: a.holes, playingHcp: a.playingHandicap, courseHcp: a.courseHandicap ?? a.playingHandicap }) },
  { name: 'distance_between', description: 'Distance (m and yards) and bearing between two GPS points.', schema: { from: { type: 'object', description: '{lat, lon}' }, to: { type: 'object', description: '{lat, lon}' } }, required: ['from', 'to'], run: (a) => { const m = g.haversine(a.from, a.to); return { metres: g.round1(m), yards: g.round1(g.toYards(m)), bearing: g.round1(g.bearing(a.from, a.to)) }; } },
  { name: 'green_distances', description: 'Front, centre and back distances (m) to a green polygon from a player position.', schema: { player: { type: 'object', description: '{lat, lon}' }, green: arr('Polygon as [{lat, lon}, ...]') }, required: ['player', 'green'], run: (a) => g.greenDistances(a.player, a.green) },
  { name: 'plays_like', description: 'Plays-like distance with elevation, temperature, wind and altitude.', schema: { distance: num('Metres'), elevationDelta: num('Metres, + uphill'), tempC: num('Temperature C'), windMs: num('Wind m/s'), windDir: { type: 'string', enum: ['head', 'tail', 'none'] }, altitudeM: num('Altitude m') }, required: ['distance'], run: (a) => ({ playsLikeMetres: g.playsLike(a) }) },
  { name: 'putt_read', description: 'Aim point and effective distance for a putt (simulated roll).', schema: { distance: num('Metres'), stimp: num('Stimp ft'), slopeAcross: num('% , + breaks left to right'), slopeAlong: num('% , + uphill') }, required: ['distance'], run: (a) => g.puttRead(a) },
  { name: 'shot_dispersion', description: 'Dispersion stats for shots [{carry, offline}] in metres.', schema: { shots: arr('Shots') }, required: ['shots'], run: (a) => g.dispersion(a.shots) },
  { name: 'recommend_club', description: 'Pick a club for a distance from average carries.', schema: { distance: num('Metres'), bag: arr('[{club, carry}]') }, required: ['distance', 'bag'], run: (a) => ({ club: g.recommendClub(a.distance, a.bag) }) },
  { name: 'search_courses', description: 'Find golf courses by name using OpenStreetMap.', schema: { query: { type: 'string' } }, required: ['query'], run: (a) => searchCourses(a.query) },
  { name: 'course_holes', description: 'Holes, greens and hazards around a course location (OpenStreetMap).', schema: { lat: num('Latitude'), lon: num('Longitude'), radius: num('Metres, default 1800') }, required: ['lat', 'lon'], run: async (a) => { const c = await fetchCourseFeatures(a); return { holes: c.holes.map((h) => ({ ref: h.ref, par: h.par, si: h.si, lengthM: Math.round(h.length), tee: h.tee, green: h.green })), hazards: c.hazards.length }; } },
];

const send = (o) => process.stdout.write(JSON.stringify(o) + '\n');

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return send({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'golf-toolkit', version: '1.0.0' } } });
  }
  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: { type: 'object', properties: t.schema, required: t.required } })) } });
  }
  if (method === 'tools/call') {
    const t = TOOLS.find((x) => x.name === params?.name);
    if (!t) return send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool' } });
    try {
      const out = await t.run(params.arguments || {});
      return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] } });
    } catch (e) {
      return send({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: String(e.message || e) }] } });
    }
  }
  if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (line) { try { handle(JSON.parse(line)); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); } }
  }
});
