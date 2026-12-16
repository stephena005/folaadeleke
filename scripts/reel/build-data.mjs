// Builds out/data.json for the "Where the prints live" video from the editions
// ledger (scripts/editions-ledger.json) and the wall, via build-editions.mjs.
// Usage: node scripts/reel/build-data.mjs
import { editionStanding } from '../build-editions.mjs';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..');
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, '’').replace(/&quot;/g, '"');

export function buildData() {
  const s = editionStanding();
  const rows = s.rows.filter((r) => r.sold + r.proofsPlaced > 0)
    .sort((a, b) => b.sold / b.ed.size - a.sold / a.ed.size || a.title.localeCompare(b.title))
    .map((r) => ({ title: decode(r.title), sold: r.sold, size: r.ed.size,
      thumb: r.thumb && existsSync(join(ROOT, r.thumb)) ? r.thumb : null }));
  const out = { asOf: s.asOfLabel, works: s.collected, allWorks: s.rows.length, countries: s.countries.size,
    places: s.places.map(({ name, lon, lat, country }) => ({ name, lon, lat, country })), rows };
  mkdirSync(join(HERE, 'out'), { recursive: true });
  writeFileSync(join(HERE, 'out', 'data.json'), JSON.stringify(out, null, 1));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const d = buildData();
  console.log(`as of ${d.asOf}: ${d.places.length} places, ${d.countries} countries, ${d.rows.length} works collected`);
}
