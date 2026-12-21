// "Where the prints live" — the Instagram video of the editions: a globe that
// stops at every place a print has been collected, home photos between some
// stops, then every collected work with the share of its edition collected.
//
//   node scripts/reel/render.mjs                  all four cuts → scripts/reel/out/
//   node scripts/reel/render.mjs --feed --renders  one cut
//   node scripts/reel/render.mjs --stills 7,30,44  stills only, for checking
//
// --feed     4:5 feed post (1080×1350) instead of the 9:16 Reel (1080×1920)
// --renders  include the rendered room mockups (homes.json "render": true)
//
// Data comes from scripts/editions-ledger.json: update it first. Needs
// Chromium/Playwright, ffmpeg and the Courier New font installed (fc-list).
import { buildData } from './build-data.mjs';
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..'), OUT = join(HERE, 'out');
const args = process.argv.slice(2);
const stillsArg = args.includes('--stills') ? args[args.indexOf('--stills') + 1] : null;

if (!/Courier New/.test(execSync('fc-list 2>/dev/null || true').toString())) {
  console.error('Courier New is not installed (fc-list). The house font must be real Courier New, not a fallback:\n' +
    '  curl -LO https://downloads.sourceforge.net/corefonts/courie32.exe && cabextract -L -F "cour*.ttf" -d ~/.fonts courie32.exe && fc-cache -f');
  process.exit(1);
}

const data = buildData();
console.log(`data as of ${data.asOf}`);
const FILES = {
  '/': join(HERE, 'reel.html'), '/data.json': join(OUT, 'data.json'), '/land.json': join(HERE, 'land.json'),
  '/homes.json': join(HERE, 'homes.json'),
  '/lib/d3-array.min.js': join(ROOT, 'node_modules/d3-array/dist/d3-array.min.js'),
  '/lib/d3-geo.min.js': join(ROOT, 'node_modules/d3-geo/dist/d3-geo.min.js'),
};

async function cut({ feed, renders }) {
  const name = `where-the-prints-live-${feed ? '4x5' : '9x16'}${renders ? '-with-renders' : ''}`;
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: feed ? 1350 : 1920 }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.log('pageerror:', e.message));
  // a fake origin, so the canvas is not tainted by the photos and can be exported
  await p.route('http://reel.local/**', (r) => {
    const u = decodeURIComponent(new URL(r.request().url()).pathname);
    const f = FILES[u] ?? (u.startsWith('/homes/') ? join(HERE, u) : join(ROOT, u));
    return existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: '' });
  });
  const q = [feed && 'feed', renders && 'renders'].filter(Boolean).join('&');
  await p.goto('http://reel.local/' + (q ? '?' + q : ''));
  await p.evaluate(() => window.ready);
  const total = await p.evaluate(() => REEL.total);
  console.log(`${name}: ${total.toFixed(1)} s; route ${await p.evaluate(() => STOPS.map((s) => s.p.name).join(' → '))}`);
  console.log(`${name}: photos ${await p.evaluate(() => PHOTOS.map((p) => `${p.file} @${p.t0.toFixed(1)}s`).join(', '))}`);
  const frame = (t) => p.evaluate((t) => { REEL.draw(t); return document.getElementById('c').toDataURL('image/png'); }, t);
  const png = (d) => Buffer.from(d.split(',')[1], 'base64');
  if (stillsArg) {
    for (const t of stillsArg.split(',')) writeFileSync(join(OUT, `${name}-${t}.png`), png(await frame(+t)));
  } else {
    const fps = 30, n = Math.ceil(total * fps), file = join(OUT, name + '.mp4');
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'slow', '-crf', '18', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
    for (let i = 0; i < n; i++) {
      if (!ff.stdin.write(png(await frame(i / fps)))) await new Promise((r) => ff.stdin.once('drain', r));
      if (i % 300 === 0) console.log(`${name}: frame ${i}/${n}`);
    }
    ff.stdin.end();
    await new Promise((r) => ff.on('close', r));
    console.log(`${name}: ${total.toFixed(1)} s → ${file}`);
  }
  await b.close();
}

mkdirSync(OUT, { recursive: true });
const one = args.includes('--feed') || args.includes('--renders');
const cuts = one ? [{ feed: args.includes('--feed'), renders: args.includes('--renders') }]
  : [{ feed: false, renders: false }, { feed: false, renders: true }, { feed: true, renders: false }, { feed: true, renders: true }];
await Promise.all(cuts.map(cut));
