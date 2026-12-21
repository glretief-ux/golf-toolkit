import * as g from './src/core.js?v=15';
import { initMonitor } from './src/monitor.js?v=15';
import { initRange } from './src/range.js?v=15';
import { searchCourses, fetchCourseFeatures, nearestHole, hazardsNear } from './src/osm.js?v=15';

const $ = (id) => document.getElementById(id);
const CLUBS = ['Driver', '3W', '5W', '4i', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW'];

/* ---------- state ---------- */
const store = {
  load() { try { return JSON.parse(localStorage.getItem('gt') || '{}'); } catch { return {}; } },
  save() { try { localStorage.setItem('gt', JSON.stringify(S)); } catch { /* private mode */ } },
};
const S = Object.assign({ units: 'm', shots: [], rounds: [], diffs: [], card: null, pin: null }, store.load());
let course = null, holeIdx = 0, pos = null, watchId = null, wake = null, shotStart = null, lastShot = null;

const fmt = (m) => (m == null || Number.isNaN(m) ? '–' : Math.round(S.units === 'yd' ? g.toYards(m) : m));
const unit = () => S.units;
const toM = (v) => (S.units === 'yd' ? g.toMetres(v) : v);

/* ---------- warm-up ---------- */
const WARM = ['Walk and swing slow: 2 minutes of easy mobility', '10 half swings with a wedge', '10 full swings with a mid iron', '5 drives, finish each one', '10 chips to one target', '10 putts from 1 m, then 5 long lag putts', 'Pick one swing thought for the round'];
function renderWarm() {
  const today = new Date().toISOString().slice(0, 10);
  if (S.warm?.day !== today) S.warm = { day: today, done: [] };
  $('warmList').innerHTML = WARM.map((t, i) => `<button class="chk${S.warm.done.includes(i) ? ' on' : ''}" data-w="${i}">${esc(t)}</button>`).join('');
}
$('warmList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-w]'); if (!b) return; const i = +b.dataset.w;
  S.warm.done = S.warm.done.includes(i) ? S.warm.done.filter((x) => x !== i) : [...S.warm.done, i]; store.save(); renderWarm();
});

/* ---------- tabs and units ---------- */
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === b.dataset.tab));
  window.scrollTo(0, 0);
  if (b.dataset.tab === 'bag') renderBag();
  if (b.dataset.tab === 'hcap') renderIndex();
  if (b.dataset.tab === 'monitor') monitor.render();
}));
$('unitBtn').addEventListener('click', () => { S.units = S.units === 'm' ? 'yd' : 'm'; store.save(); renderAll(); });

/* ---------- course search and holes ---------- */
$('courseGo').addEventListener('click', async () => {
  const q = $('courseQ').value.trim();
  if (!q) return;
  $('courseStatus').textContent = 'Searching…';
  try {
    const rows = await searchCourses(q);
    $('courseList').innerHTML = '';
    if (!rows.length) { $('courseStatus').textContent = 'No courses found. You can still mark a pin.'; return; }
    $('courseStatus').textContent = 'Tap your course';
    rows.forEach((r) => {
      const d = document.createElement('div'); d.className = 'tap';
      d.innerHTML = `<b>${esc(r.name)}</b><span class="muted">${esc(r.place.split(',').slice(1, 3).join(','))}</span>`;
      d.addEventListener('click', () => loadCourse(r));
      $('courseList').appendChild(d);
    });
  } catch (e) { $('courseStatus').textContent = 'Search failed: ' + e.message; }
});
$('courseQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('courseGo').click(); });

async function loadCourse(r) {
  $('courseStatus').textContent = 'Loading holes and greens…';
  try {
    course = await fetchCourseFeatures({ lat: r.lat, lon: r.lon });
    course.name = r.name;
    $('courseList').innerHTML = '';
    if (!course.holes.length) { course = null; $('courseStatus').textContent = 'This course has no hole map on OpenStreetMap yet. Use Mark pin.'; return; }
    holeIdx = 0;
    $('courseStatus').textContent = `${r.name}: ${course.holes.length} holes, ${course.greens.length} greens`;
    prefillCard();
    renderHole();
  } catch (e) { $('courseStatus').textContent = 'Could not load map: ' + e.message; }
}
const hole = () => course?.holes[holeIdx] || null;
$('prevHole').addEventListener('click', () => { if (course) { holeIdx = (holeIdx - 1 + course.holes.length) % course.holes.length; renderHole(); } });
$('nextHole').addEventListener('click', () => { if (course) { holeIdx = (holeIdx + 1) % course.holes.length; renderHole(); } });

/* ---------- GPS ---------- */
$('gpsBtn').addEventListener('click', () => {
  if (watchId != null) { stopGps(); return; }
  if (!navigator.geolocation) { $('gpsStatus').textContent = 'No GPS in this browser'; return; }
  watchId = navigator.geolocation.watchPosition(onPos, (e) => { $('gpsStatus').textContent = 'GPS error: ' + e.message; },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  $('gpsBtn').textContent = 'Stop GPS';
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { wake = w; }).catch(() => {});
});
function stopGps() {
  navigator.geolocation.clearWatch(watchId); watchId = null; pos = null;
  wake?.release?.(); wake = null;
  $('gpsBtn').textContent = 'Start GPS'; $('gpsStatus').textContent = 'GPS off'; renderHole();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && watchId != null && navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { wake = w; }).catch(() => {});
});
let autoHole = true;
function onPos(p) {
  pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
  $('gpsStatus').textContent = `GPS ±${Math.round(S.units === 'yd' ? g.toYards(pos.acc) : pos.acc)} ${unit()}`;
  if (course && autoHole) {
    const h = nearestHole(course, pos);
    if (h && course.holes.indexOf(h) !== holeIdx) { holeIdx = course.holes.indexOf(h); }
  }
  renderHole();
}
$('markPin').addEventListener('click', () => {
  if (!pos) { $('gpsStatus').textContent = 'Start GPS first, then stand at the pin'; return; }
  S.pin = { lat: pos.lat, lon: pos.lon }; store.save(); renderHole();
});

function target() {
  const h = hole();
  if (h?.green) return { polygon: h.green };
  if (S.pin) return { point: S.pin };
  return null;
}

function conditions() {
  const dir = $('windDir').value;
  return {
    tempC: +$('temp').value || 20,
    windMs: (+$('wind').value || 0) / 3.6,
    windDir: dir,
    altitudeM: +$('alt').value || 0,
    elevationDelta: +$('elev').value || 0,
  };
}

function renderHole() {
  const h = hole();
  $('holeTitle').textContent = h ? `Hole ${h.ref ?? holeIdx + 1}` : (S.pin ? 'Marked pin' : 'No hole');
  $('holeSub').textContent = h ? `${h.par ? 'Par ' + h.par : ''}${h.par ? ' · ' : ''}${fmt(h.length)} ${unit()}${h.si ? ' · SI ' + h.si : ''}` : (S.pin ? 'Distance to your marked pin' : 'Pick a course or mark a pin');
  const t = target();
  let d = null;
  if (pos && t?.polygon) d = g.greenDistances(pos, t.polygon);
  else if (pos && t?.point) { const c = g.haversine(pos, t.point); d = { front: c - 3, center: c, back: c + 3 }; }
  $('dFront').textContent = d ? fmt(d.front) : '–';
  $('dCenter').textContent = d ? fmt(d.center) : '–';
  $('dBack').textContent = d ? fmt(d.back) : '–';
  if (d) {
    const pl = g.playsLike({ distance: d.center, ...conditions() });
    $('playsLike').textContent = Math.abs(pl - d.center) >= 1 ? `Plays like ${fmt(pl)} ${unit()}` : '';
    const rec = g.recommendClub(pl, g.bagFromShots(byClub()));
    if (rec) $('playsLike').textContent += `${$('playsLike').textContent ? ' · ' : ''}${rec.club} (${fmt(rec.carry)})`;
  } else $('playsLike').textContent = '';
  // hazards
  const el = $('hazards');
  if (pos && h && course) {
    const tgt = t?.polygon ? g.centroid(t.polygon) : null;
    const hz = hazardsNear(course, h).map((x) => ({ ...x }));
    const list = tgt ? g.hazardCarries(pos, tgt, hz).filter((x) => x.back > 0 && x.front < 400).slice(0, 8) : [];
    el.className = 'list';
    el.innerHTML = list.length ? list.map((x) => `<div><b>${x.type === 'water' ? '💧 Water' : '🏖 Bunker'}</b><span>${fmt(x.front)} – ${fmt(x.back)} ${unit()}${x.inPlay ? '' : ' (off line)'}</span></div>`).join('') : '<div>No hazards near this hole</div>';
  } else { el.className = 'list muted'; el.textContent = course ? 'Start GPS to see hazard carries' : 'None loaded'; }
}
['temp', 'wind', 'windDir', 'elev', 'alt'].forEach((id) => $(id).addEventListener('input', renderHole));

$('autoElev').addEventListener('click', async () => {
  const t = target();
  if (!pos || !t) { $('gpsStatus').textContent = 'Need GPS and a target first'; return; }
  const tp = t.polygon ? g.centroid(t.polygon) : t.point;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${pos.lat},${tp.lat}&longitude=${pos.lon},${tp.lon}`);
    const j = await r.json();
    $('elev').value = (j.elevation[1] - j.elevation[0]).toFixed(1);
    $('alt').value = Math.round(j.elevation[0]);
    renderHole();
  } catch { $('gpsStatus').textContent = 'Elevation lookup failed'; }
});

/* ---------- shot measuring ---------- */
$('shotStart').addEventListener('click', () => {
  if (!pos) { $('shotResult').textContent = 'Start GPS first'; return; }
  shotStart = { lat: pos.lat, lon: pos.lon };
  $('shotResult').textContent = 'Start saved. Hit, walk to the ball, tap Measure.';
});
$('shotEnd').addEventListener('click', () => {
  if (!pos || !shotStart) { $('shotResult').textContent = 'Tap Ball is here before the shot'; return; }
  const carry = g.haversine(shotStart, pos);
  let off = 0, txt = '';
  const t = target();
  if (t) {
    const tp = t.polygon ? g.centroid(t.polygon) : t.point;
    const line = g.bearing(shotStart, tp), actual = g.bearing(shotStart, pos);
    const a = ((actual - line + 540) % 360) - 180;
    off = Math.sin((a * Math.PI) / 180) * carry;
    txt = ` · ${fmt(Math.abs(off))} ${unit()} ${off >= 0 ? 'right' : 'left'} of line`;
  }
  lastShot = { carry, offline: off };
  $('shotResult').textContent = `Distance ${fmt(carry)} ${unit()}${txt}`;
});
$('shotSave').addEventListener('click', () => {
  if (!lastShot) return;
  S.shots.push({ club: $('shotClub').value, ...lastShot, t: Date.now() }); store.save(); lastShot = null;
  $('shotResult').textContent = 'Saved to your bag'; shotStart = null; renderHole();
});

/* ---------- scorecard ---------- */
function prefillCard() {
  if (!course) return;
  // Always 18 holes so strokes received stay correct, even when OpenStreetMap has gaps.
  S.card = Array.from({ length: 18 }, (_, i) => {
    const h = course.holes.find((x) => x.ref === i + 1) || course.holes[i];
    return { par: h?.par || 4, si: h?.si || i + 1, gross: null, putts: null, fir: null, gir: null };
  });
  const sis = S.card.map((h) => h.si);
  if (new Set(sis).size !== 18) S.card.forEach((h, i) => { h.si = i + 1; }); // incomplete stroke indexes: fall back
  store.save(); renderCard();
}
function ensureCard() { if (!S.card) S.card = Array.from({ length: 18 }, (_, i) => ({ par: 4, si: i + 1, gross: null })); }
function renderCard() {
  ensureCard();
  const hcp = handicaps();
  const sp = g.strokesPerHole(hcp.playing, S.card.map((h) => h.si));
  let rows = '<table><tr><th>#</th><th>Par</th><th>SI</th><th>Score</th><th>Pts</th></tr>';
  S.card.forEach((h, i) => {
    const pts = h.gross == null ? '' : g.stablefordPoints({ gross: h.gross, par: h.par, strokes: sp[i] });
    rows += `<tr><td>${i + 1}${sp[i] > 0 ? '<sup>' + '•'.repeat(Math.min(sp[i], 3)) + '</sup>' : ''}</td>
      <td><input data-i="${i}" data-k="par" type="number" inputmode="numeric" value="${h.par}"></td>
      <td><input data-i="${i}" data-k="si" type="number" inputmode="numeric" value="${h.si}"></td>
      <td><input data-i="${i}" data-k="gross" type="number" inputmode="numeric" value="${h.gross ?? ''}"></td>
      <td class="pts">${pts}</td></tr>`;
  });
  $('card').innerHTML = rows + '</table>';
  $('card').querySelectorAll('input').forEach((inp) => inp.addEventListener('change', () => {
    const v = inp.value === '' ? null : +inp.value;
    S.card[+inp.dataset.i][inp.dataset.k] = v; store.save(); renderCard();
  }));
  renderHoleStats();
  const r = g.scoreRound({ holes: S.card, playingHcp: hcp.playing });
  $('totals').innerHTML = `<div><b>${r.played ? r.gross : '–'}</b>Gross</div><div><b>${r.played ? r.net : '–'}</b>Net</div><div><b>${r.stableford}</b>Stableford</div>`;
  $('hcpOut').textContent = `Course handicap ${hcp.course}, playing handicap ${hcp.playing} (dots show strokes received)`;
}
function renderHoleStats() {
  let t = '<table><tr><th>#</th><th>Putts</th><th>FW</th><th>GIR</th></tr>';
  S.card.forEach((h, i) => {
    const fw = h.par > 3 ? `<button class="tog${h.fir ? ' on' : h.fir === false ? ' off' : ''}" data-i="${i}" data-k="fir" aria-label="Fairway hole ${i + 1}">${h.fir ? '✓' : h.fir === false ? '✗' : '–'}</button>` : '';
    t += `<tr><td>${i + 1}</td><td><input data-i="${i}" data-k="putts" type="number" inputmode="numeric" value="${h.putts ?? ''}"></td><td>${fw}</td>
      <td><button class="tog${h.gir ? ' on' : h.gir === false ? ' off' : ''}" data-i="${i}" data-k="gir" aria-label="Green in regulation hole ${i + 1}">${h.gir ? '✓' : h.gir === false ? '✗' : '–'}</button></td></tr>`;
  });
  const box = $('holeStats'); box.innerHTML = t + '</table>';
  box.querySelectorAll('input').forEach((inp) => inp.addEventListener('change', () => { S.card[+inp.dataset.i].putts = inp.value === '' ? null : +inp.value; store.save(); }));
  box.querySelectorAll('.tog').forEach((b) => b.addEventListener('click', () => {
    const h = S.card[+b.dataset.i], k = b.dataset.k;
    h[k] = h[k] == null ? true : h[k] ? false : null; store.save(); renderHoleStats();
  }));
}
function handicaps() {
  const index = +$('hi').value || 0, slope = +$('slope').value || 113, cr = +$('cr').value || 72;
  const par = (S.card || []).reduce((s, h) => s + (h.par || 0), 0) || 72;
  const course = g.courseHandicap({ index, slope, courseRating: cr, par });
  return { course, playing: g.playingHandicap(course, (+$('allow').value || 95) / 100) };
}
['hi', 'allow', 'cr', 'slope'].forEach((id) => $(id).addEventListener('input', renderCard));
$('clearRound').addEventListener('click', () => { S.card.forEach((h) => { h.gross = null; h.putts = null; h.fir = null; h.gir = null; }); store.save(); renderCard(); });
$('saveRound').addEventListener('click', () => {
  const hcp = handicaps();
  const r = g.scoreRound({ holes: S.card, playingHcp: hcp.playing });
  if (r.played < S.card.length) { $('hcpOut').textContent = 'Fill in every hole before saving.'; return; }
  const cr = +$('cr').value, slope = +$('slope').value;
  const diff = g.scoreDifferential({ adjustedGross: r.adjustedGross, courseRating: cr, slope });
  S.rounds.push({ date: new Date().toISOString().slice(0, 10), course: course?.name || 'Round', gross: r.gross, adjusted: r.adjustedGross, points: r.stableford, diff, holes: S.card.map((h) => ({ par: h.par, gross: h.gross, putts: h.putts, fir: h.fir, gir: h.gir })) });
  store.save(); S.card.forEach((h) => { h.gross = null; h.putts = null; h.fir = null; h.gir = null; }); renderCard();
  $('hcpOut').textContent = `Saved. Differential ${diff}.`;
});

/* ---------- index ---------- */
function allDiffs() { return [...S.rounds.map((r) => r.diff), ...S.diffs]; }
function renderIndex() {
  renderPerf();
  const ds = allDiffs();
  const idx = g.handicapIndex(ds);
  $('idxOut').textContent = idx == null ? '–' : idx.toFixed(1);
  $('idxNote').textContent = idx == null ? `Need ${3 - ds.length} more score(s) for an index.` : `Based on your latest ${Math.min(ds.length, 20)} scores. Unofficial: only your club can issue an official index.`;
  $('rounds').innerHTML = S.rounds.slice().reverse().map((r) => `<div><span><b>${esc(r.course)}</b><br><span class="muted">${r.date} · gross ${r.gross} · ${r.points} pts</span></span><span class="rowact"><b>${r.diff}</b><button class="del" data-del="${S.rounds.indexOf(r)}" aria-label="Delete round">Delete</button></span></div>`).join('') + S.diffs.map((d) => `<div><span>Manual</span><b>${d}</b></div>`).join('') || '<div class="muted">No rounds yet</div>';
}
$('rounds').addEventListener('click', (e) => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  if (b.dataset.armed) { S.rounds.splice(+b.dataset.del, 1); store.save(); renderIndex(); return; }
  b.dataset.armed = '1'; b.textContent = 'Confirm'; b.classList.add('armed'); setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Delete'; b.classList.remove('armed'); }, 3000);
});
function renderPerf() {
  const st = g.roundStats(S.rounds);
  const k = (label, v, unit = '') => `<div class="kpi"><span>${label}</span><b>${v == null ? '–' : v}${v == null ? '' : unit}</b></div>`;
  const f1 = (x) => (x == null ? null : x.toFixed(1)), pc = (x) => (x == null ? null : Math.round(x));
  $('perfOut').innerHTML = [
    k('Scoring average', st.avgGross == null ? null : Math.round(st.avgGross)), k('To par', st.avgToPar == null ? null : (st.avgToPar >= 0 ? '+' : '') + st.avgToPar.toFixed(1)),
    k('Putts a round', f1(st.putts)), k('Fairways', pc(st.firPct), '%'), k('Greens', pc(st.girPct), '%'), k('Up and down', pc(st.scrambling), '%'),
  ].join('');
  $('focusOut').innerHTML = g.focusAreas(st).map((t) => `<li>${esc(t)}</li>`).join('');
  drawTrend();
}
function drawTrend() {
  const c = $('trendCanvas'), x = c.getContext('2d'), W = c.width, H = c.height, ds = S.rounds.map((r) => r.diff).filter((d) => d != null);
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  x.clearRect(0, 0, W, H);
  x.font = '600 20px -apple-system,system-ui,sans-serif';
  c.hidden = ds.length < 2;
  if (ds.length < 2) return;
  const lo = Math.min(...ds) - 1, hi = Math.max(...ds) + 1, px = (i) => 36 + (i / (ds.length - 1)) * (W - 56), py = (v) => H - 30 - ((v - lo) / (hi - lo)) * (H - 56);
  x.strokeStyle = dark ? '#2b3a32' : '#e1e7e2'; x.lineWidth = 1;
  for (let i = 0; i < 4; i++) { const y = 16 + (i * (H - 46)) / 3; x.beginPath(); x.moveTo(36, y); x.lineTo(W - 12, y); x.stroke(); }
  x.strokeStyle = '#1f8a4c'; x.lineWidth = 4; x.lineJoin = 'round'; x.beginPath(); ds.forEach((d, i) => (i ? x.lineTo(px(i), py(d)) : x.moveTo(px(i), py(d)))); x.stroke();
  x.fillStyle = '#1f8a4c'; ds.forEach((d, i) => { x.beginPath(); x.arc(px(i), py(d), 6, 0, 7); x.fill(); });
  x.fillStyle = dark ? '#8fa89a' : '#5d6f66'; x.fillText(hi.toFixed(0), 2, 24); x.fillText(lo.toFixed(0), 2, H - 34); x.fillText('Differential by round', 36, H - 6);
}
$('addDiff').addEventListener('click', () => { const v = parseFloat($('manDiff').value); if (!Number.isNaN(v)) { S.diffs.push(v); $('manDiff').value = ''; store.save(); renderIndex(); } });

/* ---------- putt ---------- */
function renderPutt() {
  const r = g.puttRead({ distance: +$('pLen').value || 1, stimp: +$('pStimp').value || 10, slopeAcross: +$('pAcross').value || 0, slopeAlong: +$('pAlong').value || 0 });
  $('puttOut').innerHTML = r.error ? `<span class="bad">${r.error}</span>` : (r.aimDirection === 'straight' ? 'Aim straight at the hole. ' : `Aim <b>${(r.aimOffsetCm / 2.54).toFixed(0)} in (${Math.round(r.aimOffsetCm)} cm)</b> ${r.aimDirection}. `) + `Hit it like a <b>${r.playsLikeDistance} m</b> putt.`;
}
['pLen', 'pStimp', 'pAcross', 'pAlong'].forEach((id) => $(id).addEventListener('input', renderPutt));

let tilt = null, tiltListener = null;
$('tiltBtn').addEventListener('click', async () => {
  if (tiltListener) { window.removeEventListener('deviceorientation', tiltListener); tiltListener = null; $('tiltBtn').textContent = 'Measure slope'; return; }
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
      const p = await DeviceOrientationEvent.requestPermission();
      if (p !== 'granted') { $('tiltOut').textContent = 'Motion access was refused. Allow it in Safari settings.'; return; }
    }
  } catch (e) { $('tiltOut').textContent = 'Motion access failed: ' + e.message; return; }
  const buf = [];
  tiltListener = (e) => {
    if (e.beta == null) return;
    buf.push({ b: e.beta, gm: e.gamma }); if (buf.length > 40) buf.shift();
    const b = buf.reduce((s, x) => s + x.b, 0) / buf.length, gm = buf.reduce((s, x) => s + x.gm, 0) / buf.length;
    // phone flat, top edge toward the hole: beta > 0 means top is raised (uphill), gamma > 0 means right edge lowered.
    tilt = { along: Math.tan((b * Math.PI) / 180) * 100, across: Math.tan((gm * Math.PI) / 180) * 100 };
    $('tiltOut').textContent = `Along ${tilt.along.toFixed(1)}% ${tilt.along >= 0 ? 'uphill' : 'downhill'} · Across ${Math.abs(tilt.across).toFixed(1)}% ${tilt.across > 0 ? 'falling right' : 'falling left'}`;
  };
  window.addEventListener('deviceorientation', tiltListener);
  $('tiltBtn').textContent = 'Stop';
});
$('tiltUse').addEventListener('click', () => {
  if (!tilt) return;
  $('pAlong').value = tilt.along.toFixed(1); $('pAcross').value = tilt.across.toFixed(1); renderPutt();
});

/* ---------- bag ---------- */
function byClub() {
  const o = {};
  S.shots.forEach((s) => { (o[s.club] ||= []).push(s.carry); });
  return o;
}
function fillClubSelects() {
  ['shotClub', 'mClub', 'dClub'].forEach((id) => { $(id).innerHTML = CLUBS.map((c) => `<option>${c}</option>`).join(''); });
}
$('mAdd').addEventListener('click', () => {
  const c = parseFloat($('mCarry').value); if (Number.isNaN(c)) return;
  S.shots.push({ club: $('mClub').value, carry: toM(c), offline: toM(parseFloat($('mOff').value) || 0), t: Date.now() });
  store.save(); $('mCarry').value = ''; renderBag();
});
function renderBag() {
  const bag = g.bagFromShots(byClub());
  $('bagOut').innerHTML = bag.length ? bag.map((c) => `<div><b>${c.club}</b><span>${fmt(c.carry)} ${unit()} · ${byClub()[c.club].length} shots</span></div>`).join('') : '<div class="muted">No shots yet. Log one above or measure on the course.</div>';
  const club = $('dClub').value;
  const shots = S.shots.filter((s) => s.club === club);
  const d = g.dispersion(shots);
  $('dispOut').innerHTML = d ? `${d.shots} shots: carry ${fmt(d.meanCarry)} ± ${fmt(d.carrySD)} ${unit()}, miss ${fmt(Math.abs(d.meanOffline))} ${unit()} ${d.meanOffline >= 0 ? 'right' : 'left'} ± ${fmt(d.offlineSD)}` : 'Need 2 shots with this club.';
  drawDisp(shots, d);
}
$('dClub').addEventListener('change', renderBag);
function drawDisp(shots, d) {
  const c = $('dispCanvas'), x = c.getContext('2d'), W = c.width, H = c.height;
  x.clearRect(0, 0, W, H);
  if (!shots.length) return;
  const maxC = Math.max(...shots.map((s) => s.carry)) * 1.1, minC = Math.min(...shots.map((s) => s.carry)) * 0.9;
  const maxO = Math.max(10, ...shots.map((s) => Math.abs(s.offline))) * 1.2;
  const px = (o) => W / 2 + (o / maxO) * (W / 2 - 20), py = (cc) => H - 20 - ((cc - minC) / (maxC - minC || 1)) * (H - 40);
  x.strokeStyle = '#9db'; x.beginPath(); x.moveTo(W / 2, 0); x.lineTo(W / 2, H); x.stroke();
  x.fillStyle = '#14633b';
  shots.forEach((s) => { x.beginPath(); x.arc(px(s.offline), py(s.carry), 9, 0, 7); x.fill(); });
  if (d) { x.strokeStyle = '#b3261e'; x.lineWidth = 3; x.strokeRect(px(d.lateralRange90[0]), py(d.carryRange90[1]), px(d.lateralRange90[1]) - px(d.lateralRange90[0]), py(d.carryRange90[0]) - py(d.carryRange90[1])); }
}
$('recGo').addEventListener('click', () => {
  const dist = toM(parseFloat($('recDist').value)); const c = g.recommendClub(dist, g.bagFromShots(byClub()));
  $('recOut').textContent = c ? `${c.club}: carries ${fmt(c.carry)} ${unit()}` : 'Log some shots first.';
});
$('exportBtn').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(JSON.stringify(S, null, 2)); $('exportBtn').textContent = 'Copied'; } catch { $('exportBtn').textContent = 'Copy failed'; }
});

/* ---------- helpers ---------- */
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function renderAll() {
  $('unitBtn').textContent = S.units;
  renderHole(); renderCard(); renderIndex(); renderPutt(); renderBag();
}
fillClubSelects(); renderAll(); renderWarm();
const monitor = initMonitor({ S, store, fmt, unit, toM, CLUBS });
const range = initRange({ S, store, fmt, unit, toM, CLUBS, renderBag, onShot: (f, club) => monitor.addCameraShot(f, club) });
$('unitBtn').addEventListener('click', () => { document.querySelectorAll('.rgUnit').forEach((e) => { e.textContent = unit(); }); $('rgDist').value = Math.round(S.units === 'yd' ? (S.range.dist || 5) * 1.09361 : (S.range.dist || 5)); });

/* ---------- 3D effects (three.js, optional) ---------- */
let fx = null;
document.body.dataset.tab = 'play';
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => { document.body.dataset.tab = b.dataset.tab; }));
if (S.fx !== false) startFx();
let tiltOn = false;
async function startFx() {
  try {
    const m = await import('./fx.bundle.js?v=15');
    if (!tiltOn) { m.initTilt(); tiltOn = true; }
    fx = m.initFx();
  } catch { document.body.classList.add('fx-off'); }
}
// The browser can take the 3D icons' graphics context away (for example while the camera or pose model runs). Rebuild them.
addEventListener('fx-rebuild', () => { fx?.dispose(); fx = null; if (S.fx !== false) setTimeout(startFx, 300); });
function paintFxBtn() {
  const off = S.fx === false, b = $('fxBtn');
  b.textContent = off ? '2D' : '3D';
  b.setAttribute('aria-pressed', String(!off));
  b.title = off ? 'Flat icons. Tap for 3D icons' : '3D icons. Tap for flat icons';
  b.style.opacity = off ? '.6' : '1';
}
paintFxBtn();
$('fxBtn').addEventListener('click', async () => {
  S.fx = S.fx === false; store.save(); paintFxBtn();
  if (S.fx === false) { fx?.setEnabled(false); document.body.classList.add('fx-off'); document.body.classList.remove('fx-live'); }
  else if (fx) fx.setEnabled(true); else startFx();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
