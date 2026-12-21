// Checks data that comes from outside this device: a restored backup file or a shot sent by a linked device.
// Only known fields with sensible values get through, so a damaged or hostile file cannot break the app.
export const CLUBS = ['Driver', '3W', '5W', '4i', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW', 'LW'];

const n = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const text = (v, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');
const list = (v, max) => (Array.isArray(v) ? v.slice(-max) : []);
const tri = (v) => (v === true || v === false ? v : null);
const time = (v) => n(v, 0, 1e14) ?? 0;

// A Monitor shot (metres, metres per second, degrees, rpm). Returns null when it is not a usable shot.
export function cleanShot(s) {
  if (!s || typeof s !== 'object' || !CLUBS.includes(s.club)) return null;
  const out = {
    club: s.club, t: time(s.t), src: s.src === 'camera' ? 'camera' : 'typed',
    ball: n(s.ball, 1, 120), launch: n(s.launch, -10, 80), carry: n(s.carry, 0, 500),
    dir: n(s.dir, -90, 90) ?? 0, offline: n(s.offline, -300, 300) ?? 0,
    swing: n(s.swing, 1, 90), spin: n(s.spin, 0, 15000), total: n(s.total, 0, 600), apex: n(s.apex, 0, 200) ?? 0, est: {},
  };
  if (out.ball == null || out.launch == null || out.carry == null) return null;
  for (const k of ['swing', 'spin', 'total', 'apex']) if (s.est?.[k] === true) out.est[k] = true;
  if (typeof s.id === 'string' && /^[\w-]{1,40}$/.test(s.id)) out.id = s.id;
  return out;
}

const cleanHole = (h) => ({ par: n(h?.par, 3, 6) ?? 4, gross: n(h?.gross, 1, 30), putts: n(h?.putts, 0, 15), fir: tri(h?.fir), gir: tri(h?.gir) });

// Turns the contents of a backup file into app data. Throws a readable message when it is not a backup.
export function cleanBackup(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !['shots', 'rounds', 'mon'].some((k) => k in raw)) throw new Error('That file is not a Golf Toolkit backup.');
  const out = { units: raw.units === 'yd' ? 'yd' : 'm' };
  out.shots = list(raw.shots, 5000).filter((s) => CLUBS.includes(s?.club) && n(s.carry, 0, 500) != null).map((s) => {
    const o = { club: s.club, carry: s.carry, offline: n(s.offline, -300, 300) ?? 0, t: time(s.t) };
    for (const k of ['speed', 'launch', 'curve']) if (n(s[k], -500, 500) != null) o[k] = s[k];
    if (s.src === 'range') o.src = 'range';
    return o;
  });
  out.rounds = list(raw.rounds, 2000).filter((r) => n(r?.diff, -30, 200) != null).map((r) => ({
    date: /^\d{4}-\d\d-\d\d$/.test(r.date) ? r.date : '', t: time(r.t), course: text(r.course) || 'Round',
    gross: n(r.gross, 18, 400) ?? 0, adjusted: n(r.adjusted, 18, 400) ?? 0, points: n(r.points, 0, 120) ?? 0, diff: r.diff,
    ...(Array.isArray(r.holes) ? { holes: r.holes.slice(0, 18).map(cleanHole) } : {}),
  }));
  out.diffs = list(raw.diffs, 200).map((d) => (typeof d === 'number' ? { v: d, t: 0 } : { v: d?.v, t: time(d?.t) })).filter((d) => n(d.v, -30, 200) != null);
  out.swings = list(raw.swings, 30).filter((s) => n(s?.score, 0, 100) != null).map((s) => ({ t: time(s.t), score: s.score, tempo: n(s.tempo, 0, 50) }));
  out.mon = { shots: list(raw.mon?.shots, 150).map(cleanShot).filter(Boolean), sel: null, club: null };
  if (Array.isArray(raw.card) && raw.card.length === 18) out.card = raw.card.map((h, i) => ({ ...cleanHole(h), si: n(h?.si, 1, 18) ?? i + 1 }));
  if (raw.pins && typeof raw.pins === 'object') {
    const ok = Object.entries(raw.pins).filter(([, v]) => n(v?.lat, -90, 90) != null && n(v?.lon, -180, 180) != null).slice(0, 5000);
    out.pins = Object.fromEntries(ok.map(([k, v]) => [k.slice(0, 120), { lat: v.lat, lon: v.lon }]));
  }
  if (raw.tee && typeof raw.tee === 'object') out.tee = { hi: n(raw.tee.hi, -10, 54) ?? 18, allow: n(raw.tee.allow, 1, 100) ?? 95, cr: n(raw.tee.cr, 50, 90) ?? 72, slope: n(raw.tee.slope, 55, 155) ?? 113 };
  return out;
}
