// Pairs two devices (for example iPhone as the camera and iPad as the big screen) with a 4-digit code.
// Uses PeerJS: a free public broker introduces the devices, then data goes between them over WebRTC (encrypted).
// If the connection drops (screen locked, app switched), both sides keep trying until Disconnect is tapped,
// and shots hit in the meantime are sent once they are back.
// For tests, add ?peer=localhost:9000 to the page address to use a local broker.
import { Peer } from 'peerjs';

const PREFIX = 'golftoolkit-', PING = 4000, LOST = 14000, RETRY = 3000, FIRST_TRY = 30000;
const ICE = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:global.stun.twilio.com:3478'] },
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
  { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turns:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' },
];
const NET = ['network', 'server-error', 'socket-error', 'socket-closed'];
const random = (max) => crypto.getRandomValues(new Uint32Array(1))[0] % max;

function options() {
  const base = { config: { iceServers: ICE, iceCandidatePoolSize: 4 }, debug: 0 };
  const p = new URLSearchParams(location.search).get('peer');
  if (!/^(localhost|127\.0\.0\.1):\d+$/.test(p || '')) return base; // only a local test broker is allowed
  const [host, port] = p.split(':');
  return { ...base, host, port: +port, path: '/', secure: false };
}

export function createLink({ onStatus, onData }) {
  let me = Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) => x.toString(36)).join('');
  try { me = sessionStorage.getItem('gt-link') || me; sessionStorage.setItem('gt-link', me); } catch { /* private mode */ }
  let peer = null, conn = null, role = null, code = '', partner = null, everOpen = false, outbox = [];
  let gen = 0, beat = null, retry = null, lastSeen = 0, startedAt = 0;
  const status = (state, text) => onStatus({ state, text, code: role === 'host' && state !== 'connected' ? code : '' });

  function dropConn() { const c = conn; conn = null; clearInterval(beat); beat = null; try { c?.close(); } catch { /* already closed */ } }
  function dropPeer() { gen++; clearTimeout(retry); retry = null; dropConn(); const p = peer; peer = null; try { p?.destroy(); } catch { /* ignore */ } }
  function fail(text) { dropPeer(); role = null; status('error', text); }

  function again() {
    if (!role || retry) return;
    if (!everOpen && role === 'join' && Date.now() - startedAt > FIRST_TRY) { fail('Could not connect. Keep the other screen on. If you are on Wi-Fi, try with the iPhone on mobile data.'); return; }
    status('waiting', everOpen ? 'Connection lost. Reconnecting…' : 'Connecting to the other device…');
    retry = setTimeout(() => { retry = null; if (role) open(); }, RETRY);
  }

  function opened(c) {
    conn = c; everOpen = true; lastSeen = Date.now();
    status('connected', 'Connected. Shots now appear on both devices.');
    const waiting = outbox; outbox = []; waiting.forEach((m) => c.send(m));
    clearInterval(beat);
    let tick = Date.now();
    beat = setInterval(() => {
      const now = Date.now();
      if (now - tick > PING * 2) lastSeen = now; // this device was asleep: give the other side time to answer
      tick = now;
      if (now - lastSeen > LOST) { lost(c); return; }
      try { c.send({ type: 'ping' }); } catch { lost(c); }
    }, PING);
  }
  function lost(c) {
    if (conn !== c) return;
    dropConn();
    if (role === 'host') { status('waiting', 'The other device dropped out. Waiting for it to come back…'); if (!peer || peer.destroyed) again(); } else if (role) again();
  }
  function listen(c, g) {
    c.on('data', (d) => {
      if (g !== gen || conn !== c) return;
      lastSeen = Date.now();
      if (d?.type === 'busy') { fail('That code is already in use by another device.'); return; }
      if (d?.type === 'bye') { fail('The other device disconnected.'); return; }
      if (d?.type !== 'ping') { try { onData(d); } catch { /* ignore a bad message */ } }
    });
    c.on('close', () => { if (g === gen) lost(c); });
    c.on('error', () => { if (g === gen) lost(c); });
  }

  function open() {
    dropPeer();
    const g = gen;
    if (role === 'host') {
      peer = new Peer(PREFIX + code, options());
      peer.on('open', () => { if (g === gen && !conn) status('hosting', everOpen ? 'Waiting for the other device to come back…' : 'On the other device, tap Enter a code and type this code. Keep this screen open.'); });
      peer.on('connection', (c) => {
        if (g !== gen) return;
        const id = String(c.metadata?.id || '');
        c.on('open', () => {
          if (g !== gen) return;
          // the first device to connect owns the code, so nobody else can join by guessing it
          if (partner && partner !== id) { c.send({ type: 'busy' }); setTimeout(() => c.close(), 800); return; }
          partner = id; dropConn(); opened(c);
        });
        listen(c, g);
      });
    } else {
      peer = new Peer(options());
      peer.on('open', () => {
        if (g !== gen) return;
        const c = peer.connect(PREFIX + code, { reliable: true, metadata: { id: me } });
        listen(c, g);
        c.on('open', () => { if (g === gen) opened(c); });
        setTimeout(() => { if (g === gen && !c.open) again(); }, 15000);
      });
    }
    peer.on('disconnected', () => { if (g === gen && peer && !peer.destroyed) setTimeout(() => { if (g === gen && peer?.disconnected && !peer.destroyed) { try { peer.reconnect(); } catch { /* ignore */ } } }, 1000); });
    peer.on('error', (e) => {
      if (g !== gen) return;
      if (e.type === 'unavailable-id' && !everOpen) { code = String(1000 + random(9000)); open(); return; }
      if (conn?.open) return; // the devices already talk directly; the broker is not needed
      if (e.type === 'peer-unavailable' && !everOpen) { fail('Code not found. Check the 4 digits on the other device.'); return; }
      if (NET.includes(e.type) && !everOpen) { fail('Cannot reach the pairing service. Check your internet.'); return; }
      again();
    });
  }

  function start(r, c) { dropPeer(); role = r; code = c; partner = null; everOpen = false; outbox = []; startedAt = Date.now(); status('waiting', r === 'host' ? 'Connecting to the pairing service…' : 'Looking for the other device…'); open(); }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !role || !everOpen || conn?.open) return;
    clearTimeout(retry); retry = null; open();
  });

  return {
    host() { start('host', String(1000 + random(9000))); },
    join(c) { if (!/^\d{4}$/.test(c)) { dropPeer(); role = null; status('error', 'The code is 4 digits.'); return; } start('join', c); },
    stop() {
      const c = conn; role = null; outbox = [];
      if (c?.open) { try { c.send({ type: 'bye' }); } catch { /* ignore */ } conn = null; clearInterval(beat); setTimeout(dropPeer, 300); } else dropPeer();
    },
    send(msg) {
      if (conn?.open) { conn.send(msg); return true; }
      if (role && everOpen) outbox = outbox.concat(msg).slice(-50);
      return false;
    },
    get connected() { return !!conn?.open; },
    // for tests: cut the line the way a locked screen does
    _drop() { const c = conn; if (c) { c.close(); } },
  };
}
