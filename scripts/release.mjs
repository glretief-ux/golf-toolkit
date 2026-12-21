// Sets one version number everywhere it is needed, so phones never mix old and new files.
// Usage: npm run release        (adds 1)
//        npm run release -- 20  (sets 20)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const rd = (f) => readFileSync(new URL(f, root), 'utf8');
const now = +rd('sw.js').match(/golf-toolkit-v(\d+)/)[1];
const next = +process.argv[2] || now + 1;
for (const f of ['index.html', 'app.js', 'sw.js', ...readdirSync(new URL('src/', root)).map((x) => `src/${x}`)]) {
  const before = rd(f);
  const after = before.replace(/\?v=\d+/g, `?v=${next}`).replace(/golf-toolkit-v\d+/g, `golf-toolkit-v${next}`).replace(/· v\d+<\/small>/, `· v${next}</small>`);
  if (after !== before) writeFileSync(new URL(f, root), after);
}
console.log(`version ${now} -> ${next}`);
