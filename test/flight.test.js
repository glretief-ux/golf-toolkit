import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateFlight, flightSummary, makeCamera, focalFromFov, fitShot, shapeLabel } from '../src/flight.js';

test('driver carry is in a realistic range', () => {
  const s = flightSummary({ speed: 67, launch: 12, back: 2600 });
  assert.ok(s.carry > 200 && s.carry < 260, 'carry ' + s.carry);
  assert.ok(s.apex > 20 && s.apex < 45, 'apex ' + s.apex);
  assert.ok(s.time > 5 && s.time < 8, 'time ' + s.time);
});

test('7 iron carries about 140-170 m', () => {
  const s = flightSummary({ speed: 44, launch: 17, back: 6500 });
  assert.ok(s.carry > 120 && s.carry < 170, 'carry ' + s.carry);
});

test('sidespin curves the ball to the right and left', () => {
  const r = flightSummary({ speed: 60, launch: 13, back: 2800, side: 900 });
  const l = flightSummary({ speed: 60, launch: 13, back: 2800, side: -900 });
  assert.ok(r.offline > 5, 'fade ' + r.offline);
  assert.ok(l.offline < -5, 'draw ' + l.offline);
  assert.equal(shapeLabel(r.curve, 'right') === 'Fade' || shapeLabel(r.curve, 'right') === 'Slice', true);
  assert.equal(shapeLabel(l.curve, 'right') === 'Draw' || shapeLabel(l.curve, 'right') === 'Hook', true);
  assert.equal(shapeLabel(l.curve, 'left') === 'Fade' || shapeLabel(l.curve, 'left') === 'Slice', true);
});

function synth(view, truth) {
  const w = 1280, h = 720, f = focalFromFov(w, 65), dist = view === 'side' ? 12 : 5;
  // ball sits slightly below the image centre; camera height follows from that
  const camera = makeCamera({ view, distance: dist, f, w, h, ballPx: { u: view === 'side' ? w * 0.92 : w / 2, v: h * 0.62 } });
  const sim = simulateFlight({ ...truth, dt: 0.005 });
  const fps = 60, obs = [];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  for (let t = 0.02; t < 3.2; t += 1 / fps) {
    const k = sim[Math.min(sim.length - 1, Math.round(t / 0.005))];
    const px = camera.project([k.x, k.y, k.z]);
    if (!px || px.u < 0 || px.u > w || px.v < 0 || px.v > h) continue;
    obs.push({ t: t - 0.02, u: px.u + rnd() * 0.8, v: px.v + rnd() * 0.8 });
  }
  return { camera, obs };
}

test('fit recovers a straight 7 iron from behind', () => {
  const truth = { speed: 44, launch: 17, azimuth: 2, back: 6500, side: 0 };
  const { camera, obs } = synth('behind', truth);
  assert.ok(obs.length >= 10, 'obs ' + obs.length);
  const r = fitShot({ obs, camera, club: '7i' });
  assert.ok(Math.abs(r.speed - truth.speed) < 6, 'speed ' + r.speed);
  assert.ok(Math.abs(r.launch - truth.launch) < 5, 'launch ' + r.launch);
  assert.ok(Math.abs(r.azimuth - truth.azimuth) < 2, 'azimuth ' + r.azimuth);
  assert.ok(r.rms < 3, 'rms ' + r.rms);
});

test('fit sees a fade from behind and a fast driver from the side', () => {
  const fade = { speed: 60, launch: 12, azimuth: -2, back: 2600, side: 1000 };
  const a = synth('behind', fade);
  const r = fitShot({ obs: a.obs, camera: a.camera, club: 'Driver' });
  assert.ok(r.curve > 2, 'curve ' + r.curve + ' side ' + r.side);
  const b = synth('side', { speed: 66, launch: 12, azimuth: 0, back: 2600, side: 0 });
  const s = fitShot({ obs: b.obs, camera: b.camera, club: 'Driver' });
  assert.ok(Math.abs(s.speed - 66) < 7, 'side speed ' + s.speed);
  assert.ok(Math.abs(s.launch - 12) < 4, 'side launch ' + s.launch);
});
