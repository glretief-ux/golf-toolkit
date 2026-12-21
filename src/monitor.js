// Launch monitor tab: a nine-number shot readout, a session list and a dispersion plot.
// Shots come from the Driving range camera or from numbers typed in (for example from a radar unit).
import { CLUB_PRIORS } from './flight.js?v=15';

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
  const ballMph = out.ball * MPH;
  if (out.swing == null) { out.swing = out.ball / (SMASH[out.club] || 1.4); est.swing = true; }
  if (out.spin == null) { out.spin = (CLUB_PRIORS[out.club] || CLUB_PRIORS['7i']).back; est.spin = true; }
  if (out.total == null) { out.total = estimateTotal(out.carry, out.launch); est.total = true; }
  out.smash = out.ball / out.swing;
  out.est = { ...(s.est || {}), ...est };
  out.ballMph = ballMph;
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
  $('monClub').innerHTML = CLUBS.map((c) => `<option>${c}</option>`).join('');
  $('mfClub').innerHTML = CLUBS.map((c) => `<option>${c}</option>`).join('');

  const tag = (e) => (e ? '<em>est</em>' : '');
  function panel(s) {
    if (!s) { $('monPanel').innerHTML = '<div class="monEmpty">No shot yet.<br>Track one with the camera, or enter one below.</div>'; return; }
    const dir = s.dir || 0, dTxt = Math.abs(dir) < 0.05 ? '0.0°' : `${Math.abs(dir).toFixed(1)}° ${dir > 0 ? 'R' : 'L'}`;
    const arrow = Math.abs(dir) < 0.5 ? '↑' : dir > 0 ? '↗' : '↖';
    const cell = (lbl, val, u, e, cls = '') => `<div class="mc ${cls}"><span>${lbl}</span><b>${val}</b><i>${u}${tag(e)}</i></div>`;
    $('monPanel').innerHTML =
      `<div class="mc dist"><span>Carry</span><b>${fmt(s.carry)}</b><i>${unit()}</i>` +
      `<div class="tt"><u>Total</u><b>${fmt(s.total)}</b>${tag(s.est.total)}</div></div>` +
      cell('Launch direction', `${arrow} ${dTxt}`, '', false, 'dirc') +
      cell('Swing speed', Math.round(s.swing * MPH), 'mph', s.est.swing) +
      cell('Ball speed', Math.round(s.ball * MPH), 'mph', s.est.ball) +
      cell('Smash factor', s.smash.toFixed(2), '', s.est.swing) +
      cell('Launch angle', s.launch.toFixed(1), '°', false) +
      cell('Apex', fmt(s.apex), unit(), false) +
      cell('Spin', Math.round(s.spin), 'rpm', s.est.spin);
    $('monMeta').textContent = `${s.club} · shot ${M.shots.indexOf(s) + 1} of ${M.shots.length} · ${s.src === 'camera' ? 'camera' : 'typed in'}`;
  }

  function list() {
    const shown = M.club ? M.shots.filter((s) => s.club === M.club) : M.shots;
    $('monList').innerHTML = shown.length ? shown.slice().reverse().map((s) => {
      const i = M.shots.indexOf(s);
      return `<button class="mrow${i === M.sel ? ' on' : ''}" data-i="${i}"><span>${i + 1}</span><b>${s.club}</b><span>${fmt(s.carry)} ${unit()}</span><span>${Math.round(s.ball * MPH)} mph</span><span>${Math.abs(s.offline) < 0.5 ? 'straight' : `${fmt(Math.abs(s.offline))} ${s.offline > 0 ? 'R' : 'L'}`}</span></button>`;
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
    if (M.sel == null || !M.shots[M.sel]) M.sel = M.shots.length ? M.shots.length - 1 : null;
    $('monClub').value = M.club || '';
    panel(M.sel == null ? null : M.shots[M.sel]);
    list();
    $('monPrev').disabled = M.sel == null || M.sel <= 0;
    $('monNext').disabled = M.sel == null || M.sel >= M.shots.length - 1;
  }

  let link = null;
  function add(raw) {
    const { remote, ...clean } = raw;
    const s = completeShot({ t: Date.now(), dir: 0, ...clean });
    M.shots.push(s); if (M.shots.length > 150) M.shots.shift();
    M.sel = M.shots.length - 1; store.save(); render();
    if (!remote) link?.send({ type: 'shot', shot: s });
    return s;
  }

  /* ---------- link two devices ---------- */
  const lnStatus = (st) => {
    $('lnStatus').textContent = st.text; $('lnStatus').className = 'result' + (st.state === 'error' ? ' bad' : '');
    $('lnCodeShow').hidden = !st.code; $('lnCodeShow').textContent = st.code || '';
    $('lnStop').hidden = !['waiting', 'hosting', 'connected'].includes(st.state);
    $('lnDot').className = 'lnDot' + (st.state === 'connected' ? ' on' : '');
  };
  async function startLink(mode, code) {
    $('lnStatus').textContent = 'Starting…';
    try {
      if (!link) {
        const mod = await import('../link.bundle.js?v=15');
        link = mod.createLink({
          onStatus: lnStatus,
          onData: (d) => {
            if (d?.type !== 'shot' || !d.shot) return;
            add({ ...d.shot, remote: true });
            if (document.body.dataset.tab !== 'monitor') document.querySelector('nav button[data-tab="monitor"]').click();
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
  const big = (on) => { document.body.classList.toggle('mon-big', on); window.scrollTo(0, 0); };
  $('lnBig').addEventListener('click', () => big(true));
  $('lnExit').addEventListener('click', () => big(false));

  $('monClub').innerHTML = '<option value="">All clubs</option>' + CLUBS.map((c) => `<option>${c}</option>`).join('');
  $('monClub').addEventListener('change', () => { M.club = $('monClub').value || null; M.sel = null; render(); });
  $('monPrev').addEventListener('click', () => { M.sel = Math.max(0, M.sel - 1); render(); });
  $('monNext').addEventListener('click', () => { M.sel = Math.min(M.shots.length - 1, M.sel + 1); render(); });
  $('monList').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { M.sel = +b.dataset.i; render(); window.scrollTo(0, 0); } });
  $('monClear').addEventListener('click', () => {
    const b = $('monClear');
    if (b.dataset.arm) { M.shots = []; M.sel = null; M.club = null; store.save(); render(); b.textContent = 'Clear session'; delete b.dataset.arm; return; }
    b.dataset.arm = '1'; b.textContent = 'Tap again to clear all shots';
    setTimeout(() => { b.textContent = 'Clear session'; delete b.dataset.arm; }, 3500);
  });
  $('monCam').addEventListener('click', () => {
    document.querySelector('nav button[data-tab="range"]').click();
    $('rgModeBall')?.click();
  });
  $('monAddBtn').addEventListener('click', () => {
    const mph = num($('mfBall').value), carry = num($('mfCarry').value), launch = num($('mfLaunch').value);
    const bad = $('monMsg');
    if (mph == null || carry == null || launch == null) { bad.textContent = 'Ball speed, launch angle and carry are needed.'; bad.className = 'result bad'; return; }
    const dir = num($('mfDir').value) || 0, swing = num($('mfSwing').value), spin = num($('mfSpin').value), apex = num($('mfApex').value), total = num($('mfTotal').value);
    const carryM = toM(carry);
    const ball = mph / MPH;
    const s = add({
      club: $('mfClub').value, ball, swing: swing == null ? null : swing / MPH, launch, dir, spin, src: 'typed',
      carry: carryM, total: total == null ? null : toM(total), offline: carryM * Math.tan((dir * Math.PI) / 180),
      apex: apex == null ? carryM * 0.18 * (launch / 15 + 0.2) : toM(apex), est: apex == null ? { apex: true } : {},
    });
    bad.textContent = 'Shot added.'; bad.className = 'result';
    ['mfBall', 'mfSwing', 'mfLaunch', 'mfDir', 'mfSpin', 'mfApex', 'mfCarry', 'mfTotal'].forEach((id) => { $(id).value = ''; });
    return s;
  });
  document.querySelectorAll('.monUnit').forEach((e) => { e.textContent = unit(); });
  $('unitBtn').addEventListener('click', () => { document.querySelectorAll('.monUnit').forEach((e) => { e.textContent = unit(); }); render(); });
  render();

  return {
    render,
    // called by the Driving range with each camera shot (metres, m/s, degrees; azimuth + is right)
    addCameraShot(f, club) {
      return add({ club, ball: f.speed, launch: f.launch, dir: f.azimuth, spin: f.back ?? null, carry: f.carry, offline: f.offline, apex: f.apex, src: 'camera', est: { ball: false } });
    },
  };
}
