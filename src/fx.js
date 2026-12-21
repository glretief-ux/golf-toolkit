// 3D effects with three.js: spinning golf icons on the tab buttons, plus a confetti burst on every tap.
// One transparent WebGL canvas covers the screen; the camera maps 1 world unit to 1 CSS pixel at z = 0.
import * as THREE from 'three';

const COLORS = { play: 0x7bd62f, score: 0xff8a1f, hcap: 0xffc800, putt: 0x18c8e8, bag: 0xff3fa4, range: 0x9b6bff, monitor: 0x2bd9a0 };
const CONFETTI = [0xc8f169, 0xff8a1f, 0xffc800, 0x18c8e8, 0xff3fa4, 0x9b6bff, 0xffffff];

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.15, ...o });

// Each builder returns a group about 1 unit tall, centred on the origin.
const ICONS = {
  play() { // flag in a cup
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 12), mat(0xffffff));
    pole.position.y = 0.1;
    const flag = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.8, 3), mat(COLORS.play, { emissive: 0x2a5a00 }));
    flag.rotation.z = -Math.PI / 2; flag.position.set(0.36, 0.55, 0);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.12, 28), mat(0x1e9e4f));
    base.position.y = -0.65;
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 2), mat(0xffffff, { roughness: 0.2 }));
    ball.position.set(-0.3, -0.5, 0.2);
    g.add(pole, flag, base, ball); return g;
  },
  score() { // pencil
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 1.1, 6), mat(COLORS.score));
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.35, 6), mat(0xffe0b0));
    tip.position.y = -0.72;
    const lead = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.12, 6), mat(0x222222));
    lead.position.y = -0.93; lead.rotation.z = Math.PI;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.2, 6), mat(0xff3fa4));
    cap.position.y = 0.65;
    g.add(body, tip, lead, cap); g.rotation.z = 0.6; g.scale.setScalar(0.95); return g;
  },
  hcap() { // trophy
    const g = new THREE.Group();
    const pts = [[0, -0.2], [0.2, -0.15], [0.55, 0.2], [0.55, 0.55], [0.45, 0.62], [0, 0.62]].map(([x, y]) => new THREE.Vector2(x, y));
    const cup = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), mat(COLORS.hcap, { metalness: 0.7, roughness: 0.2 }));
    cup.position.y = 0.05;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.35, 14), mat(COLORS.hcap, { metalness: 0.7, roughness: 0.2 }));
    stem.position.y = -0.4;
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.4), mat(0x6b3fd0));
    base.position.y = -0.65;
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.04, 8, 18), mat(COLORS.hcap, { metalness: 0.7, roughness: 0.2 }));
      h.position.set(s * 0.58, 0.35, 0); h.rotation.y = 0;
      g.add(h);
    }
    g.add(cup, stem, base); return g;
  },
  putt() { // putter and ball
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 10), mat(0xd9e2e8, { metalness: 0.8 }));
    shaft.position.set(0.15, 0.2, 0); shaft.rotation.z = 0.25;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.17, 0.2), mat(COLORS.putt, { metalness: 0.6, roughness: 0.25 }));
    head.position.set(-0.1, -0.55, 0);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 20), mat(0xffffff, { roughness: 0.2 }));
    ball.position.set(0.5, -0.62, 0.2);
    g.add(shaft, head, ball); return g;
  },
  range() { // tee, ball and an arcing trail
    const g = new THREE.Group();
    const tee = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.45, 12), mat(0xffc800));
    tee.position.set(-0.45, -0.7, 0); tee.rotation.z = Math.PI;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 20), mat(0xffffff, { roughness: 0.2 }));
    ball.position.set(-0.45, -0.38, 0);
    const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push(new THREE.Vector3(-0.45 + t * 1.2, -0.38 + Math.sin(t * Math.PI) * 1.0 - t * 0.2, 0)); }
    const trail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.06, 8), mat(COLORS.range, { emissive: 0x30105a }));
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 14), mat(0xff3fa4));
    tip.position.copy(pts[24]);
    g.add(tee, ball, trail, tip); return g;
  },
  monitor() { // launch monitor: a dark slab with a glowing readout, standing on a kickstand
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, 0.14), mat(0x5b6b64, { roughness: 0.35, metalness: 0.3 }));
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.02), new THREE.MeshBasicMaterial({ color: COLORS.monitor }));
    screen.position.set(0, -0.25, 0.08);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.02), new THREE.MeshBasicMaterial({ color: 0xffc800 }));
    bar.position.set(0, 0.2, 0.08);
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.0, 0.06), mat(0xd23b3b));
    stand.position.set(0, -0.05, -0.2); stand.rotation.x = 0.35;
    g.add(stand, body, screen, bar); g.scale.setScalar(0.95); return g;
  },
  bag() { // golf bag with clubs
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.28, 1.0, 20), mat(COLORS.bag));
    body.position.y = -0.2;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.04, 8, 24), mat(0xffffff));
    band.rotation.x = Math.PI / 2; band.position.y = 0.05;
    [[-0.12, 0.25, 0xffc800], [0, 0.4, 0x18c8e8], [0.12, 0.3, 0xc8f169]].forEach(([x, h, c]) => {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9 + h, 8), mat(0xcfd8dc, { metalness: 0.8 }));
      s.position.set(x, 0.5 + h / 2 - 0.1, 0);
      const k = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 14), mat(c));
      k.position.set(x, 0.95 + h, 0);
      g.add(s, k);
    });
    g.add(body, band); return g;
  },
};

export function initFx() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.createElement('canvas');
  canvas.id = 'fx';
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: 20 });
  document.body.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  // iOS drops the oldest WebGL context when another part of the page (camera, pose model) asks for one.
  // Three.js lets the browser restore it; if that does not happen soon, ask the app to rebuild the icons.
  let lostSince = 0, disposed = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lostSince = performance.now(); });
  canvas.addEventListener('webglcontextrestored', () => { lostSince = 0; try { layout(); } catch { /* ignore */ } });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x446655, 1.7));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-200, 300, 400); scene.add(key);
  const rim = new THREE.DirectionalLight(0x88ccff, 1.2); rim.position.set(300, -100, -200); scene.add(rim);

  let camera, W = 0, H = 0;
  const slots = []; // {tab, group, btn, cx, cy, size}
  const navBtns = [...document.querySelectorAll('nav button')];
  navBtns.forEach((b) => {
    const tab = b.dataset.tab;
    const group = new THREE.Group();
    const inner = ICONS[tab]();
    group.add(inner);
    scene.add(group);
    slots.push({ tab, btn: b, group, inner, cx: 0, cy: 0, size: 40, bounce: 0 });
  });

  function layout() {
    W = innerWidth; H = innerHeight;
    renderer.setSize(W, H, false);
    camera = new THREE.PerspectiveCamera(30, W / H, 10, 5000);
    camera.position.z = H / 2 / Math.tan(THREE.MathUtils.degToRad(15));
    camera.updateProjectionMatrix();
    slots.forEach((s) => {
      const r = s.btn.getBoundingClientRect();
      s.cx = r.left + r.width / 2 - W / 2;
      s.cy = H / 2 - (r.top + 28);
      s.size = Math.min(r.width * 0.62, 54);
    });
  }
  layout();
  addEventListener('resize', layout);
  addEventListener('orientationchange', () => setTimeout(layout, 300));

  // ----- confetti -----
  const MAX = 240;
  const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3);
  const vel = new Float32Array(MAX * 3), life = new Float32Array(MAX);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const c2 = document.createElement('canvas'); c2.width = c2.height = 64;
  const x2 = c2.getContext('2d'); x2.fillStyle = '#fff'; x2.beginPath(); x2.arc(32, 32, 30, 0, 7); x2.fill();
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    size: 7, sizeAttenuation: false, vertexColors: true, transparent: true,
    map: new THREE.CanvasTexture(c2), alphaTest: 0.2, depthWrite: false,
  }));
  pts.frustumCulled = false;
  scene.add(pts);
  let next = 0;
  const tmp = new THREE.Color();

  function burst(x, y, n = 36) {
    if (reduce) return;
    for (let i = 0; i < n; i++) {
      const k = next; next = (next + 1) % MAX;
      pos.set([x - W / 2, H / 2 - y, 20], k * 3);
      const a = Math.random() * Math.PI * 2, sp = 140 + Math.random() * 360;
      vel.set([Math.cos(a) * sp, Math.sin(a) * sp + 160, (Math.random() - 0.5) * 60], k * 3);
      tmp.setHex(CONFETTI[(Math.random() * CONFETTI.length) | 0]);
      col.set([tmp.r, tmp.g, tmp.b], k * 3);
      life[k] = 0.7 + Math.random() * 0.5;
    }
  }
  addEventListener('pointerdown', (e) => {
    if (!enabled || disposed) return;
    const t = e.target.closest?.('button, .btn, summary, .tap');
    if (!t) return;
    if (!t.closest('nav')) burst(e.clientX, e.clientY, 10);
    const s = slots.find((q) => q.btn === t);
    if (s) s.bounce = 1;
  }, { passive: true });

  // ----- loop (30 fps, paused when hidden) -----
  let beat = 0, enabled = true, last = 0, running = true, active = 'play';
  const timer = new THREE.Timer();
  function frame(t) {
    if (!running || disposed) return;
    requestAnimationFrame(frame);
    if (lostSince && t - lostSince > 1500) { disposed = true; dispatchEvent(new Event('fx-rebuild')); return; }
    if (t - last < 33) return;
    timer.update(t);
    const dt = Math.min(timer.getDelta(), 0.1); last = t;
    const time = timer.getElapsed();
    active = document.querySelector('nav button.on')?.dataset.tab;
    for (const s of slots) {
      const on = s.tab === active;
      s.bounce = Math.max(0, s.bounce - dt * 2.5);
      const bob = reduce ? 0 : Math.sin(time * 3 + s.cx) * (on ? 4 : 1.2);
      const jump = Math.sin(s.bounce * Math.PI) * 14;
      s.group.position.set(s.cx, s.cy + bob + jump, 0);
      const scale = s.size * (on ? 0.62 : 0.6);
      s.group.scale.setScalar(scale);
      if (!reduce) s.group.rotation.y += dt * (on ? 2.4 : 0.7);
      s.group.rotation.x = 0.35;
      s.inner.visible = enabled;
    }
    // confetti physics
    for (let i = 0; i < MAX; i++) {
      if (life[i] <= 0) { pos[i * 3 + 2] = -9999; continue; }
      life[i] -= dt;
      vel[i * 3 + 1] -= 900 * dt;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    renderer.render(scene, camera);
    if (enabled && (++beat % 45 === 1)) {
      // check that the icons really were drawn (readPixels right after render is valid); otherwise show the flat icons
      let ok = false;
      try {
        const gl = renderer.getContext();
        if (!gl.isContextLost()) {
          const pr = renderer.getPixelRatio(), buf = new Uint8Array(4 * 24 * 24);
          for (const s of slots) {
            const r = s.btn.getBoundingClientRect();
            gl.readPixels(Math.max(0, Math.round((r.left + r.width / 2 - 12) * pr)), Math.max(0, Math.round((H - (r.top + 28) - 12) * pr)), 24, 24, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            for (let i = 3; i < buf.length; i += 4) if (buf[i] > 0) { ok = true; break; }
            if (ok) break;
          }
        }
      } catch { ok = false; }
      document.body.classList.toggle('fx-live', ok);
    }
  }
  document.addEventListener('visibilitychange', () => {
    running = document.visibilityState === 'visible';
    if (running) requestAnimationFrame(frame);
  });
  requestAnimationFrame(frame);

  return {
    setEnabled(v) { enabled = v; if (!v) document.body.classList.remove('fx-live'); canvas.style.display = v ? '' : 'none'; document.body.classList.toggle('fx-off', !v); if (v) layout(); },
    burst,
    dispose() { disposed = true; document.body.classList.remove('fx-live'); running = false; canvas.remove(); try { renderer.dispose(); } catch { /* ignore */ } },
  };
}

// ----- CSS 3D press tilt for all .btn (no WebGL needed) -----
export function initTilt() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) return;
  document.addEventListener('pointermove', (e) => {
    const b = e.target.closest?.('.btn');
    if (!b || e.pressure === 0 && e.pointerType === 'mouse') return;
    const r = b.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
    b.style.setProperty('--rx', (-py * 14).toFixed(1) + 'deg');
    b.style.setProperty('--ry', (px * 14).toFixed(1) + 'deg');
  }, { passive: true });
  const clear = (e) => { const b = e.target.closest?.('.btn'); if (b) { b.style.setProperty('--rx', '0deg'); b.style.setProperty('--ry', '0deg'); } };
  document.addEventListener('pointerup', clear, { passive: true });
  document.addEventListener('pointercancel', clear, { passive: true });
}
