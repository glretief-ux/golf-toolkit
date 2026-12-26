const CACHE = 'golf-toolkit-v27';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'src/core.js', 'src/osm.js', 'src/courses.js', 'src/holemap.js', 'src/sa-outline.js', 'src/watch.js', 'data/za/index.json', 'src/flight.js', 'src/tracker.js', 'src/swing.js', 'src/range.js', 'src/monitor.js', 'src/wake.js', 'src/backup.js', 'vendor/mediapipe/vision_bundle.mjs', 'fx.bundle.js', 'link.bundle.js', 'vendor/dseg/DSEG7Classic-Bold.woff2', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
// Other apps on the same github.io address share this cache storage, so only old Golf Toolkit shells are removed.
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => /^golf-toolkit-v\d+$/.test(k) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
const saved = (req) => caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: true }));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return; // APIs go straight to the network
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await saved(e.request)) || Response.error()));
});
