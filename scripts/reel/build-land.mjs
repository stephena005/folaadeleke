// Rebuilds land.json, the dot grid the globe is drawn from (lon/lat points on
// land, Natural Earth 1:50m via world-atlas). Only needed to change the grid.
// Usage: node scripts/reel/build-land.mjs
import { geoContains } from 'd3-geo';
import { feature } from 'topojson-client';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const topo = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('world-atlas/land-50m.json'), 'utf8'));
const land = feature(topo, topo.objects.land);
const pts = [], step = 1.55;
for (let lat = -58; lat <= 82; lat += step) {
  const dl = step / Math.max(0.15, Math.cos(lat * Math.PI / 180));
  for (let lon = -180; lon < 180; lon += dl) if (geoContains(land, [lon, lat])) pts.push([+lon.toFixed(2), +lat.toFixed(2)]);
}
writeFileSync(join(HERE, 'land.json'), JSON.stringify(pts));
console.log(pts.length, 'land dots');
