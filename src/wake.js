// Keeps the screen awake while at least one part of the app needs it (GPS, camera, linked devices, Big screen).
const wanted = new Set();
let lock = null, busy = false;
async function sync() {
  if (!navigator.wakeLock || busy) return;
  busy = true;
  try {
    if (wanted.size && !lock && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (!wanted.size && lock) { const l = lock; lock = null; await l.release(); }
  } catch { /* low battery or not allowed: the app still works */ }
  busy = false;
  if (!wanted.size && lock) sync();
}
export function keepAwake(who, on) { if (on) wanted.add(who); else wanted.delete(who); sync(); }
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', sync);
