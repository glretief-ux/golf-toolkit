// Driving range tab: camera ball tracking, shot fit, swing analysis UI.
import { ShotTracker, toGray, ballLook, findRestingBall } from './tracker.js?v=17';
import { makeCamera, focalFromFov, fitShot, shapeLabel, toMph } from './flight.js?v=17';
import { analyseSwing, LM } from './swing.js?v=17';
import { keepAwake } from './wake.js?v=17';

const $ = (id) => document.getElementById(id);
const QUALITY = { '720': { w: 1280, h: 720, proc: 640 }, '1080': { w: 1920, h: 1080, proc: 960 }, '2160': { w: 3840, h: 2160, proc: 1280 } };
const MP_BASE = './vendor/mediapipe/';
const MODEL_URLS = [
  './vendor/mediapipe/pose_landmarker_lite.task',
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task',
];

export function initRange({ S, store, fmt, unit, toM, CLUBS, renderBag, onShot }) {
  const R = { set: Object.assign({ club: '7i', hand: 'right', view: 'behind', dist: 5, fov: 65, mode: 'ball', swingView: 'face', quality: '1080', auto: true }, S.range || {}) };
  S.range = R.set;
  const persist = () => { S.range = R.set; store.save(); };
  const status = (t, bad) => { const e = $('rgStatus'); e.textContent = t; e.className = 'result' + (bad ? ' bad' : ''); };

  /* ---------- settings ---------- */
  $('rgClub').innerHTML = CLUBS.map((c) => `<option>${c}</option>`).join('');
  const bind = (id, key, num) => {
    const el = $(id); el.value = R.set[key];
    el.addEventListener('change', () => { R.set[key] = num ? parseFloat(el.value) || R.set[key] : el.value; persist(); });
  };
  bind('rgClub', 'club'); bind('rgHand', 'hand'); bind('rgView', 'view'); bind('rgFov', 'fov', true); bind('swView', 'swingView'); bind('rgQuality', 'quality');
  $('rgAuto').checked = R.set.auto;
  $('rgAuto').addEventListener('change', () => { R.set.auto = $('rgAuto').checked; persist(); });
  $('rgQuality').addEventListener('change', async () => { if (stream) { stopCamera(); $('rgOpen').click(); } });
  $('rgDist').value = Math.round(unit() === 'yd' ? R.set.dist * 1.09361 : R.set.dist);
  $('rgDist').addEventListener('change', () => { R.set.dist = Math.max(2, toM(parseFloat($('rgDist').value) || 5)); persist(); });
  document.querySelectorAll('.rgUnit').forEach((e) => { e.textContent = unit(); });

  // camera state lives here, before setMode runs: setMode('swing') calls stopCamera() at start-up
  let stream = null, vid = $('rgVideo'), proc = document.createElement('canvas'), pctx = null;
  let tracker = null, ball = null, loopOn = false, procW = 640, procH = 360, gray = null, look = null, rest = null, waiting = false, starting = false;
  const ov = $('rgOverlay'), octx = ov.getContext('2d');

  const setMode = (m) => {
    R.set.mode = m; persist();
    $('rgBallPane').hidden = m !== 'ball'; $('rgSwingPane').hidden = m !== 'swing';
    $('rgModeBall').classList.toggle('primary', m === 'ball'); $('rgModeSwing').classList.toggle('primary', m === 'swing');
    if (m !== 'ball') stopCamera();
  };
  $('rgModeBall').addEventListener('click', () => setMode('ball'));
  $('rgModeSwing').addEventListener('click', () => setMode('swing'));
  setMode(R.set.mode);
  document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => { if (b.dataset.tab !== 'range') stopCamera(); }));

  /* ---------- camera ---------- */

  async function startCamera() {
    if (stream) return true;
    if (starting) return false;
    starting = true;
    try { return await openCamera(); } finally { starting = false; }
  }
  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) { status('This browser cannot open the camera. Use Safari on the iPhone over https.', true); return false; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: QUALITY[R.set.quality].w }, height: { ideal: QUALITY[R.set.quality].h }, frameRate: { ideal: 60, min: 24 } } });
    } catch (e) { status('Camera blocked. Allow camera access for this site in Settings, then try again.', true); return false; }
    vid.srcObject = stream; vid.setAttribute('playsinline', ''); vid.muted = true;
    await vid.play().catch(() => {});
    await new Promise((r) => (vid.videoWidth ? r() : vid.addEventListener('loadedmetadata', r, { once: true })));
    const s = stream.getVideoTracks()[0].getSettings();
    R.fps = s.frameRate || 30;
    sizeFrame();
    keepAwake('camera', true);
    $('rgCamBox').hidden = false; $('rgOff').hidden = false;
    $('rgCamBox').scrollIntoView({ block: 'center', behavior: 'smooth' });
    $("rgInfo").textContent = `Camera ${vid.videoWidth}×${vid.videoHeight} at about ${Math.round(R.fps)} fps, analysed at ${procW} px wide`;
    return true;
  }
  function sizeFrame() {
    procW = Math.min(QUALITY[R.set.quality].proc, vid.videoWidth); procH = Math.round(procW * vid.videoHeight / vid.videoWidth);
    proc.width = procW; proc.height = procH; pctx = proc.getContext('2d', { willReadFrequently: true });
    ov.width = procW; ov.height = procH; gray = new Uint8Array(procW * procH);
  }
  // turning the phone changes the picture shape, so the ball has to be picked again
  vid.addEventListener('resize', () => {
    if (!stream || !vid.videoWidth) return;
    const shape = Math.round(procW * vid.videoHeight / vid.videoWidth);
    if (shape === procH) return;
    sizeFrame(); ball = null; tracker = null; waiting = false; loopOn = false; $('rgArm').disabled = true;
    status('The phone was turned. Tap the ball again.'); drawOverlay('Tap the ball');
  });
  function stopCamera() {
    loopOn = false; waiting = false; keepAwake('camera', false);
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    vid.srcObject = null; $('rgCamBox').hidden = true; $('rgOff').hidden = true; $('rgArm').disabled = true; tracker = null; ball = null;
  }

  function grab() {
    pctx.drawImage(vid, 0, 0, procW, procH);
    const d = pctx.getImageData(0, 0, procW, procH).data;
    toGray(d, procW * procH, gray);
    return gray;
  }

  function drawOverlay(msg) {
    octx.clearRect(0, 0, procW, procH);
    if (ball) {
      octx.strokeStyle = '#7bd62f'; octx.lineWidth = 3; octx.beginPath(); octx.arc(ball.u, ball.v, 14, 0, 7); octx.stroke();
    }
    if (tracker && tracker.points.length) {
      octx.fillStyle = '#ff3fa4';
      tracker.points.forEach((p) => { octx.beginPath(); octx.arc(p.u, p.v, 4, 0, 7); octx.fill(); });
    }
    if (msg) { octx.fillStyle = '#000a'; octx.fillRect(0, 0, procW, 34); octx.fillStyle = '#fff'; octx.font = '20px -apple-system,sans-serif'; octx.fillText(msg, 10, 24); }
  }

  $('rgOff').addEventListener('click', () => { stopCamera(); status('Camera off. Press Open camera to start again.'); });
  $('rgOpen').addEventListener('click', async () => {
    if (!(await startCamera())) return;
    status('Tap the ball in the picture.');
    drawOverlay('Tap the ball');
  });
  ov.addEventListener('pointerdown', (e) => {
    if (!stream || (tracker && tracker.state === 'tracking')) return;
    const r = ov.getBoundingClientRect();
    ball = { u: ((e.clientX - r.left) / r.width) * procW, v: ((e.clientY - r.top) / r.height) * procH };
    tracker = null; waiting = false; loopOn = false; drawOverlay('Ball locked. Press Arm.');
    status('Ball locked. Check the camera is steady, then press Arm.');
    $('rgArm').disabled = false;
  });

  let loopId = 0;
  function startLoop() {
    if (loopOn) return;
    loopOn = true;
    const id = ++loopId;
    const next = (fn) => { if (vid.requestVideoFrameCallback) vid.requestVideoFrameCallback(fn); else requestAnimationFrame(fn); };
    const step = (now, meta) => {
      if (!loopOn || !stream || id !== loopId) return;
      const t = meta && meta.mediaTime != null ? meta.mediaTime : now / 1000;
      if (waiting) watchForBall(grab(), t);
      else if (tracker && (tracker.state === 'armed' || tracker.state === 'tracking')) {
        const st = tracker.feed(grab(), t);
        if (st === 'tracking') drawOverlay('Tracking…');
        if (st === 'done') { loopOn = false; finishShot(); return; }
      }
      next(step);
    };
    next(step);
  }

  function arm(first) {
    const g = grab();
    if (first) look = ballLook(g, procW, procH, ball);
    waiting = false;
    tracker = new ShotTracker({ w: procW, h: procH, ball, fps: R.fps || 30 });
    tracker.arm(g);
    drawOverlay('Armed. Hit when ready.');
    status('Armed. Take your shot. Keep the phone still.');
    startLoop();
  }
  $('rgArm').addEventListener('click', () => {
    if (!ball || !stream) return;
    $('rgResult').hidden = true;
    loopOn = false;
    arm(true);
  });

  // After a shot, wait for the next ball to lie still in about the same place, then arm by itself.
  function waitForBall() {
    waiting = true; rest = null; tracker = null;
    drawOverlay('Put the next ball down');
    startLoop();
  }
  function watchForBall(g, t) {
    const b = findRestingBall(g, procW, procH, ball, look);
    if (!b) { rest = null; return; }
    if (!rest || Math.hypot(b.u - rest.u, b.v - rest.v) > 2.5 * (procW / 640)) { rest = { ...b, t }; return; }
    if (t - rest.t < 0.6) return;
    ball = b; arm(false);
  }

  /* ---------- fit and show ---------- */
  let last = null;
  function finishShot() {
    const pts = tracker.points, auto = R.set.auto;
    drawOverlay();
    if (pts.length < 5) {
      status(`Only saw the ball in ${pts.length} frames, so that shot was not counted. ${auto ? 'Put the next ball in the same place.' : 'Move closer or hold the phone steadier, then arm again.'}`, true);
      if (auto) waitForBall();
      return;
    }
    const camera = makeCamera({ view: R.set.view, distance: R.set.dist, f: focalFromFov(Math.max(procW, procH), R.set.fov), w: procW, h: procH, ballPx: ball });
    const t0 = pts[0].t; // times start at the first sighting; the fit absorbs the sub-frame launch offset
    const fit = fitShot({ obs: pts.map((p) => ({ ...p, t: p.t - t0 })), camera, club: R.set.club });
    if (!fit) { status('Could not fit a flight to that. Try again.', true); if (auto) waitForBall(); return; }
    last = { fit, club: R.set.club };
    $('rgSave').disabled = false; $('rgSave').textContent = 'Save to Bag';
    showResult(fit);
    try { onShot?.(fit, R.set.club); } catch { /* the Monitor tab is optional */ }
    if (auto && stream) { status('Shot read. Put the next ball in the same place and it arms by itself.'); waitForBall(); return; }
    status('Shot read and added to the Monitor tab. Tap the ball and Arm for the next one.');
    tracker = null; $('rgArm').disabled = !ball;
  }

  const dirText = (deg, hand) => (Math.abs(deg) < 0.5 ? 'on target' : `${Math.abs(deg).toFixed(1)}° ${deg > 0 ? 'right' : 'left'}`);
  function showResult(f) {
    const label = shapeLabel(f.curve, R.set.hand);
    const dv = (m) => `${fmt(m)} ${unit()}`;
    const curveTxt = Math.abs(f.curve) < 1 ? 'none' : `${fmt(Math.abs(f.curve))} ${unit()} ${f.curve > 0 ? 'right' : 'left'}`;
    $('rgNums').innerHTML = [
      ['Ball speed', `${Math.round(toMph(f.speed))} mph`, `${Math.round(f.speed * 3.6)} km/h`],
      ['Launch', `${f.launch.toFixed(1)}°`, ''],
      ['Start line', dirText(f.azimuth), ''],
      ['Curve', label, curveTxt],
      ['Carry', dv(f.carry), `offline ${fmt(Math.abs(f.offline))} ${unit()} ${f.offline >= 0 ? 'right' : 'left'}`],
      ['Apex', dv(f.apex), `${f.time.toFixed(1)} s in the air`],
    ].map(([a, b, c]) => `<div class="stat"><span class="lbl">${a}</span><b>${b}</b><i>${c}</i></div>`).join('');
    $('rgConf').textContent = `Confidence: ${f.confidence}. Ball seen in ${f.points} frames, fit error ${f.rms.toFixed(1)} px.`;
    $('rgResult').hidden = false;
    drawCharts(f);
  }

  function drawCharts(f) {
    const s = f.samples;
    const draw = (cv, getX, getY, xmax, ymin, ymax, label) => {
      const c = $(cv), x = c.getContext('2d'), W = c.width, H = c.height;
      x.clearRect(0, 0, W, H); x.fillStyle = '#eaf6ee'; x.fillRect(0, 0, W, H);
      x.strokeStyle = '#b9d3c2'; x.lineWidth = 1;
      for (let i = 1; i < 5; i++) { x.beginPath(); x.moveTo(0, (H * i) / 5); x.lineTo(W, (H * i) / 5); x.stroke(); }
      const px = (v) => 16 + (v / xmax) * (W - 32), py = (v) => H - 24 - ((v - ymin) / (ymax - ymin)) * (H - 48);
      const grd = x.createLinearGradient(0, 0, W, 0); grd.addColorStop(0, '#18c8e8'); grd.addColorStop(0.5, '#7bd62f'); grd.addColorStop(1, '#ff3fa4');
      x.strokeStyle = grd; x.lineWidth = 6; x.lineCap = 'round'; x.beginPath();
      s.forEach((q, i) => { const X = px(getX(q)), Y = py(getY(q)); if (i) x.lineTo(X, Y); else x.moveTo(X, Y); }); x.stroke();
      x.fillStyle = '#fff'; x.strokeStyle = '#0b3d24'; x.lineWidth = 3; x.beginPath(); x.arc(px(0), py(0), 9, 0, 7); x.fill(); x.stroke();
      x.fillStyle = '#0b3d24'; x.font = 'bold 22px -apple-system,sans-serif'; x.fillText(label, 14, 28);
    };
    const maxX = Math.max(60, f.carryX * 1.05), maxZ = Math.max(20, ...s.map((q) => Math.abs(q.z)) ) * 1.3;
    draw('rgSide', (q) => q.x, (q) => q.y, maxX, 0, Math.max(15, f.apex * 1.25), 'Side view');
    // top view: x down-range horizontally, z (right) vertical. Centre line in the middle.
    const c = $('rgTop'), x = c.getContext('2d'), W = c.width, H = c.height;
    x.clearRect(0, 0, W, H); x.fillStyle = '#d9efd0'; x.fillRect(0, 0, W, H);
    x.strokeStyle = '#ffffffaa'; x.setLineDash([10, 10]); x.lineWidth = 2; x.beginPath(); x.moveTo(0, H / 2); x.lineTo(W, H / 2); x.stroke(); x.setLineDash([]);
    const tx = (v) => 16 + (v / maxX) * (W - 32), tz = (v) => H / 2 + (v / maxZ) * (H / 2 - 20);
    const grd = x.createLinearGradient(0, 0, W, 0); grd.addColorStop(0, '#18c8e8'); grd.addColorStop(0.5, '#ffc800'); grd.addColorStop(1, '#ff3fa4');
    x.strokeStyle = grd; x.lineWidth = 6; x.lineCap = 'round'; x.beginPath();
    s.forEach((q, i) => { const X = tx(q.x), Y = tz(q.z); if (i) x.lineTo(X, Y); else x.moveTo(X, Y); }); x.stroke();
    x.fillStyle = '#fff'; x.beginPath(); x.arc(tx(0), tz(0), 9, 0, 7); x.fill();
    const e = s[s.length - 1]; x.fillStyle = '#ff3fa4'; x.beginPath(); x.arc(tx(e.x), tz(e.z), 10, 0, 7); x.fill();
    x.fillStyle = '#0b3d24'; x.font = 'bold 22px -apple-system,sans-serif'; x.fillText('From above (right is down)', 14, 28);
  }

  $('rgSave').addEventListener('click', () => {
    if (!last) return;
    const f = last.fit;
    S.shots.push({ club: last.club, carry: f.carry, offline: f.offline, speed: f.speed, launch: f.launch, curve: f.curve, src: 'range', t: Date.now() });
    store.save(); renderBag(); last = null;
    $('rgSave').disabled = true; $('rgSave').textContent = 'Saved to your Bag';
  });
  $('rgAgain').addEventListener('click', () => { $('rgResult').hidden = true; if (!stream) status('Open the camera to track another shot.'); });

  /* ---------- swing analysis ---------- */
  let landmarker = null, swing = null;
  const swStatus = (t, bad) => { const e = $('swStatus'); e.textContent = t; e.className = 'result' + (bad ? ' bad' : ''); };

  async function loadModelBlob() {
    const cache = 'caches' in window ? await caches.open('gt-models') : null;
    for (const url of MODEL_URLS) {
      try {
        let res = cache ? await cache.match(url) : null;
        if (!res) {
          res = await fetch(url);
          if (!res.ok) continue;
          if (cache) await cache.put(url, res.clone());
        }
        return URL.createObjectURL(await res.blob());
      } catch { /* try the next one */ }
    }
    throw new Error('model download failed');
  }
  async function getLandmarker() {
    if (landmarker) return landmarker;
    swStatus('Loading the pose model (about 6 MB, only the first time)…');
    const vision = await import(MP_BASE + 'vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks(MP_BASE + 'wasm');
    const modelAssetPath = await loadModelBlob();
    const make = (delegate) => vision.PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath, delegate }, runningMode: 'IMAGE', numPoses: 1 });
    landmarker = await make('CPU'); // the GPU delegate takes a WebGL context from the 3D tab icons on iPhone and iPad
    return landmarker;
  }

  async function analyseFile(file) {
    swing = null; $('swResult').hidden = true;
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    try {
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('video')); });
    } catch { swStatus('That video could not be opened.', true); return; }
    if (!(v.duration > 0.8) || v.duration > 30) { swStatus('Use a clip of 1 to 30 seconds that covers one swing.', true); return; }
    let lm;
    try { lm = await getLandmarker(); } catch (e) { swStatus('The pose model could not load. Check your connection once, then try again.', true); return; }
    // Slow-motion clips hold far more frames per second, so sample up to 60 a second of clip time (max 300).
    const total = Math.min(300, Math.max(30, Math.ceil(v.duration * 60))), dt = v.duration / total;
    $('swInfo').textContent = `Clip ${v.videoWidth}×${v.videoHeight}, ${v.duration.toFixed(1)} s. Reading ${total} frames.`;
    const frames = [];
    for (let i = 0; i < total; i++) {
      const t = Math.min(v.duration - 0.01, i * dt);
      await new Promise((res) => { v.onseeked = res; v.currentTime = t; });
      let r;
      try { r = lm.detect(v); } catch { continue; }
      if (r.landmarks && r.landmarks[0]) frames.push({ t, p: r.landmarks[0].map((q) => ({ x: q.x, y: q.y, v: q.visibility })), w: r.worldLandmarks && r.worldLandmarks[0] });
      if (i % 5 === 0) swStatus(`Reading your swing… ${Math.round((100 * i) / total)}%`);
    }
    if (frames.length < 12) { URL.revokeObjectURL(url); swStatus('No golfer found in the video. Stand fully in frame, in good light.', true); return; }
    const aspect = v.videoWidth / v.videoHeight;
    const opts = { view: R.set.swingView, hand: R.set.hand, aspect };
    let res = analyseSwing(frames, opts);
    // Second pass: re-read the moments around impact at up to 240 frames a second (helps high-frame-rate clips).
    if (!res.error && v.duration < 30) {
      try {
        swStatus('Refining the impact moment…');
        const t0 = Math.max(0, res.times.impact - 0.12), t1 = Math.min(v.duration - 0.01, res.times.impact + 0.08), extra = [];
        for (let t = t0; t <= t1; t += 1 / 240) {
          await new Promise((r2) => { v.onseeked = r2; v.currentTime = t; });
          const r = lm.detect(v);
          if (r.landmarks && r.landmarks[0]) extra.push({ t, p: r.landmarks[0].map((q) => ({ x: q.x, y: q.y, v: q.visibility })), w: r.worldLandmarks && r.worldLandmarks[0] });
        }
        const merged = frames.concat(extra).sort((a, b) => a.t - b.t).filter((f, i, a) => i === 0 || f.t - a[i - 1].t > 1e-4);
        const fine = analyseSwing(merged, opts);
        if (!fine.error) { res = fine; frames.length = 0; frames.push(...merged); }
      } catch { /* keep the first result */ }
    }
    if (res.error) { swStatus(res.error, true); return; }
    swing = { res, frames, aspect };
    renderSwing();
    swStatus('Swing read. Scroll down for your results.');
  }

  $('swFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) analyseFile(f); e.target.value = ''; });

  // record in the page
  let rec = null, recChunks = [], recStream = null;
  $('swRecord').addEventListener('click', async () => {
    const btn = $('swRecord');
    if (rec) { rec.stop(); return; }
    if (!window.MediaRecorder) { swStatus('Recording is not supported here. Use "Pick a video" and film with the Camera app.', true); return; }
    try { recStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } } }); } catch { swStatus('Camera blocked. Allow it for this site, or use "Pick a video".', true); return; }
    const sv = $('swVideo'); sv.srcObject = recStream; sv.hidden = false; await sv.play().catch(() => {});
    recChunks = []; rec = new MediaRecorder(recStream);
    rec.ondataavailable = (e) => { if (e.data.size) recChunks.push(e.data); };
    rec.onstop = () => {
      recStream.getTracks().forEach((t) => t.stop()); sv.srcObject = null; sv.hidden = true;
      btn.textContent = 'Record a swing'; const blob = new Blob(recChunks, { type: rec.mimeType || 'video/mp4' }); rec = null;
      analyseFile(blob);
    };
    rec.start(); btn.textContent = 'Stop and analyse';
    swStatus('Recording. Stand at address, swing, then press Stop after the finish.');
  });

  function renderSwing() {
    const { res } = swing;
    const cls = { good: 'g', ok: 'o', work: 'w', info: 'i' };
    $('swScore').textContent = res.score;
    $('swScoreLbl').textContent = res.score >= 80 ? 'Solid fundamentals' : res.score >= 60 ? 'Good base, a few things to work on' : 'Plenty of room to improve';
    $('swMetrics').innerHTML = res.metrics.map((m) => `<div class="m ${cls[m.status]}"><span>${m.label}</span><b>${m.display}</b></div>`).join('');
    $('swTips').innerHTML = res.tips.map((t) => `<li>${t}</li>`).join('');
    $('swResult').hidden = false;
    const sl = $('swSlider'); sl.max = swing.frames.length - 1; sl.value = res.phases.address;
    drawSkeleton(+sl.value);
  }
  const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
  function drawSkeleton(i) {
    if (!swing) return;
    const c = $('swCanvas'), x = c.getContext('2d'), W = c.width, H = c.height, f = swing.frames[i];
    x.fillStyle = '#0b3d24'; x.fillRect(0, 0, W, H);
    const sc = Math.min(W / swing.aspect, H) * 0.95, ox = (W - sc * swing.aspect) / 2, oy = (H - sc) / 2;
    const P = (q) => [ox + q.x * sc * swing.aspect, oy + q.y * sc];
    x.lineWidth = 8; x.lineCap = 'round';
    BONES.forEach(([a, b], k) => { x.strokeStyle = ['#18c8e8', '#7bd62f', '#7bd62f', '#ff8a1f', '#ff8a1f', '#ffc800', '#ffc800', '#ffc800', '#ff3fa4', '#ff3fa4', '#ff3fa4', '#ff3fa4'][k]; const A = P(f.p[a]), B = P(f.p[b]); x.beginPath(); x.moveTo(...A); x.lineTo(...B); x.stroke(); });
    x.fillStyle = '#fff'; const n = P(f.p[LM.nose]); x.beginPath(); x.arc(n[0], n[1], 12, 0, 7); x.fill();
    const ph = swing.res.phases; const name = i >= ph.finish ? 'Finish' : i >= ph.impact ? 'Impact' : i >= ph.top ? 'Downswing' : i >= ph.start ? 'Backswing' : 'Address';
    x.fillStyle = '#fff'; x.font = 'bold 26px -apple-system,sans-serif'; x.fillText(`${name}  ${f.t.toFixed(2)} s`, 14, 34);
  }
  $('swSlider').addEventListener('input', (e) => drawSkeleton(+e.target.value));
  document.querySelectorAll('[data-ph]').forEach((b) => b.addEventListener('click', () => {
    if (!swing) return; const i = swing.res.phases[b.dataset.ph]; $('swSlider').value = i; drawSkeleton(i);
  }));
  $('swSave').addEventListener('click', () => {
    if (!swing) return;
    S.swings = (S.swings || []).concat({ t: Date.now(), score: swing.res.score, tempo: swing.res.tempo }).slice(-30); store.save();
    swStatus('Score saved.');
  });

  return { setMode };
}
