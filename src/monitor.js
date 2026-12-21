// Launch monitor tab: a nine-number shot readout, a session list and a dispersion plot.
// Shots come from the Driving range camera or from numbers typed in (for example from a radar unit).
import { CLUB_PRIORS } from './flight.js?v=18';
import { cleanShot } from './backup.js?v=18';
import { keepAwake } from './wake.js?v=18';

const MPH = 2.23694;
const SMASH = { Driver: 1.48, '3W': 1.45, '5W': 1.42, '4i': 1.38, '5i': 1.36, '6i': 1.34, '7i': 1.32, '8i': 1.3, '9i': 1.28, PW: 1.25, GW: 1.22, SW: 1.18, LW: 1.15 };
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

// Roll-out after landing, estimated from the descent angle (steeper means less roll).
export function estimateTotal(carry, launchDeg) {
  const land = 28 + launchDeg;
  const frac = Math.min(0.14, Math.max(0.01, 0.12 - (land - 38) * 0.0095));
  return carry * (1 + frac);
}

// Fill in anything that was not measured and remember which numbers are estimates.
export function completeShot(s) {
  const est = {};
  const out = { ...s };
  if (out.swing == null) { out.swing = out.ball / (SMASH[out.club] || 1.4); est.swing = true; }
  if (out.spin == null) { out.spin = (CLUB_PRIORS[out.club] || CLUB_PRIORS['7i']).back; est.spin = true; }
  if (out.total == null) { out.total = estimateTotal(out.carry, out.launch); est.total = true; }
  out.smash = out.ball / out.swing;
  out.est = { ...(s.est || {}), ...est };
  return out;
}

export function sessionStats(shots) {
  if (!shots.length) return null;
  const avg = (f) => shots.reduce((a, s) => a + f(s), 0) / shots.length;
  const off = shots.map((s) => s.offline);
  const mean = off.reduce((a, b) => a + b, 0) / off.length;
  const sd = Math.sqrt(off.reduce((a, b) => a + (b - mean) ** 2, 0) / off.length);
  return { n: shots.length, carry: avg((s) => s.carry), ball: avg((s) => s.ball), launch: avg((s) => s.launch), offlineSd: sd, best: Math.max(...shots.map((s) => s.carry)) };
}

export function initMonitor({ S, store, fmt, unit, toM, CLUBS }) {
  const $ = (id) => document.getElementById(id);
  S.mon = Object.assign({ shots: [], sel: null }, S.mon || {});
  const M = S.mon;
  // older versions showed the camera's spin as measured; it is mostly a typical value for the club
  M.shots.forEach((s) => { if (s.src === 'camera') s.est = { ...s.est, spin: true }; });
  $('mfClub').innerHTML = CLUBS.map((c) => `<option>${c}</option>`).join('');

  const tag = (e) => (e ? '<em>EST</em>' : '');
  const d1 = (m) => (m == null || Number.isNaN(m) ? '–' : (unit() === 'yd' ? m * 1.09361 : m).toFixed(1));
  const uTxt = () => (unit() === 'yd' ? 'Y' : 'm');
  function panel(s) {
    if (!s) { $('monPanel').innerHTML = '<div class="dsp"><div class="dspEmpty">No shot yet.<br>Track one with the camera, or enter one below.</div></div>'; $('monMeta').textContent = ''; return; }
    const dir = s.dir || 0;
    const [ci, cd] = d1(s.carry).split('.');
    const set = shownShots();
    const dTxt = `${dir > 0.04 ? '+' : dir < -0.04 ? '-' : ''}${Math.abs(dir).toFixed(1)}`;
    const rot = Math.max(-45, Math.min(45, dir * 5));
    const n = set.indexOf(s) + 1;
    const cell = (cls, lbl, val, u, e) => `<div class="dc ${cls}"><span class="dl">${lbl}</span><b class="dv">${val}</b>${u ? `<i class="du">${u}</i>` : ''}${tag(e)}</div>`;
    $('monPanel').innerHTML =
      `<div class="dsp"><div class="dhead"><b>${M.club ? `Practice · ${M.club}` : 'Practice'}</b><span class="dclub">${s.club}</span><span class="dlinkI${link?.connected ? ' on' : ''}">⇄</span><span class="dn">${String(n).padStart(3, '0')}</span></div>` +
      `<div class="dgrid">` +
      `<div class="dc dcarry"><span class="dl">Carry</span><b class="dv big">${ci}</b><b class="dv mid">.${cd}</b><i class="du">${uTxt()}</i>` +
      `<div class="dtot"><small>Total</small>${d1(s.total)}${tag(s.est.total)}</div></div>` +
      `<div class="dc ddir"><span class="dl">Launch Direction</span><b class="dv">${dTxt}</b><i class="du">°</i>` +
      `<svg class="darrow" viewBox="0 0 24 40" style="transform:rotate(${rot}deg)"><path d="M12 2 L22 16 H15 V38 H9 V16 H2 Z" fill="#fff"/></svg></div>` +
      cell('dswing', 'Swing', (s.swing * MPH).toFixed(1), 'mph', s.est.swing) +
      cell('dball', 'Ball', (s.ball * MPH).toFixed(1), 'mph', s.est.ball) +
      cell('dsmash', 'Smash Factor', s.smash.toFixed(2), '', s.est.swing) +
      cell('dlaunch', 'Launch Angle', s.launch.toFixed(1), '°', false) +
      cell('dapex', 'Apex', d1(s.apex), unit() === 'yd' ? 'yd' : 'm', s.est.apex) +
      cell('dspin', 'Spin', String(Math.round(s.spin)), 'rpm', s.est.spin) +
      `</div></div>`;
    $('monMeta').textContent = `${s.club} · shot ${n} of ${set.length} · ${s.src === 'camera' ? 'camera' : 'typed in'}`;
  }

  const shownShots = () => (M.club ? M.shots.filter((s) => s.club === M.club) : M.shots);
  function list() {
    const shown = shownShots();
    $('monList').innerHTML = shown.length ? shown.slice().reverse().map((s) => {
      const i = M.shots.indexOf(s);
      return `<button class="mrow${i === M.sel ? ' on' : ''}" data-i="${i}"><span>${shown.indexOf(s) + 1}</span><b>${s.club}</b><span>${fmt(s.carry)} ${unit()}</span><span>${Math.round(s.ball * MPH)} mph</span><span>${Math.abs(s.offline) < 0.5 ? 'straight' : `${fmt(Math.abs(s.offline))} ${s.offline > 0 ? 'R' : 'L'}`}</span></button>`;
    }).join('') : '<p class="muted">No shots in this list.</p>';
    const st = sessionStats(shown);
    $('monAvg').innerHTML = st ? [
      ['Shots', st.n], ['Avg carry', `${fmt(st.carry)} ${unit()}`], ['Best carry', `${fmt(st.best)} ${unit()}`],
      ['Avg ball speed', `${Math.round(st.ball * MPH)} mph`], ['Avg launch', `${st.launch.toFixed(1)}°`], ['Side spread', `±${fmt(st.offlineSd)} ${unit()}`],
    ].map(([a, b]) => `<div class="ms"><span>${a}</span><b>${b}</b></div>`).join('') : '';
    disp(shown);
  }

  function disp(shown) {
    const c = $('monDisp'), x = c.getContext('2d'), W = c.width, H = c.height;
    x.clearRect(0, 0, W, H); x.fillStyle = '#16301f'; x.fillRect(0, 0, W, H);
    const maxC = Math.max(60, ...shown.map((s) => s.total)) * 1.08, maxO = Math.max(15, ...shown.map((s) => Math.abs(s.offline))) * 1.4;
    const px = (o) => W / 2 + (o / maxO) * (W / 2 - 24), py = (d) => H - 28 - (d / maxC) * (H - 56);
    x.strokeStyle = '#ffffff26'; x.lineWidth = 1; x.font = '20px -apple-system,sans-serif'; x.fillStyle = '#9dc8b0';
    const step = maxC > 200 ? 50 : 25;
    for (let d = step; d < maxC; d += step) { x.beginPath(); x.moveTo(0, py(d)); x.lineTo(W, py(d)); x.stroke(); x.fillText(`${fmt(d)}`, 8, py(d) - 4); }
    x.setLineDash([8, 8]); x.beginPath(); x.moveTo(W / 2, py(0)); x.lineTo(W / 2, 10); x.stroke(); x.setLineDash([]);
    shown.forEach((s) => {
      const on = M.shots.indexOf(s) === M.sel;
      x.fillStyle = on ? '#ffc800' : '#c8f169'; x.strokeStyle = '#0b3d24'; x.lineWidth = 2;
      x.beginPath(); x.arc(px(s.offline), py(s.carry), on ? 13 : 9, 0, 7); x.fill(); x.stroke();
    });
    x.fillStyle = '#fff'; x.beginPath(); x.arc(W / 2, py(0), 8, 0, 7); x.fill();
  }

  function render() {
    const shown = shownShots();
    if (M.sel == null || !shown.includes(M.shots[M.sel])) M.sel = shown.length ? M.shots.indexOf(shown[shown.length - 1]) : null;
    $('monClub').value = M.club || '';
    panel(M.sel == null ? null : M.shots[M.sel]);
    list();
    const at = shown.indexOf(M.shots[M.sel]);
    $('monPrev').disabled = at <= 0;
    $('monNext').disabled = at < 0 || at >= shown.length - 1;
    $('monClear').hidden = !M.shots.length;
  }
  function move(by) {
    const shown = shownShots(), s = shown[shown.indexOf(M.shots[M.sel]) + by];
    if (s) { M.sel = M.shots.indexOf(s); render(); }
  }

  let link = null;
  const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  function put(s, fromLink) {
    if (M.shots.some((q) => q.id === s.id)) return;
    M.shots.push(s); if (M.shots.length > 150) M.shots.shift();
    if (M.club && M.club !== s.club) M.club = null; // never hide the shot that was just hit
    M.sel = M.shots.length - 1; store.save(); render();
    if (!fromLink) link?.send({ type: 'shot', shot: s });
  }
  function add(raw) {
    const s = completeShot({ t: Date.now(), id: newId(), dir: 0, ...raw });
    put(s, false);
    return s;
  }

  /* ---------- link two devices ---------- */
  const lnStatus = (st) => {
    $('lnStatus').textContent = st.text; $('lnStatus').className = 'result' + (st.state === 'error' ? ' bad' : '');
    $('lnCodeShow').hidden = !st.code; $('lnCodeShow').textContent = st.code || '';
    $('lnStop').hidden = !['waiting', 'hosting', 'connected'].includes(st.state);
    $('lnDot').className = 'lnDot' + (st.state === 'connected' ? ' on' : '');
    keepAwake('link', ['waiting', 'hosting', 'connected'].includes(st.state));
    if (st.state === 'connected') $('lnJoinBox').hidden = true;
    try { render(); } catch { /* not ready yet */ }
  };
  async function startLink(mode, code) {
    $('lnStatus').textContent = 'Starting…';
    try {
      if (!link) {
        const mod = await import('../link.bundle.js?v=18');
        link = mod.createLink({
          onStatus: lnStatus,
          onData: (d) => {
            const shot = d?.type === 'shot' ? cleanShot(d.shot) : null;
            if (!shot) return;
            put(completeShot({ ...shot, id: shot.id || newId() }), true);
            // show it, unless this device is busy with its own camera
            if (!['monitor', 'range'].includes(document.body.dataset.tab)) document.querySelector('nav button[data-tab="monitor"]').click();
          },
        });
      }
      if (mode === 'host') link.host(); else link.join(code);
    } catch { lnStatus({ state: 'error', text: 'Could not load the link feature. Check your internet and reload.' }); }
  }
  $('lnHost').addEventListener('click', () => { $('lnJoinBox').hidden = true; startLink('host'); });
  $('lnJoin').addEventListener('click', () => { $('lnJoinBox').hidden = false; $('lnCode').focus(); });
  $('lnGo').addEventListener('click', () => startLink('join', $('lnCode').value.trim()));
  $('lnCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('lnGo').click(); });
  $('lnStop').addEventListener('click', () => { link?.stop(); lnStatus({ state: 'closed', text: 'Disconnected.' }); });
  const big = (on) => { document.body.classList.toggle('mon-big', on); keepAwake('big', on); window.scrollTo(0, 0); };
  $('lnBig').addEventListener('click', () => big(true));
  $('lnExit').addEventListener('click', () => big(false));

  $('monClub').innerHTML = '<option value="">All clubs</option>' + CLUBS.map((c) => `<option>${c}</option>`).join('');
  $('monClub').addEventListener('change', () => { M.club = $('monClub').value || null; M.sel = null; render(); });
  $('monPrev').addEventListener('click', () => move(-1));
  $('monNext').addEventListener('click', () => move(1));
  $('monList').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { M.sel = +b.dataset.i; render(); window.scrollTo(0, 0); } });
  $('monClear').addEventListener('click', () => {
    const b = $('monClear');
    if (b.dataset.arm) { M.shots = []; M.sel = null; M.club = null; store.save(); render(); b.textContent = 'Clear session'; delete b.dataset.arm; return; }
    b.dataset.arm = '1'; b.textContent = 'Tap again to clear all shots';
    setTimeout(() => { b.textContent = 'Clear session'; delete b.dataset.arm; }, 3500);
  });
  $('monHelp').addEventListener('click', () => { const g = $('monGuide'); g.open = true; g.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('monCam').addEventListener('click', () => {
    document.querySelector('nav button[data-tab="range"]').click();
    $('rgModeBall')?.click();
  });
  $('monAddBtn').addEventListener('click', () => {
    const mph = num($('mfBall').value), carry = num($('mfCarry').value), launch = num($('mfLaunch').value);
    const bad = $('monMsg');
    const no = (t) => { bad.textContent = t; bad.className = 'result bad'; };
    if (mph == null || carry == null || launch == null) { no('Ball speed, launch angle and carry are needed.'); return; }
    const dir = num($('mfDir').value) || 0, swing = num($('mfSwing').value), spin = num($('mfSpin').value), apex = num($('mfApex').value), total = num($('mfTotal').value);
    const carryM = toM(carry);
    const ball = mph / MPH;
    const shot = {
      club: $('mfClub').value, ball, swing: swing == null ? null : swing / MPH, launch, dir, spin, src: 'typed',
      carry: carryM, total: total == null ? null : toM(total), offline: carryM * Math.tan((dir * Math.PI) / 180),
      apex: apex == null ? carryM * 0.18 * (launch / 15 + 0.2) : toM(apex), est: apex == null ? { apex: true } : {},
    };
    if (!cleanShot(shot)) { no('Those numbers do not look right. Check ball speed (mph), launch angle and carry.'); return; }
    add(shot);
    bad.textContent = 'Shot added.'; bad.className = 'result';
    ['mfBall', 'mfSwing', 'mfLaunch', 'mfDir', 'mfSpin', 'mfApex', 'mfCarry', 'mfTotal'].forEach((id) => { $(id).value = ''; });
  });
  document.querySelectorAll('.monUnit').forEach((e) => { e.textContent = unit(); });
  $('unitBtn').addEventListener('click', () => { document.querySelectorAll('.monUnit').forEach((e) => { e.textContent = unit(); }); render(); });
  render();

  return {
    render,
    // called by the Driving range with each camera shot (metres, m/s, degrees; azimuth + is right)
    addCameraShot(f, club) {
      return add({ club, ball: f.speed, launch: f.launch, dir: f.azimuth, spin: Math.round(f.back), carry: f.carry, offline: f.offline, apex: f.apex, src: 'camera', est: { spin: true } });
    },
  };
}
