// Swing analysis from pose landmarks (MediaPipe Pose, 33 points). Pure functions, no DOM.
// frames: [{t, p: [{x,y}] image landmarks (0..1), w: [{x,y,z}] world landmarks in metres (optional)}]
export const LM = { nose: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnk: 27, rAnk: 28 };

const deg = (r) => (r * 180) / Math.PI;
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

function angle3(a, b, c) { // angle at b in 3D, degrees
  const u = [a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0)], v = [c.x - b.x, c.y - b.y, (c.z || 0) - (b.z || 0)];
  const d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  return deg(Math.acos(Math.max(-1, Math.min(1, d / (Math.hypot(...u) * Math.hypot(...v) || 1)))));
}

function grade(v, good, ok) { // good/ok are [lo, hi]
  if (v >= good[0] && v <= good[1]) return 'good';
  if (v >= ok[0] && v <= ok[1]) return 'ok';
  return 'work';
}

export function analyseSwing(frames, { view = 'face', hand = 'right', aspect = 9 / 16 } = {}) {
  const n = frames.length;
  if (n < 12) return { error: 'Too few frames. Record the whole swing, about 3 seconds.' };
  // isotropic image coordinates (height units)
  const P = frames.map((f) => f.p.map((q) => ({ x: q.x * aspect, y: q.y })));
  const lead = hand === 'right' ? 'l' : 'r', trail = hand === 'right' ? 'r' : 'l';
  const L = (name, i) => P[i][LM[lead + name]];
  const T = (name, i) => P[i][LM[trail + name]];
  const hands = P.map((q) => mid(q[LM.lWr], q[LM.rWr]));
  const shMid = P.map((q) => mid(q[LM.lSh], q[LM.rSh]));
  const hipMid = P.map((q) => mid(q[LM.lHip], q[LM.rHip]));
  const a0 = Math.max(3, Math.min(8, Math.floor(n / 6)));
  const torso = median(shMid.slice(0, a0).map((s, i) => dist(s, hipMid[i]))) || 0.2;
  const shW0 = median(P.slice(0, a0).map((q) => dist(q[LM.lSh], q[LM.rSh]))) || 0.1;
  const base = { x: median(hands.slice(0, a0).map((h) => h.x)), y: median(hands.slice(0, a0).map((h) => h.y)) };

  // smooth hand path and compute speed in torso lengths per second
  const sm = hands.map((h, i) => {
    const a = hands[Math.max(0, i - 1)], b = hands[Math.min(n - 1, i + 1)];
    return { x: (a.x + h.x + b.x) / 3, y: (a.y + h.y + b.y) / 3 };
  });
  const speed = sm.map((h, i) => {
    if (i === 0) return 0;
    const dt = Math.max(1e-3, frames[i].t - frames[i - 1].t);
    return dist(h, sm[i - 1]) / dt / torso;
  });
  const start = sm.findIndex((h, i) => i >= a0 && dist(h, base) > 0.15 * torso);
  if (start < 0) return { error: 'No swing found. Start still at address, then swing.' };
  let pk = start + 1;
  for (let i = start + 1; i < n; i++) if (speed[i] > speed[pk]) pk = i;
  let top = start;
  for (let i = start; i <= pk; i++) if (sm[i].y < sm[top].y) top = i; // smaller y = higher in the image
  const impact = pk;
  let finish = impact;
  for (let i = impact; i < n; i++) if (sm[i].y < sm[finish].y) finish = i;
  if (top - start < 3 || impact - top < 2) return { error: 'Could not find the top of the backswing. Film the full swing from address to finish.' };

  const tAt = (i) => frames[i].t;
  const back = tAt(top) - tAt(start), down = tAt(impact) - tAt(top);
  const tempo = back / down;
  const phases = { address: 0, start, top, impact, finish };
  const metrics = [];
  const add = (m) => metrics.push(m);

  add({ key: 'tempo', label: 'Tempo (back : down)', value: tempo, display: `${tempo.toFixed(1)} : 1`, status: grade(tempo, [2.5, 3.5], [2, 4.2]),
    tip: tempo > 3.5 ? 'Backswing is slow compared with your downswing. Start the downswing a touch earlier, smoothly.' : tempo < 2.5 ? 'Downswing is slow or the backswing is rushed. Take the club back more slowly.' : 'Tempo is close to the classic 3 to 1.' });
  add({ key: 'times', label: 'Backswing / downswing (clip time)', value: back, display: `${back.toFixed(2)} s / ${down.toFixed(2)} s`, status: 'info', tip: '' });

  const W = (name, i) => frames[i].w && frames[i].w[LM[name]];
  if (frames[0].w) {
    const elbowTop = angle3(W(lead + 'Sh', top), W(lead + 'El', top), W(lead + 'Wr', top));
    add({ key: 'leadArm', label: 'Lead arm at the top', value: elbowTop, display: `${Math.round(elbowTop)}°`, status: grade(elbowTop, [155, 180], [138, 155]),
      tip: 'Keep the lead arm longer at the top. A bent lead arm shortens the arc and costs power.' });
    const kneeA = angle3(W(lead + 'Hip', 0), W(lead + 'Knee', 0), W(lead + 'Ank', 0));
    const flex = 180 - kneeA;
    add({ key: 'kneeFlex', label: 'Knee flex at address', value: flex, display: `${Math.round(flex)}°`, status: grade(flex, [12, 32], [6, 42]),
      tip: flex < 12 ? 'Stand with a little more knee flex. Soft knees give you balance.' : 'Reduce the knee bend a little so you stay tall through the swing.' });
    const spine = (i) => {
      const s = W('lSh', i), s2 = W('rSh', i), h = W('lHip', i), h2 = W('rHip', i);
      const v = { x: (s.x + s2.x) / 2 - (h.x + h2.x) / 2, y: (s.y + s2.y) / 2 - (h.y + h2.y) / 2, z: (s.z + s2.z) / 2 - (h.z + h2.z) / 2 };
      return deg(Math.acos(Math.min(1, Math.abs(v.y) / Math.hypot(v.x, v.y, v.z))));
    };
    const sa = spine(0), si = spine(impact);
    add({ key: 'spine', label: 'Spine tilt at address', value: sa, display: `${Math.round(sa)}°`, status: grade(sa, [20, 42], [12, 50]),
      tip: sa < 20 ? 'Bend a little more from the hips so the arms hang under the shoulders.' : 'Stand a bit taller. Too much bend makes it hard to rotate.' });
    const ch = Math.abs(si - sa);
    add({ key: 'spineHold', label: 'Spine angle kept to impact', value: ch, display: `${ch.toFixed(0)}° change`, status: grade(ch, [0, 8], [0, 15]),
      tip: 'Your posture changes before impact. Keep your chest over the ball and feel your seat stay back.' });
  }

  const sw = (i) => dist(P[i][LM.lSh], P[i][LM.rSh]);
  const hw = (i) => dist(P[i][LM.lHip], P[i][LM.rHip]);
  const turn = (w0, w1) => deg(Math.acos(Math.max(0, Math.min(1, w1 / w0))));
  const targetDir = (hand === 'right' ? 1 : -1); // face-on: the target is to the image right for a right hander
  if (view === 'face') {
    const st = turn(shW0, sw(top)), ht = turn(median(P.slice(0, a0).map((q) => dist(q[LM.lHip], q[LM.rHip]))) || 0.08, hw(top));
    add({ key: 'shoulder', label: 'Shoulder turn (estimate)', value: st, display: `${Math.round(st)}°`, status: grade(st, [75, 110], [55, 120]),
      tip: 'Turn your shoulders further on the way back. Let the lead shoulder work under your chin.' });
    add({ key: 'hip', label: 'Hip turn (estimate)', value: ht, display: `${Math.round(ht)}°`, status: grade(ht, [30, 55], [20, 65]),
      tip: ht > 55 ? 'Your hips turn a lot. Restrict them a little to build more coil against the shoulders.' : 'Let the hips turn a little more so the lower body supports the turn.' });
    add({ key: 'xfactor', label: 'Shoulder minus hip turn', value: st - ht, display: `${Math.round(st - ht)}°`, status: grade(st - ht, [30, 60], [18, 70]),
      tip: 'More separation between shoulders and hips stores power. Turn the shoulders more than the hips.' });
    const sway = ((hipMid[top].x - hipMid[0].x) * -targetDir) / shW0; // + = away from target
    add({ key: 'sway', label: 'Sway in the backswing', value: sway, display: `${(sway * 100).toFixed(0)}% of shoulder width`, status: grade(sway, [-0.1, 0.18], [-0.2, 0.32]),
      tip: sway > 0.18 ? 'Your hips slide away from the target. Turn around a steady right hip instead of sliding.' : 'Your hips move toward the target too early on the way back. Load into your trail side.' });
    const slide = ((hipMid[impact].x - hipMid[0].x) * targetDir) / shW0;
    add({ key: 'shift', label: 'Weight shift to target by impact', value: slide, display: `${(slide * 100).toFixed(0)}% of shoulder width`, status: grade(slide, [0.1, 0.6], [0, 0.8]),
      tip: 'Move your hips toward the target as you start down. Finish with your weight on the lead foot.' });
    const head = Math.abs(P[top][LM.nose].x - P[0][LM.nose].x) / shW0;
    add({ key: 'head', label: 'Head movement to the top', value: head, display: `${(head * 100).toFixed(0)}% of shoulder width`, status: grade(head, [0, 0.25], [0, 0.45]),
      tip: 'Keep your head steadier. Pick a spot behind the ball and keep your eyes there.' });
  } else {
    const dir = Math.sign(hands[0].x - hipMid[0].x) || 1; // toward the ball
    const ext = ((hipMid[impact].x - hipMid[0].x) * dir) / torso;
    add({ key: 'extension', label: 'Hips toward the ball (early extension)', value: ext, display: `${(ext * 100).toFixed(0)}% of torso`, status: grade(ext, [-0.3, 0.12], [-0.4, 0.22]),
      tip: 'Your hips move toward the ball in the downswing. Keep your buttocks back and let the hips turn instead of thrust.' });
    const head = (P[impact][LM.nose].y - P[0][LM.nose].y) / torso;
    add({ key: 'headHeight', label: 'Head height change to impact', value: head, display: `${(head * 100).toFixed(0)}% of torso`, status: grade(Math.abs(head), [0, 0.1], [0, 0.2]),
      tip: 'Your head rises or dips. Stay in your posture through the strike.' });
    const sp = (i) => Math.atan2(Math.abs(shMid[i].x - hipMid[i].x), Math.abs(shMid[i].y - hipMid[i].y));
    const ch = Math.abs(deg(sp(impact) - sp(0)));
    add({ key: 'spineImg', label: 'Spine tilt change to impact', value: ch, display: `${ch.toFixed(0)}°`, status: grade(ch, [0, 8], [0, 15]),
      tip: 'Keep the spine angle you set at address. Stay bent over the ball through impact.' });
  }
  const peak = speed[impact];
  add({ key: 'handSpeed', label: 'Peak hand speed', value: peak, display: `${peak.toFixed(1)} torso lengths per second`, status: 'info', tip: '' });

  const scored = metrics.filter((m) => m.status !== 'info');
  const pts = { good: 100, ok: 65, work: 30 };
  const score = Math.round(scored.reduce((s, m) => s + pts[m.status], 0) / scored.length);
  const tips = scored.filter((m) => m.status === 'work').map((m) => m.tip).slice(0, 3);
  if (!tips.length) tips.push(...scored.filter((m) => m.status === 'ok').map((m) => m.tip).slice(0, 2));
  return { score, metrics, tips, phases, times: { start: tAt(start), top: tAt(top), impact: tAt(impact), finish: tAt(finish) }, backTime: back, downTime: down, tempo };
}
