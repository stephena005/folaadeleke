#!/usr/bin/env node
// In Residence: collectors' walls at /residence.
//
//   npm run residence -- --photo ~/Downloads/wall.jpg --print throne \
//       --edition 4/15 --size A2 --place Hackney [--dry-run]
//   npm run residence -- --photo figure.jpg --print mama-comfort --place Lagos
//   npm run residence -- --remove throne-2       # a collector asks to come down
//   npm run residence -- --sync                  # re-derive counts and the gate
//
// Only ever run it for a collector who said yes to publishing, and use the
// place they chose ("--place none" leaves it out). Never a name: the
// caption is the work, the edition and the area.
//
// The <figure>s between RESIDENCE:START / RESIDENCE:END on
// residence/index.html are the record; everything else is derived from them
// on every run, so the page and the prints wall can't drift apart:
//   - the count line under the heading, or the empty state;
//   - the launch gate: the page stays noindex and out of the sitemap, and
//     the prints detail view doesn't link to it, until LAUNCH_AT homes are
//     up, because a wall of two photos reads as a failure, not a status;
//   - data-residence="<n>" on each print's .hang in prints/index.html, which
//     the detail view turns into "In residence · n homes".
// The photo goes through scripts/export-residence-photo.py, which strips
// EXIF (GPS included). scripts/check-site.mjs fails a commit whose page and
// prints wall disagree, or whose residence images carry metadata.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = 'residence/index.html';
const PRINTS = 'prints/index.html';
const SITEMAP = 'sitemap.xml';
const IMG_DIR = 'images/residence';
export const LAUNCH_AT = 6;

// Works that aren't on the prints wall.
const OBJECTS = {
  'mama-comfort': { title: 'Mama Comfort', href: '/products/mama-comfort', kind: 'Figure' },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const HOME_RE = /[ \t]*<figure class="home" id="([^"]+)" data-print="([^"]+)">[\s\S]*?<\/figure>\n?/g;

export function readHomes(page) {
  const block = between(page, 'RESIDENCE:START', 'RESIDENCE:END');
  return [...block.matchAll(HOME_RE)].map((m) => ({ id: m[1], slug: m[2], html: m[0].trim() }));
}

function between(text, a, b) {
  const i = text.indexOf(`<!-- ${a} -->`), j = text.indexOf(`<!-- ${b} -->`);
  if (i < 0 || j < i) throw new Error(`${a} / ${b} markers missing`);
  return text.slice(i + a.length + 9, j);
}

function replaceBetween(text, a, b, inner) {
  const i = text.indexOf(`<!-- ${a} -->`), j = text.indexOf(`<!-- ${b} -->`);
  if (i < 0 || j < i) throw new Error(`${a} / ${b} markers missing`);
  return text.slice(0, i + a.length + 9) + inner + text.slice(j);
}

// Everything derived from the homes. Pure, so check-site can call it.
export function render(page, prints, homes = readHomes(page)) {
  const launched = homes.length >= LAUNCH_AT;
  const works = new Set(homes.map((h) => h.slug)).size;

  let out = replaceBetween(page, 'RESIDENCE:START', 'RESIDENCE:END', homes.length
    ? '\n' + homes.map((h) => '      ' + h.html).join('\n') + '\n      '
    : '\n      <p class="res-empty">The first homes are being hung.</p>\n      ');
  out = replaceBetween(out, 'RESIDENCE:COUNT', '/RESIDENCE:COUNT', homes.length
    ? `<div class="res-count">${plural(homes.length, 'home', 'homes')} &nbsp;&middot;&nbsp; ${plural(works, 'work', 'works')}</div>`
    : '');
  out = out.replace(/<meta name="robots" content="[^"]*" data-residence-gate \/>/,
    `<meta name="robots" content="${launched ? 'index, follow' : 'noindex'}" data-residence-gate />`);

  const counts = {};
  for (const h of homes) counts[h.slug] = (counts[h.slug] || 0) + 1;
  const printsOut = prints.replace(/(<a class="hang[^"]*" href="#([^"]+)" id="[^"]+"\n\s+data-n="[^>]*?)( data-residence="\d+")?(>)/g,
    (m, head, slug, _old, close) => head + (launched && counts[slug] ? ` data-residence="${counts[slug]}"` : '') + close);
  return { page: out, prints: printsOut, launched, homes };
}

// ── CLI ───────────────────────────────────────────────────────────────────
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function die(msg) { console.error(`residence: ${msg}`); process.exit(1); }

function parseArgs(argv) {
  const a = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--dry-run') a.dryRun = true;
    else if (k === '--sync') a.sync = true;
    else if (['--photo', '--print', '--edition', '--size', '--place', '--remove'].includes(k)) a[k.slice(2)] = argv[++i];
    else die(`unknown argument ${k}`);
  }
  return a;
}

function workFor(slug, prints) {
  if (OBJECTS[slug]) return OBJECTS[slug];
  const m = prints.match(new RegExp(`<a class="hang[^"]*" href="#${slug}" id="${slug}"\\n\\s+data-n="\\d+" data-title="([^"]+)"`));
  if (!m) die(`no print "${slug}" on ${PRINTS} (or object in OBJECTS) — use the slug from /prints#<slug>`);
  return { title: m[1].replace(/&amp;/g, '&'), href: `/prints#${slug}`, kind: null };
}

function figure({ id, slug, work, edition, size, place, width, height }) {
  const meta = [work.kind, edition && `Edition ${edition}`, size].filter(Boolean).join(' · ');
  const where = place ? `In residence, ${place}` : 'In residence';
  const alt = `${work.title} by Fola Adeleke in a collector’s home${place ? ` in ${place}` : ''}`;
  return `<figure class="home" id="${id}" data-print="${slug}">` +
    `<a href="${work.href}"><img src="/${IMG_DIR}/${id}.jpg" width="${width}" height="${height}" alt="${esc(alt)}" loading="lazy" decoding="async" /></a>` +
    `<figcaption><b>${esc(work.title)}</b>${meta ? `<span>${esc(meta)}</span>` : ''}<span>${esc(where)}</span></figcaption></figure>`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const read = (p) => readFileSync(resolve(repoRoot, p), 'utf8');
  const page = read(PAGE), prints = read(PRINTS);
  let homes = readHomes(page);
  const wasLaunched = homes.length >= LAUNCH_AT;
  let photoOut = null, removed = null;

  if (args.remove) {
    removed = homes.find((h) => h.id === args.remove) || die(`no home "${args.remove}" — ids are on the <figure>s in ${PAGE}`);
    homes = homes.filter((h) => h !== removed);
  } else if (args.photo) {
    if (!args.print) die('--print <slug> is required');
    if (!existsSync(args.photo)) die(`no such photo: ${args.photo}`);
    const work = workFor(args.print, prints);
    if (!OBJECTS[args.print] && !/^\d+\/\d+$/.test(args.edition || '')) die('--edition is required for a print, as on the certificate: e.g. 4/15');
    if (args.size && !/^A[1-3]$/.test(args.size)) die('--size is A1, A2 or A3');
    const place = !args.place || args.place.toLowerCase() === 'none' ? null : args.place.trim();
    if (!args.place) die('--place is required: the area the collector chose, or "none"');
    const n = 1 + Math.max(0, ...homes.filter((h) => h.slug === args.print).map((h) => +h.id.split('-').pop() || 0));
    const id = `${args.print}-${n}`;
    photoOut = `${IMG_DIR}/${id}.jpg`;
    let width = 1200, height = 1600;
    if (!args.dryRun) {
      const out = execFileSync('python3', [resolve(repoRoot, 'scripts/export-residence-photo.py'), args.photo, resolve(repoRoot, photoOut)], { encoding: 'utf8' });
      [width, height] = out.trim().split(/\s+/).map(Number);
    }
    homes = [{ id, slug: args.print, html: figure({ id, slug: args.print, work, edition: args.edition, size: args.size, place, width, height }) }, ...homes];
  } else if (!args.sync) {
    die('nothing to do: pass --photo/--print, --remove <id> or --sync');
  }

  const r = render(page, prints, homes);
  let sitemap = read(SITEMAP);
  const loc = '<loc>https://folaadeleke.com/residence</loc>';
  if (r.launched && !sitemap.includes(loc)) {
    sitemap = sitemap.replace('</urlset>', `  <url>\n    ${loc}\n    <lastmod>${today()}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>\n</urlset>`);
  } else if (!r.launched && sitemap.includes(loc)) {
    sitemap = sitemap.replace(new RegExp(`\\s*<url>\\s*${loc.replace(/[/.]/g, '\\$&')}[\\s\\S]*?</url>`), '');
  }

  const tag = args.dryRun ? '[dry run] ' : '';
  if (photoOut) console.log(`${tag}added ${homes[0].id} → ${photoOut} (EXIF stripped)`);
  if (removed) console.log(`${tag}removed ${removed.id}`);
  console.log(`${tag}${plural(homes.length, 'home', 'homes')} · ${r.launched ? 'launched' : `not launched (launches at ${LAUNCH_AT})`}`);
  if (r.launched !== wasLaunched) console.log(`${tag}${r.launched ? 'LAUNCH: /residence is now indexed and in the sitemap; prints link to it' : 'below the launch line again: /residence is noindex and unlinked'}`);
  if (args.dryRun) return;

  writeFileSync(resolve(repoRoot, PAGE), r.page);
  writeFileSync(resolve(repoRoot, PRINTS), r.prints);
  writeFileSync(resolve(repoRoot, SITEMAP), sitemap);
  if (removed) {
    const img = resolve(repoRoot, `${IMG_DIR}/${removed.id}.jpg`);
    if (existsSync(img)) unlinkSync(img);
    console.log(`commit and push to take it down; to clear it from git history too, ask before rewriting anything.`);
  }
  if (r.launched !== wasLaunched) execFileSync('node', [resolve(repoRoot, 'scripts/update-sitemap.mjs')], { stdio: 'inherit' });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
