// Opens the real app in a browser, visits every tab on phone and iPad sizes and fails on any script error or sideways overflow.
// Needs playwright (CI installs it): npm i --no-save playwright && npx playwright install chromium
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const server = createServer(async (q, s) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/\/$/, '/index.html');
  try { const b = await readFile(join(root, p)); s.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); }
}).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://localhost:${server.address().port}/index.html`;
const oldShot = { club: '7i', t: 1, src: 'camera', ball: 45, swing: 34, smash: 1.32, launch: 17, carry: 140, total: 150, dir: 2, offline: 5, apex: 24, spin: 6500, est: { ball: false } };
const saved = { fresh: null, 'swing mode': { range: { mode: 'swing' } }, 'old data': { units: 'yd', diffs: [18.2, 17, 20.1], shots: [{ club: '7i', carry: 140, offline: 3 }, { club: '7i', carry: 144, offline: -6 }], mon: { shots: [oldShot], sel: 0 } } };
const bad = [];
const b = await chromium.launch();
for (const [size, viewport] of Object.entries({ phone: { width: 390, height: 844 }, big_phone: { width: 440, height: 956 }, ipad: { width: 1194, height: 834 }, ipad_portrait: { width: 1032, height: 1376 } })) {
  for (const [name, data] of Object.entries(saved)) {
    const pg = await (await b.newContext({ viewport, serviceWorkers: 'block' })).newPage();
    pg.on('pageerror', (e) => bad.push(`${size}, ${name}: ${e.message}`));
    await pg.route('https://aerial.openstreetmap.org.za/**', (r) => r.abort()); // no photos: the drawing must still work
    if (data) await pg.addInitScript((d) => localStorage.setItem('gt', d), JSON.stringify(data));
    await pg.goto(url); await pg.waitForTimeout(1200);
    for (const t of ['play', 'score', 'hcap', 'putt', 'bag', 'range', 'monitor']) {
      await pg.click(`nav button[data-tab=${t}]`);
      if (!(await pg.isVisible(`#${t}`))) bad.push(`${size}, ${name}: ${t} tab did not open`);
      const over = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 1) bad.push(`${size}, ${name}: ${t} is ${over}px too wide`);
    }
    await pg.click('nav button[data-tab=play]');
    await pg.waitForSelector('#saMap .sa-full'); await pg.click('#saMap'); await pg.waitForSelector('#courseList .tap'); await pg.click('#showSa');
    await pg.fill('#courseQ', 'humewood'); await pg.click('#courseGo');
    await pg.click('#courseList .tap'); await pg.waitForFunction(() => document.getElementById('holeTitle').textContent === 'Hole 1');
    if (!(+(await pg.textContent('#dCenter')) > 100)) bad.push(`${size}, ${name}: no distance from the tee`);
    await pg.click('#holeStrip [data-h="4"]'); await pg.click('#holeMap');
    if (!/left/.test(await pg.textContent('#planText'))) bad.push(`${size}, ${name}: tapping the hole map did nothing`);
    await pg.click('#courseChange'); await pg.fill('#courseQ', 'carnarvon'); await pg.click('#courseGo'); await pg.click('#courseList .tap');
    await pg.waitForFunction(() => /mark the green/.test(document.getElementById('holeSub').textContent));
    await pg.click('#courseChange'); await pg.click('#recent [data-r]'); await pg.waitForSelector('#holeMap .hm-green');
    const over = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 1) bad.push(`${size}, ${name}: play with a course is ${over}px too wide`);
    if ((await pg.textContent('#ver')).startsWith('Error')) bad.push(`${size}, ${name}: ${await pg.textContent('#ver')}`);
    await pg.context().close();
  }
}
await b.close(); server.close();
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log('smoke test passed');
