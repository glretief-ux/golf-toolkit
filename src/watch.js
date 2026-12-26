// Apple Watch: pairs the app with the watch server (watch/worker.js) and brings shots and scores back.
import { CLUBS } from './backup.js?v=28';

const $ = (id) => document.getElementById(id);
// Typical club distances in metres, used until your own shots replace them.
const TYPICAL = { Driver: 190, '3W': 175, '5W': 165, '4i': 150, '5i': 142, '6i': 133, '7i': 124, '8i': 115, '9i': 105, PW: 95, GW: 82, SW: 70, LW: 55 };
export const LINKS = [['Golf', 'go', ''], ['Golf Shot', 'shot', ''], ['Golf Score', 'score', '&n=SCORE']];

// Accepts the server address, or a full watch link from another device (which carries the same key).
export function readLink(text) {
  let u; try { u = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`); } catch { return null; }
  if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) return null;
  if (!u.hostname.includes('.') && u.hostname !== 'localhost') return null;
  return { url: u.origin, key: u.pathname.match(/^\/w\/([a-z0-9]{20,40})(\/|$)/)?.[1] || null };
}
export function fullBag(own) {
  const have = new Map(own.map((c) => [c.club, c.carry]));
  return CLUBS.map((club) => ({ club, carry: have.get(club) || TYPICAL[club] })).sort((a, b) => b.carry - a.carry);
}
const num = (v, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? v : null);
export function cleanState(d) {
  const round = (r) => (r && typeof r === 'object' ? {
    id: String(r.id || '').slice(0, 120), name: String(r.name || 'Round').slice(0, 100), start: num(r.start, 0, 1e14) || 0,
    scores: Object.fromEntries(Object.entries(r.scores || {}).filter(([k, v]) => /^\d{1,2}$/.test(k) && num(v, 1, 20))),
  } : null);
  return {
    last: d?.last && ['go', 'shot', 'score'].includes(d.last.what) ? { what: d.last.what, t: num(d.last.t, 0, 1e14) || 0 } : null,
    rounds: [...(Array.isArray(d?.rounds) ? d.rounds : []), d?.round].map(round).filter((r) => r && Object.keys(r.scores).length),
    shots: (Array.isArray(d?.shots) ? d.shots : []).filter((s) => /^w[a-z0-9]{1,20}$/.test(s?.id) && CLUBS.includes(s.club) && num(s.carry, 1, 400) != null)
      .map((s) => ({ id: s.id, club: s.club, carry: s.carry, offline: num(s.offline, -300, 300) ?? 0, t: num(s.t, 0, 1e14) || 0, hole: num(s.hole, 1, 60) })),
    greens: Object.fromEntries(Object.entries(d?.greens || {}).filter(([, p]) => num(p?.lat, -90, 90) != null && num(p?.lon, -180, 180) != null).map(([k, p]) => [k.slice(0, 120), { lat: p.lat, lon: p.lon }])),
  };
}

export function initWatch({ S, store, fmt, unit, esc, ownBag, getCourse, onGreens, onShots, onRound }) {
  let state = null, busy = null, lastSync = 0;
  const W = () => S.watch || null;
  const base = () => `${W().url}/w/${W().key}`;
  const say = (t, bad) => { $('waStatus').textContent = t; $('waStatus').className = 'result' + (bad ? ' bad' : ''); };

  async function call(body) {
    const r = await fetch(`${base()}/state`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) } : { signal: AbortSignal.timeout(15000) });
    if (r.status === 403) throw new Error('full');
    if (!r.ok) throw new Error('server');
    const d = await r.json(); if (!d.ok) throw new Error('server');
    return cleanState(d);
  }
  async function sync(loud) {
    if (!W() || busy) return busy;
    if (!loud && Date.now() - lastSync < 20000) return null;
    lastSync = Date.now();
    busy = (async () => {
      const c = getCourse(), send = { units: S.units, bag: fullBag(ownBag()), greens: S.pins || {} };
      const sendCourse = c && !c.id && c.name !== W().course; // South African courses are already on the server
      if (sendCourse) send.course = { name: c.name, holes: c.holes };
      try {
        state = await call(send);
        if (sendCourse) S.watch.course = c.name;
        const fresh = Object.keys(state.greens).filter((k) => !S.pins?.[k]);
        if (fresh.length) { S.pins = { ...state.greens, ...S.pins }; onGreens(); }
        store.save(); paint();
        if (loud) say('Up to date.');
      } catch (e) {
        if (loud) say(e.message === 'full' ? 'That server is full.' : navigator.onLine === false ? 'You are offline.' : 'The watch server is not answering. Check the address.', true);
        if (loud) throw e;
      }
    })().finally(() => { busy = null; });
    return busy;
  }

  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
  function paint() {
    $('waOff').hidden = !!W(); $('waOn').hidden = !W();
    if (!W()) return;
    $('waLinks').innerHTML = LINKS.slice(0, 1).map(([name, path, extra], i) => `<div class="walink"><b>${name}</b><code>${esc(`${base()}/${path}?lat=LAT&lon=LON${extra}`)}</code><button class="btn" data-copy="${i}">Copy the ${name} link</button></div>`).join('');
    $('waLast').textContent = state?.last ? `Last press on the watch: ${LINKS.find((l) => l[1] === state.last.what)[0]}, ${ago(state.last.t)}.` : 'No press from the watch yet.';
    const done = new Set(W().done || []), wait = (state?.shots || []).filter((s) => !done.has(s.id));
    $('waShots').innerHTML = wait.length ? `<label>Shots from your watch: check the club</label>${wait.map((s) => `<div class="washot"><span>${s.hole ? `Hole ${s.hole}` : ''}</span><b>${fmt(s.carry)} ${unit()}</b><select data-shot="${s.id}" aria-label="Club">${CLUBS.map((c) => `<option${c === s.club ? ' selected' : ''}>${c}</option>`).join('')}<option value="">Leave out</option></select></div>`).join('')}<div class="row"><button id="waSave" class="btn primary">Save ${wait.length} to my Bag</button></div>` : '';
    const rounds = (state?.rounds || []).slice(-5).reverse();
    $('waRounds').innerHTML = rounds.length ? `<label>Rounds from your watch</label>${rounds.map((r, i) => { const v = Object.values(r.scores); return `<div class="washot"><span><b>${esc(r.name)}</b><br>${new Date(r.start).toLocaleDateString()}, ${v.length} holes, ${v.reduce((a, b) => a + b, 0)}</span><button class="btn" data-round="${i}">To scorecard</button></div>`; }).join('')}` : '';
    $('waRounds').rounds = rounds;
  }

  async function connect() {
    const got = readLink($('waUrl').value || '');
    if (!got) { say('Paste the address of your watch server. It ends in workers.dev.', true); return; }
    const key = got.key || Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
    S.watch = { url: got.url, key, done: [] }; say('Connecting…');
    try { await sync(true); store.save(); say('Connected. Now make the shortcuts below.'); } catch { S.watch = null; store.save(); paint(); }
  }
  async function copy(text, b) {
    const old = b.textContent;
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Press and hold the link to copy it'; }
    setTimeout(() => { b.textContent = old; }, 2500);
  }

  $('waGo').addEventListener('click', connect);
  $('waUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') connect(); });
  $('waSync').addEventListener('click', () => { say('Checking…'); sync(true).catch(() => {}); });
  $('waOther').addEventListener('click', (e) => copy(base(), e.currentTarget));
  $('waLinks').addEventListener('click', (e) => { const b = e.target.closest('[data-copy]'); if (b) { const [, path, extra] = LINKS[+b.dataset.copy]; copy(`${base()}/${path}?lat=LAT&lon=LON${extra}`, b); } });
  $('waShots').addEventListener('click', (e) => {
    if (e.target.id !== 'waSave') return;
    const picks = [...$('waShots').querySelectorAll('[data-shot]')].map((s) => ({ ...state.shots.find((q) => q.id === s.dataset.shot), club: s.value }));
    S.watch.done = [...(S.watch.done || []), ...picks.map((s) => s.id)].slice(-600);
    const keep = picks.filter((s) => s.club).map(({ id, club, carry, offline, t }) => ({ id, club, carry, offline, t }));
    onShots(keep); store.save(); paint(); say(`${keep.length} shots saved to your Bag.`);
    lastSync = 0; sync(); // the watch now suggests clubs from the new averages
  });
  $('waRounds').addEventListener('click', (e) => { const b = e.target.closest('[data-round]'); if (b) onRound($('waRounds').rounds[+b.dataset.round], b); });
  let armed = null;
  $('waForget').addEventListener('click', (e) => {
    const b = e.currentTarget;
    if (!armed) { b.textContent = 'Tap again to disconnect'; armed = setTimeout(() => { armed = null; b.textContent = 'Disconnect'; }, 3500); return; }
    clearTimeout(armed); armed = null; b.textContent = 'Disconnect'; S.watch = null; state = null; store.save(); paint(); say('Disconnected. The shortcuts on your watch keep working until you delete them.');
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  paint(); sync();
  return { sync, paint };
}
