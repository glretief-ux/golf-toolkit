// Pairs two devices (for example iPhone as the camera and iPad as the big screen) with a 4-digit code.
// Uses PeerJS: a free public broker introduces the devices, then data goes straight between them (WebRTC).
// For tests, add ?peer=localhost:9000 to the page address to use a local broker.
import { Peer } from 'peerjs';

const PREFIX = 'golftoolkit-';

function brokerConfig() {
  const p = new URLSearchParams(location.search).get('peer');
  if (!p) return {};
  const [host, port] = p.split(':');
  return { host, port: +port || 9000, path: '/', secure: false };
}

export function createLink({ onStatus, onData }) {
  let peer = null, conn = null;
  let last = '';
  const status = (state, text, extra = {}) => { last = state; onStatus({ state, text, ...extra }); };

  function bind(c) {
    if (conn && conn !== c) { try { conn.close(); } catch { /* already closed */ } }
    conn = c;
    c.on('open', () => status('connected', 'Connected. Shots now appear on both devices.'));
    c.on('data', (d) => { try { onData(d); } catch { /* ignore bad message */ } });
    c.on('close', () => { if (conn === c) { conn = null; status('closed', 'Link closed.'); } });
    c.on('error', () => status('error', 'Link error. Try again.'));
    if (c.open) status('connected', 'Connected. Shots now appear on both devices.');
  }

  function stop() {
    try { conn?.close(); } catch { /* ignore */ }
    try { peer?.destroy(); } catch { /* ignore */ }
    conn = null; peer = null;
  }

  function host(tries = 0) {
    stop();
    const code = String(Math.floor(1000 + Math.random() * 9000));
    peer = new Peer(PREFIX + code, { ...brokerConfig(), debug: 0 });
    status('waiting', 'Connecting to the pairing service…');
    peer.on('open', () => status('hosting', 'On the other device, tap Enter a code and type this code.', { code }));
    peer.on('connection', bind);
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && tries < 5) return host(tries + 1);
      status('error', e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' ? 'Cannot reach the pairing service. Check your internet.' : `Error: ${e.type}`);
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch { /* ignore */ } });
  }

  function join(code) {
    stop();
    if (!/^\d{4}$/.test(code)) { status('error', 'The code is 4 digits.'); return; }
    peer = new Peer({ ...brokerConfig(), debug: 0 });
    status('waiting', 'Looking for the other device…');
    peer.on('open', () => {
      const c = peer.connect(PREFIX + code, { reliable: true });
      bind(c);
      setTimeout(() => { if (!c.open && conn === c && last === 'waiting') status('error', 'Could not reach that device. Check the code and that both have internet.'); }, 12000);
    });
    peer.on('error', (e) => status('error', e.type === 'peer-unavailable' ? 'Code not found. Check the 4 digits on the other device.' : e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' ? 'Cannot reach the pairing service. Check your internet.' : `Error: ${e.type}`));
  }

  return { host, join, stop, send(msg) { if (conn?.open) { conn.send(msg); return true; } return false; }, get connected() { return !!conn?.open; } };
}
