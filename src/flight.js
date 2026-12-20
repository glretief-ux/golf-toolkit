// Ball flight physics and camera-based trajectory fitting. Pure functions, no DOM.
// World frame: origin at the ball, x down-range (target line), y up, z to the golfer's right.
export const BALL_D = 0.04267;       // regulation ball diameter, m
const MASS = 0.04593, RADIUS = BALL_D / 2, AREA = Math.PI * RADIUS * RADIUS, RHO = 1.2, G = 9.80665;

// Typical launch numbers per club, used as soft priors when the camera cannot see them directly.
export const CLUB_PRIORS = {
  Driver: { speed: 62, launch: 12, back: 2600 }, '3W': { speed: 58, launch: 11, back: 3300 }, '5W': { speed: 55, launch: 12, back: 4200 },
  '4i': { speed: 50, launch: 13, back: 4600 }, '5i': { speed: 48, launch: 14, back: 5200 }, '6i': { speed: 46, launch: 15, back: 5900 },
  '7i': { speed: 44, launch: 17, back: 6500 }, '8i': { speed: 42, launch: 19, back: 7300 }, '9i': { speed: 40, launch: 21, back: 8000 },
  PW: { speed: 37, launch: 24, back: 8600 }, GW: { speed: 34, launch: 26, back: 9000 }, SW: { speed: 31, launch: 28, back: 9200 }, LW: { speed: 28, launch: 30, back: 9300 },
};

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/* ---------- simulation ---------- */

// speed m/s, launch and azimuth degrees (azimuth + = right), back/side spin rpm (side + = curves right).
// Returns samples [{t, x, y, z}] until landing.
export function simulateFlight({ speed, launch, azimuth = 0, back = 2600, side = 0, dt = 0.01, maxT = 9 }) {
  const L = rad(launch), A = rad(azimuth);
  let p = [0, 0, 0];
  let v = [speed * Math.cos(L) * Math.cos(A), speed * Math.sin(L), speed * Math.cos(L) * Math.sin(A)];
  const r = [-Math.sin(A), 0, Math.cos(A)];
  const w0 = (rpm) => (rpm * 2 * Math.PI) / 60;
  const out = [{ t: 0, x: 0, y: 0, z: 0 }];
  for (let t = 0; t < maxT; t += dt) {
    const decay = Math.exp(-t / 25);
    const wb = w0(back) * decay, ws = w0(side) * decay;
    const om = [r[0] * wb, -ws + r[1] * wb, r[2] * wb]; // backspin about r, sidespin about -y
    const sp = Math.hypot(v[0], v[1], v[2]);
    const S = (RADIUS * Math.hypot(...om)) / sp;
    const cl = Math.min(0.32, 1.6 * S), cd = 0.225;
    const q = (0.5 * RHO * AREA * sp) / MASS;
    const cross = [om[1] * v[2] - om[2] * v[1], om[2] * v[0] - om[0] * v[2], om[0] * v[1] - om[1] * v[0]];
    const cn = Math.hypot(...cross) || 1;
    const a = [
      -cd * q * v[0] + cl * q * sp * (cross[0] / cn),
      -cd * q * v[1] + cl * q * sp * (cross[1] / cn) - G,
      -cd * q * v[2] + cl * q * sp * (cross[2] / cn),
    ];
    const np = [p[0] + v[0] * dt, p[1] + v[1] * dt, p[2] + v[2] * dt];
    v = [v[0] + a[0] * dt, v[1] + a[1] * dt, v[2] + a[2] * dt];
    if (np[1] < 0 && t > 0.05) {
      const f = p[1] / (p[1] - np[1]);
      out.push({ t: t + dt * f, x: p[0] + (np[0] - p[0]) * f, y: 0, z: p[2] + (np[2] - p[2]) * f });
      break;
    }
    p = np;
    out.push({ t: t + dt, x: p[0], y: p[1], z: p[2] });
  }
  return out;
}

export function flightSummary(params) {
  const s = simulateFlight(params);
  const end = s[s.length - 1];
  const apex = Math.max(...s.map((q) => q.y));
  const straight = simulateFlight({ ...params, side: 0 });
  const se = straight[straight.length - 1];
  const startLineZ = Math.tan(rad(params.azimuth || 0)) * end.x;
  return {
    carry: Math.hypot(end.x, end.z), carryX: end.x, offline: end.z, apex, time: end.t,
    curve: end.z - startLineZ,          // metres of curvature relative to the start line, + = right
    curveNoSide: se.z - startLineZ,
    samples: s,
  };
}

/* ---------- camera model ---------- */

// view: 'behind' (camera on the target line behind the ball) or 'side' (camera at 90 degrees, on the golfer's left).
export function makeCamera({ view, distance, f, w, h, ballPx }) {
  const psi = view === 'side' ? Math.PI / 2 : 0;
  const F = [Math.cos(psi), 0, Math.sin(psi)], R = [-Math.sin(psi), 0, Math.cos(psi)];
  const cx = w / 2, cy = h / 2;
  const xc = (distance * (ballPx.u - cx)) / f;         // ball offset to the camera's right
  const yc = (distance * (cy - ballPx.v)) / f;          // ball offset above the camera axis (negative: below)
  const C = [-(xc * R[0] + yc * 0 + distance * F[0]), -yc, -(xc * R[2] + distance * F[2])];
  const project = (P) => {
    const d = [P[0] - C[0], P[1] - C[1], P[2] - C[2]];
    const zc = d[0] * F[0] + d[2] * F[2];
    if (zc <= 0.1) return null;
    return { u: cx + (f * (d[0] * R[0] + d[2] * R[2])) / zc, v: cy - (f * d[1]) / zc };
  };
  return { project, C, F, R, cx, cy, f };
}

export const focalFromFov = (w, fovDeg) => w / 2 / Math.tan(rad(fovDeg) / 2);

/* ---------- optimiser ---------- */

function nelderMead(fn, x0, step, iters = 220) {
  const n = x0.length;
  let pts = [x0.slice()];
  for (let i = 0; i < n; i++) { const p = x0.slice(); p[i] += step[i]; pts.push(p); }
  let vals = pts.map(fn);
  for (let it = 0; it < iters; it++) {
    const idx = vals.map((_, i) => i).sort((a, b) => vals[a] - vals[b]);
    pts = idx.map((i) => pts[i]); vals = idx.map((i) => vals[i]);
    const c = Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += pts[i][j] / n;
    const worst = pts[n];
    const along = (k) => c.map((cj, j) => cj + k * (worst[j] - cj));
    const xr = along(-1), fr = fn(xr);
    if (fr < vals[0]) {
      const xe = along(-2), fe = fn(xe);
      if (fe < fr) { pts[n] = xe; vals[n] = fe; } else { pts[n] = xr; vals[n] = fr; }
    } else if (fr < vals[n - 1]) { pts[n] = xr; vals[n] = fr; } else {
      const xc = along(fr < vals[n] ? -0.5 : 0.5), fc = fn(xc);
      if (fc < Math.min(fr, vals[n])) { pts[n] = xc; vals[n] = fc; } else {
        for (let i = 1; i <= n; i++) { pts[i] = pts[0].map((p0, j) => p0 + 0.5 * (pts[i][j] - p0)); vals[i] = fn(pts[i]); }
      }
    }
  }
  const b = vals.indexOf(Math.min(...vals));
  return { x: pts[b], f: vals[b] };
}

const BOUNDS = { speed: [15, 95], launch: [0, 50], azimuth: [-30, 30], back: [500, 10000], side: [-4000, 4000], tl: [0, 0.3] };
const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));

// obs: [{t, u, v}] pixel detections, t seconds from the first detection. Returns best-fit shot or null.
export function fitShot({ obs, camera, club = 'Driver' }) {
  if (obs.length < 5) return null;
  const prior = CLUB_PRIORS[club] || CLUB_PRIORS.Driver;
  const sig = 1.6; // pixel noise
  const cost = (q) => {
    const x = { speed: clamp(q[0], BOUNDS.speed), launch: clamp(q[1], BOUNDS.launch), azimuth: clamp(q[2], BOUNDS.azimuth), back: clamp(q[3], BOUNDS.back), side: clamp(q[4], BOUNDS.side), tl: clamp(q[5], BOUNDS.tl) };
    const pen = Math.abs(q[0] - x.speed) / 5 + Math.abs(q[1] - x.launch) + Math.abs(q[2] - x.azimuth) + Math.abs(q[3] - x.back) / 500 + Math.abs(q[4] - x.side) / 500 + Math.abs(q[5] - x.tl) * 50;
    const tEnd = obs[obs.length - 1].t + x.tl + 0.05;
    const sim = simulateFlight({ ...x, dt: 0.02, maxT: Math.min(9, tEnd) });
    let e = 0;
    for (const o of obs) {
      const tt = o.t + x.tl;
      let k = Math.min(sim.length - 1, Math.max(0, Math.floor(tt / 0.02)));
      const a = sim[k], b = sim[Math.min(k + 1, sim.length - 1)];
      const f = b.t > a.t ? Math.min(1, Math.max(0, (tt - a.t) / (b.t - a.t))) : 0;
      const P = [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f];
      const px = camera.project(P);
      if (!px) { e += 400; continue; }
      const d2 = ((px.u - o.u) ** 2 + (px.v - o.v) ** 2) / (sig * sig);
      e += d2 < 9 ? d2 : 6 * Math.sqrt(d2) - 9; // Huber
    }
    // soft priors: spin and launch are only weakly visible to a phone camera
    e += ((x.back - prior.back) / 2500) ** 2 * 2 + (x.side / 1800) ** 2 * 2 + ((x.launch - prior.launch) / 18) ** 2 + ((x.speed - prior.speed) / 30) ** 2;
    return e + pen * 5;
  };
  let best = null;
  for (const sp of [prior.speed * 0.7, prior.speed, prior.speed * 1.25]) {
    for (const la of [prior.launch * 0.6, prior.launch * 1.4]) {
      const r = nelderMead(cost, [sp, la, 0, prior.back, 0, 0.05], [8, 4, 3, 1200, 600, 0.05]);
      if (!best || r.f < best.f) best = r;
    }
  }
  const x = { speed: clamp(best.x[0], BOUNDS.speed), launch: clamp(best.x[1], BOUNDS.launch), azimuth: clamp(best.x[2], BOUNDS.azimuth), back: clamp(best.x[3], BOUNDS.back), side: clamp(best.x[4], BOUNDS.side), tl: clamp(best.x[5], BOUNDS.tl) };
  const s = flightSummary(x);
  // residual in pixels
  let sse = 0, n = 0;
  for (const o of obs) {
    const tt = o.t + x.tl; const idx = Math.min(s.samples.length - 1, Math.round(tt / 0.01));
    const q = s.samples[Math.max(0, idx)]; const px = camera.project([q.x, q.y, q.z]);
    if (px) { sse += (px.u - o.u) ** 2 + (px.v - o.v) ** 2; n++; }
  }
  const rms = n ? Math.sqrt(sse / n) : 99;
  const confidence = obs.length >= 14 && rms < 2.5 ? 'high' : obs.length >= 8 && rms < 4.5 ? 'medium' : 'low';
  return { ...x, ...s, rms, confidence, points: obs.length };
}

export function shapeLabel(curveM, hand = 'right') {
  const dir = hand === 'right' ? curveM : -curveM; // + means the "fade" direction for this golfer
  if (Math.abs(curveM) < 3) return 'Straight';
  const mag = Math.abs(curveM) > 18 ? (dir > 0 ? 'Slice' : 'Hook') : dir > 0 ? 'Fade' : 'Draw';
  return mag;
}

export const toMph = (ms) => ms * 2.23694;
