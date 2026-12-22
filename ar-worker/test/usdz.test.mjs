// Stubs the site fetch and the edge cache so the endpoint can be exercised
// without a deploy. Run with `npm test` (no dependencies, Node 18+).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker, { jpegSize, sheetFor, buildUSDA, SQUARE } from '../src/index.js';

const JPEG = new Uint8Array(readFileSync(new URL('../../images/prints/web/naija-chairwoman.jpg', import.meta.url)));
const fetched = [];
globalThis.fetch = async (url) => {
  fetched.push(String(url));
  return String(url).endsWith('/naija-chairwoman.jpg') ? new Response(JPEG) : new Response('nope', { status: 404 });
};
const stored = new Map();
globalThis.caches = { default: { async match(r) { return stored.get(r.url); }, async put(r, res) { stored.set(r.url, res); } } };
const ctx = { waitUntil(p) { return p; } };
const env = { SITE: 'https://folaadeleke.com' };
const get = (path) => worker.fetch(new Request('https://fa-print-ar.example' + path), env, ctx);

// JPEG dimensions and the A-series fit
const d = jpegSize(JPEG);
assert.ok(d && d.width > 0 && d.height > d.width, 'reads JPEG size');
const sh = sheetFor(0.829, 'A2');
assert.equal(sh.w, 420); assert.equal(sh.h, 594);
assert.ok(Math.abs(sh.iw - 420) < 1e-9 || Math.abs(sh.ih - 594) < 1e-9, 'image fills one side of the sheet');
const sq = sheetFor(1, 'A3');
assert.equal(sq.iw, 297); assert.equal(sq.ih, 297);
assert.equal(sq.w, 297); assert.equal(sq.h, 297, 'a square work is printed on a square sheet');

// A near-square work printed square: square sheet, filled, trimmed rather than banded
const near = sheetFor(0.9, 'A0', 0.5);
assert.equal(near.w, 841); assert.equal(near.h, 841); assert.equal(near.ih, 841);
assert.ok(Math.abs(near.uv.v1 - near.uv.v0 - 0.9) < 1e-9 && Math.abs(near.uv.v0 - 0.05) < 1e-9);
// The worker's list matches the cards marked on the prints page
const page = readFileSync(new URL('../../prints/index.html', import.meta.url), 'utf8');
const marked = Object.fromEntries([...page.matchAll(/<a class="hang[^"]*" href="#[^"]+" id="([^"]+)"[^>]*?data-square="([^"]+)"/g)].map((m) => [m[1], Number(m[2])]));
assert.deepEqual(SQUARE, marked);

// A framed A2: 200, a zip whose data start on 64-byte boundaries, stage first
let res = await get('/usdz/naija-chairwoman/A2-framed.usdz');
assert.equal(res.status, 200);
assert.equal(res.headers.get('content-type'), 'model/vnd.usdz+zip');
const zip = new Uint8Array(await res.arrayBuffer());
const names = [];
let off = 0;
while (new DataView(zip.buffer).getUint32(off, true) === 0x04034b50) {
  const dv = new DataView(zip.buffer, off);
  const size = dv.getUint32(18, true), n = dv.getUint16(26, true), e = dv.getUint16(28, true);
  names.push(new TextDecoder().decode(zip.subarray(off + 30, off + 30 + n)));
  assert.equal((off + 30 + n + e) % 64, 0, 'file data 64-byte aligned');
  off += 30 + n + e + size;
}
assert.deepEqual(names, ['model.usda', 'textures/print.jpg']);
assert.ok(fetched[0].endsWith('/images/prints/web/naija-chairwoman.jpg'));

// The stage: vertical anchoring, default rotation, framed layers
const usda = buildUSDA({ aspect: 0.829, size: 'A2', framed: true, rot: -90, title: 'Naija Chairwoman' });
assert.match(usda, /planeAnchoring:alignment = "vertical"/);
assert.match(usda, /xformOp:rotateX = -90/);
for (const part of ['Moulding', 'Mat', 'Sheet', 'Image']) assert.match(usda, new RegExp(`def Mesh "${part}"`));
// framed outer = 420 + 2*60 = 540 mm wide → half-width 0.27 m
assert.match(usda, /\(-0\.27, -0\.357, 0\)/);
const bare = buildUSDA({ aspect: 0.829, size: 'A3', framed: false, rot: 0, title: 'x' });
assert.doesNotMatch(bare, /Moulding|"Mat"|"Frame"/);
// Two finishes: black (also the old -framed) and white; the lip stands proud of the mat
const black = buildUSDA({ aspect: 0.829, size: 'A2', frame: 'black', rot: -90, title: 'Naija Chairwoman' });
const white = buildUSDA({ aspect: 0.829, size: 'A2', frame: 'white', rot: -90, title: 'x' });
assert.match(black, /diffuseColor = \(0\.012, 0\.012, 0\.012\)/);
assert.match(white, /def Material "Frame"[\s\S]*diffuseColor = \(0\.8, 0\.8, 0\.8\)/);
assert.equal(usda, black, 'framed: true is the black frame');
assert.match(white, /, 0\.036\)/, 'lip front at 30 + 6 mm');
assert.equal((await get('/usdz/naija-chairwoman/A2-white.usdz')).status, 200);
assert.equal((await get('/usdz/naija-chairwoman/A2-black.usdz')).status, 200);
assert.equal((await get('/usdz/naija-chairwoman/A2-oak.usdz')).status, 404);

// Cached second time; rot is part of the key
await get('/usdz/naija-chairwoman/A2-framed.usdz');
assert.equal(fetched.length, 3, 'second request served from cache');
assert.equal((await get('/usdz/naija-chairwoman/A2-framed.usdz?rot=90')).status, 200);
assert.equal(fetched.length, 4);

// Refusals
assert.equal((await get('/usdz/naija-chairwoman/A4.usdz')).status, 404);
assert.equal((await get('/usdz/../secrets/A1.usdz')).status, 404);
assert.equal((await get('/usdz/no-such-print/A1.usdz')).status, 404);
assert.equal((await get('/usdz/naija-chairwoman/A1.usdz?rot=45')).status, 400);
assert.equal((await get('/health')).status, 200);

console.log('usdz: all passed');
