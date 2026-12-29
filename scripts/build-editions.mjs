#!/usr/bin/env node
// Builds /editions: how many of each edition are placed and how many remain,
// and a map of where the placed prints now hang.
//
//   npm run editions                          # rebuild the page from the ledger
//   npm run editions -- --refresh             # pull orders from Shopify first
//   npm run editions -- --orders orders.json  # …or from a saved orders query
//   npm run editions -- --dry-run             # print the figures, write nothing
//
// EDITION SIZE. A work's edition is its wall label, data-edition on
// prints/index.html: "Edition of 15", or with artist's proofs
// "Edition of 15 + 2 AP". hang-print.mjs --edition sets it. Works that are not
// on the wall (a grand edition sold from its own product, a retired work)
// take theirs from `works` in the ledger. The count is per artwork across all
// sizes, the way the certificates are numbered (Loud Celebration 1–9 spans A1
// and A2); the A3s sold before December 2026 count too. Shopify stock is per
// size, so it cannot say how many of an edition are left: this counts orders.
//
// THE LOCK. Once a work has placed a print, its edition is the promise that
// buyer paid for. The first build after its first sale records the label in
// `declared`, and from then on this script and check-site.mjs refuse a label
// that differs: no larger edition, no proofs added after the fact. To offer
// more, release a new edition under its own handle (add it to `works`, with
// `after` to sit it under the original) — never re-label the old one.
//
// ARTIST'S PROOFS. Shown beside the numbered edition, never counted in
// "Available": proofs are not on general sale. Record a placed proof in
// `offShop` with "proof": true. Shopify orders always count as numbered.
//
// Sources, in scripts/editions-ledger.json:
//   shop      — generated. Shopify orders, less test, cancelled and refunded
//               lines (currentQuantity), and less orders refunded in full. A buyer
//               who was refunded but kept the print goes in offShop.
//               Rewritten by --refresh / --orders.
//   declared  — generated. The lock above.
//   offShop   — by hand. Sales that never went through Shopify (the
//               Wheatbaker commission, proofs). One line per print, with the
//               place it went to.
//   works     — by hand. Editions not on the wall: { title, edition, after? }.
//
// PRIVACY. This repository and the page are public. Nothing about a buyer is
// stored here: orders are reduced to a count per work, a count per region (a
// US state, a Canadian province, a UK postcode region or a country) and the
// list of metro areas prints have gone to, with no count. The page's map shows
// them and never says which work went where, or how many. Metro areas are the
// postcode ranges in lib/cities.mjs; an address outside them shows as its region. A shipping
// address that resolves to no region below is reported and left out, never
// guessed: add a row to PLACES / a rule to placeFor() on purpose.
//
// --orders takes the JSON of an Admin GraphQL orders query (data.orders.nodes
// with test, cancelledAt, displayFinancialStatus, shippingAddress { zip provinceCode countryCodeV2 }
// and lineItems { currentQuantity product { handle } }). Keep that file
// outside the repository: it is personal data.
//
// --refresh needs SHOPIFY_STORE, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET
// (the "Editions page refresh" app; see scripts/lib/shopify-token.mjs) in .env.
// The app needs read_orders, read_products and read_all_orders: without the
// last, Shopify returns only the last 60 days of orders, and every older sale
// would silently drop off the count.
//
// --no-decrease refuses a refresh in which any work's Shopify count goes
// down (exit 1, nothing written). The daily workflow
// (.github/workflows/editions-refresh.yml) always passes it: a fall is far
// more likely a token that cannot see old orders than a refund, and a
// genuine refund is a change a person should make by hand.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEdition } from './lib/edition.mjs';
import { CITIES, metroFor } from './lib/cities.mjs';
import { hasShopifyAccess, shopifyToken } from './lib/shopify-token.mjs';

const API_VERSION = '2026-10';
const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '..');
const PRINTS = resolve(repoRoot, 'prints/index.html');
const LEDGER = resolve(scriptDir, 'editions-ledger.json');
const LAND = resolve(scriptDir, 'templates/editions-land.json');
const OUTLINES = resolve(scriptDir, 'templates/editions-outlines.json');
const TEMPLATE = resolve(scriptDir, 'templates/editions-page.html');
const OUT = resolve(repoRoot, 'editions/index.html');

// Places on the map. [label, longitude, latitude, country]. The point is the
// place's main city, so a marker reads as "around here", never an address.
const PLACES = {
  'New York tri-state': [-74.0, 40.75, 'United States'],
  'Washington, D.C. area': [-77.0, 38.9, 'United States'],
  California: [-118.9, 35.5, 'United States'],
  Texas: [-97.2, 30.9, 'United States'],
  Illinois: [-87.65, 41.85, 'United States'],
  Georgia: [-84.4, 33.75, 'United States'],
  Florida: [-81.7, 30.3, 'United States'],
  'North Carolina': [-78.7, 35.8, 'United States'],
  'New Hampshire': [-71.5, 43.2, 'United States'],
  Washington: [-122.3, 47.6, 'United States'],
  Ontario: [-79.4, 43.7, 'Canada'],
  London: [-0.12, 51.5, 'United Kingdom'],
  Hertfordshire: [-0.2, 51.8, 'United Kingdom'],
  Essex: [0.5, 51.75, 'United Kingdom'],
  France: [2.35, 48.85, 'France'],
  Belgium: [4.35, 50.85, 'Belgium'],
  Germany: [13.4, 52.5, 'Germany'],
  Lagos: [3.42, 6.45, 'Nigeria'],
};

const US_STATES = {
  NY: 'New York tri-state', NJ: 'New York tri-state', CT: 'New York tri-state',
  DC: 'Washington, D.C. area', MD: 'Washington, D.C. area', VA: 'Washington, D.C. area',
  CA: 'California', TX: 'Texas', IL: 'Illinois', GA: 'Georgia', FL: 'Florida',
  NC: 'North Carolina', NH: 'New Hampshire', WA: 'Washington',
};
const CA_PROVINCES = { ON: 'Ontario' };
// UK postcode areas (the letters before the first digit). Greater London
// includes the outer areas whose post towns are London boroughs.
const UK_AREAS = {
  London: ['E', 'EC', 'N', 'NW', 'SE', 'SW', 'W', 'WC', 'BR', 'CR', 'DA', 'EN', 'HA', 'IG', 'KT', 'RM', 'SM', 'TW', 'UB'],
  Hertfordshire: ['AL', 'SG', 'WD', 'HP'],
  Essex: ['CM', 'SS', 'CO'],
};
const COUNTRIES = { FR: 'France', BE: 'Belgium', DE: 'Germany' };

export function placeFor(addr) {
  if (!addr) return null;
  const country = addr.countryCodeV2;
  if (country === 'US') return US_STATES[addr.provinceCode] ?? null;
  if (country === 'CA') return CA_PROVINCES[addr.provinceCode] ?? null;
  if (country === 'GB') {
    const area = (addr.zip || '').trim().toUpperCase().match(/^[A-Z]{1,2}/)?.[0];
    for (const [place, areas] of Object.entries(UK_AREAS)) if (areas.includes(area)) return place;
    return null;
  }
  return COUNTRIES[country] ?? null;
}

/**
 * The metro area to name for an address, or null if it is outside them all.
 * The home counties on the map count as London.
 */
export function cityFor(addr) {
  if (addr?.countryCodeV2 === 'GB') return placeFor(addr) ? 'London' : null;
  return metroFor(addr);
}

// One parser for every edition label: the wall, the ledger and the certificates.
export { parseEdition };

/** Reduce orders to { sold: {handle: n}, places: {place: n} }. */
export function tally(orders, known) {
  const sold = {};
  const places = {};
  const cities = new Set();
  const unplaced = [];
  const unlisted = [];
  for (const o of orders) {
    // A refund of the money alone leaves currentQuantity untouched, so the
    // order's own status has to be read too.
    if (o.test || o.cancelledAt || o.displayFinancialStatus === 'REFUNDED') continue;
    let prints = 0;
    for (const li of o.lineItems?.nodes ?? []) {
      const handle = li.product?.handle;
      const qty = li.currentQuantity ?? 0;
      if (!handle || qty <= 0 || !known.has(handle)) continue; // figures, wallpapers, refunds
      sold[handle] = (sold[handle] ?? 0) + qty;
      prints += qty;
    }
    if (!prints) continue;
    const place = placeFor(o.shippingAddress);
    const code = `${o.shippingAddress?.countryCodeV2 ?? '??'}/${o.shippingAddress?.provinceCode ?? '-'}`;
    if (place) places[place] = (places[place] ?? 0) + prints;
    else unplaced.push(code);
    const city = cityFor(o.shippingAddress);
    if (city || place) cities.add(city ?? place);
    if (!city && place) unlisted.push(code);
  }
  return { sold: sortObj(sold), places: sortObj(places), cities: [...cities].sort((a, b) => a.localeCompare(b)), unplaced, unlisted };
}

function sortObj(o) {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
}

/** Works on the wall, in hanging order: { handle, title, n, id, thumb, edition }. */
export function wallWorks(html) {
  const wall = html.slice(Math.max(0, html.indexOf('id="track"')));
  const works = [];
  const re = /<a class="hang[^"]*" href="#([^"]+)"[^>]*?\s+data-n="(\d+)" data-title="([^"]+)" data-edition="([^"]*)"[^>]*?data-shop="https:\/\/shop\.folaadeleke\.com\/products\/([^"?#/]+)"[\s\S]*?<img src="\/images\/prints\/web\/([^"]+)"/g;
  for (const m of wall.matchAll(re)) {
    if (works.some((w) => w.handle === m[5])) continue;
    works.push({ id: m[1], n: +m[2], title: m[3], edition: m[4], handle: m[5], thumb: `/images/prints/thumbs/${m[6]}` });
  }
  return works;
}

/**
 * Every row the page shows, in order, with its parsed edition and counts.
 * Throws on a label that does not parse.
 */
export function editionRows(ledger, works) {
  const offShop = ledger.offShop ?? [];
  const extra = ledger.works ?? {};
  const sold = { ...(ledger.shop?.sold ?? {}) };
  const proofs = {};
  for (const s of offShop) {
    if (s.proof) proofs[s.handle] = (proofs[s.handle] ?? 0) + s.qty;
    else sold[s.handle] = (sold[s.handle] ?? 0) + s.qty;
  }

  const rows = works.map((w) => ({ ...w, source: `prints/index.html (${w.title})` }));
  const seen = new Set(rows.map((r) => r.handle));
  const pending = [...new Set([...Object.keys(extra), ...Object.keys(sold), ...Object.keys(proofs)])]
    .filter((h) => !seen.has(h)).sort();
  for (const h of pending) {
    const cfg = extra[h];
    if (!cfg) throw new Error(`"${h}" has sales but is neither on the wall nor in the ledger's works — add { "title", "edition" } for it`);
    const row = { handle: h, title: cfg.title, edition: cfg.edition, n: null, id: null, thumb: cfg.thumb ?? null, offWall: true, source: `editions-ledger.json works["${h}"]` };
    const at = cfg.after ? rows.findIndex((r) => r.handle === cfg.after) : -1;
    if (at >= 0) {
      let i = at + 1;
      while (i < rows.length && rows[i].parent === cfg.after) i++;
      rows.splice(i, 0, { ...row, parent: cfg.after });
    } else rows.push(row);
  }

  return rows.map((r) => {
    const ed = parseEdition(r.edition);
    if (!ed) throw new Error(`${r.source}: edition "${r.edition}" does not read as "Edition of N" or "Edition of N + M AP"`);
    return { ...r, ed, sold: sold[r.handle] ?? 0, proofsPlaced: proofs[r.handle] ?? 0 };
  });
}

/** Problems with the lock: a work with placed prints whose label moved. */
export function lockProblems(ledger, rows) {
  const declared = ledger.declared ?? {};
  const out = [];
  for (const r of rows) {
    const was = declared[r.handle];
    const placed = r.sold + r.proofsPlaced;
    if (placed && !was) out.push(`${r.title}: has ${placed} placed but no declared edition — run: npm run editions`);
    if (was && was !== r.ed.label) {
      out.push(`${r.title}: sold as "${was}" but ${r.source} now says "${r.ed.label}". A sold edition cannot change — release a new edition under its own handle instead (see scripts/build-editions.mjs).`);
    }
    if (r.sold > r.ed.size) out.push(`${r.title}: ${r.sold} numbered prints placed, more than an edition of ${r.ed.size}`);
    if (r.proofsPlaced > r.ed.proofs) out.push(`${r.title}: ${r.proofsPlaced} proofs placed, but the edition has ${r.ed.proofs} AP`);
  }
  return out;
}

function loadEnv() {
  const env = { ...process.env };
  const file = resolve(repoRoot, '.env');
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return env;
}

async function fetchOrders(store, token) {
  const query = `query($after: String) { orders(first: 100, after: $after, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes { test cancelledAt displayFinancialStatus shippingAddress { zip provinceCode countryCodeV2 }
      lineItems(first: 50) { nodes { currentQuantity product { handle } } } } } }`;
  const out = [];
  let after = null;
  do {
    const res = await fetch(`https://${store}/admin/api/${API_VERSION}/graphql.json`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-shopify-access-token': token },
      body: JSON.stringify({ query, variables: { after } }),
    });
    if (!res.ok) throw new Error(`Shopify Admin API returned ${res.status} ${res.statusText}`);
    const body = await res.json();
    if (body.errors) throw new Error(JSON.stringify(body.errors));
    out.push(...body.data.orders.nodes);
    after = body.data.orders.pageInfo.hasNextPage ? body.data.orders.pageInfo.endCursor : null;
  } while (after);
  return out;
}

const esc = (s) => String(s).replace(/&(?!(?:[a-z]+|#\d+);)/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function dateLabel(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

// Equal Earth, matching d3-geo's geoEqualEarth (the land grid was made with it).
function project([lon, lat], land) {
  const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
  const lambda = (lon * Math.PI) / 180, phi = (lat * Math.PI) / 180;
  const l = Math.asin(M * Math.sin(phi)), l2 = l * l, l6 = l2 * l2 * l2;
  const x = (lambda * Math.cos(l)) / (M * (A1 + 3 * A2 * l2 + l6 * (7 * A3 + 9 * A4 * l2)));
  const y = l * (A1 + A2 * l2 + l6 * (A3 + A4 * l2));
  return [x * land.scale + land.translate[0], -y * land.scale + land.translate[1]];
}

function renderMap(places, land) {
  const dots = land.dots.split(' ').map((p) => {
    const [x, y] = p.split(',');
    return `M${x} ${y}h0`;
  }).join('');
  // Every place the same size: the map says where prints have been
  // collected, not how many (as the newsletter and the reel do).
  const markers = places.map((p) => {
    const [x, y] = project([p.lon, p.lat], land);
    return `<circle class="mk" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9"><title>${esc(p.name)}</title></circle>`;
  }).join('\n        ');
  return `<svg class="map" viewBox="0 0 ${land.width} ${land.height}" role="img" aria-labelledby="map-title map-desc">
        <title id="map-title">Where the prints live</title>
        <desc id="map-desc">A dot map of North America, Europe and West Africa. Circles mark every place a print has been collected: ${places.map((p) => p.name).join(', ')}.</desc>
        <path class="land" d="${dots}" />
        ${markers}
      </svg>`;
}

// The share of the numbered edition collected, as a bar. Shares, not counts:
// the page, the newsletter and the reel all show how far an edition has gone.
const share = (r) => Math.min(1, r.sold / r.ed.size);
function meter(r) {
  return `<span class="meter" aria-hidden="true"><i style="width:${(100 * share(r)).toFixed(1)}%"></i></span>`;
}

/**
 * The figures the page and the newsletter share: rows, places (biggest first),
 * countries, and how many prints and works are placed.
 */
export function editionSummary(ledger, works) {
  const rows = editionRows(ledger, works);
  const placeCounts = { ...(ledger.shop?.places ?? {}) };
  for (const s of ledger.offShop ?? []) placeCounts[s.place] = (placeCounts[s.place] ?? 0) + s.qty;

  const totalPlaced = rows.reduce((a, r) => a + r.sold + r.proofsPlaced, 0);
  const places = Object.entries(placeCounts)
    .map(([name, count]) => {
      if (!PLACES[name]) throw new Error(`no map position for place "${name}" — add it to PLACES`);
      const [lon, lat, country] = PLACES[name];
      return { name, count, lon, lat, country };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const countries = new Set(places.map((p) => p.country));
  // The page's map: cities, by name only. `places` stays regional, for the
  // newsletter and the reel.
  const names = new Set([...(ledger.shop?.cities ?? []), ...(ledger.offShop ?? []).map((s) => s.place)]);
  const cities = [...names].map((name) => {
    const at = CITIES[name] ?? PLACES[name];
    if (!at) throw new Error(`no map position for "${name}" — add it to lib/cities.mjs`);
    return { name, lon: at[0], lat: at[1], country: at[2] };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const collected = rows.filter((r) => r.sold + r.proofsPlaced).length;
  return { asOf: ledger.asOf, asOfLabel: dateLabel(ledger.asOf), rows, places, cities, countries, totalPlaced, collected };
}

/** The summary as the repo stands now, read from the ledger and the wall. */
export function editionStanding() {
  const ledger = JSON.parse(readFileSync(LEDGER, 'utf8'));
  return editionSummary(ledger, wallWorks(readFileSync(PRINTS, 'utf8')));
}

/** The map as a standalone SVG string, for exporting to an image. */
export function editionMapSvg(places) {
  return renderMap(places, JSON.parse(readFileSync(LAND, 'utf8')));
}

/** Where a place sits on the map, in the land grid's coordinates. */
export function mapPoint(place) {
  return project([place.lon, place.lat], JSON.parse(readFileSync(LAND, 'utf8')));
}

// The page's map. Unlike renderMap (the image the newsletter and reel use) it
// is drawn in outline so it holds up when zoomed. Without script it is a world
// view with every city marked; MAP_SCRIPT adds zoom, pan and selection.
function renderExplorer(cities, land, outlines) {
  const at = cities.map((c) => ({ ...c, xy: project([c.lon, c.lat], land).map((v) => +v.toFixed(2)) }));
  const markers = at.map((c, i) =>
    `<circle class="mk" data-i="${i}" cx="${c.xy[0]}" cy="${c.xy[1]}" r="4"><title>${esc(c.name)}, ${esc(c.country)}</title></circle>`).join('\n          ');
  const byCountry = {};
  at.forEach((c, i) => (byCountry[c.country] ??= []).push({ ...c, i }));
  const list = Object.entries(byCountry)
    .sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b))
    .map(([country, items]) => `        <div class="country" data-country="${esc(country)}">
          <h3><button type="button">${esc(country)}</button></h3>
          <ul>
            ${items.map((c) => `<li><button type="button" data-i="${c.i}" aria-pressed="false">${esc(c.name)}</button></li>`).join('\n            ')}
          </ul>
        </div>`).join('\n');
  return `<div class="explorer">
        <div class="views" role="group" aria-label="Map view" hidden></div>
        <div class="stage">
          <svg class="map" viewBox="0 0 ${land.width} ${land.height}" data-w="${land.width}" data-h="${land.height}" role="group" aria-label="Map of the metro areas where prints have been collected">
          <path class="states" d="${outlines.states}" />
          <path class="coast" d="${outlines.countries}" />
          ${markers}
          <g class="labels" aria-hidden="true"></g>
          </svg>
          <div class="zoom" hidden><button type="button" data-zoom="0.5" aria-label="Zoom in">+</button><button type="button" data-zoom="2" aria-label="Zoom out">&#8722;</button></div>
        </div>
        <p class="readout" aria-live="polite">Choose an area.</p>
      </div>
      <div class="cities">
${list}
      </div>`;
}

const MAP_CSS = `    .views { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .views[hidden], .zoom[hidden] { display: none; }
    .views button, .zoom button { font-family: var(--font); font-size: 10px; letter-spacing: 0.15em; text-transform: uppercase; background: var(--white); color: var(--black); border: 1px solid var(--black); padding: 7px 10px; cursor: pointer; }
    .views button[aria-pressed="true"] { background: var(--black); color: var(--white); }
    .stage { position: relative; border: 1px solid var(--grey-light); }
    .map { display: block; width: 100%; height: auto; aspect-ratio: 1000 / 483; user-select: none; -webkit-user-select: none; }
    .map.zoomed { cursor: grab; touch-action: none; }
    .map path { fill: none; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
    .map .coast { stroke: #8f8f8f; stroke-width: 0.8; }
    .map .states { stroke: #d4d4d4; stroke-width: 0.8; }
    .map .mk { fill: var(--black); stroke: var(--white); stroke-width: 1.5; vector-effect: non-scaling-stroke; cursor: pointer; }
    .map .mk.group { fill: var(--white); stroke: var(--black); stroke-width: 2.5; }
    .map .mk.on { fill: var(--black); stroke: var(--black); stroke-width: 2; paint-order: stroke; }
    .map .labels text { font-family: var(--font); fill: var(--black); stroke: var(--white); paint-order: stroke; pointer-events: none; }
    .zoom { position: absolute; top: 8px; right: 8px; display: flex; flex-direction: column; }
    .zoom button { width: 32px; height: 32px; padding: 0; font-size: 16px; letter-spacing: 0; }
    .zoom button + button { border-top: none; }
    .readout { font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; padding: 10px 0; min-height: 36px; }
    .cities { columns: 3; column-gap: 32px; padding-top: 16px; border-top: 1px solid var(--grey-light); }
    .country { margin-bottom: 18px; }
    .country h3 { break-after: avoid; margin-bottom: 4px; }
    .cities ul { list-style: none; }
    .cities li { break-inside: avoid; }
    .cities button { font-family: var(--font); font-size: 11px; letter-spacing: 0.06em; background: none; border: none; border-bottom: 1px solid transparent; color: var(--black); padding: 4px 0; cursor: pointer; text-align: left; }
    .cities h3 button { font-size: 10px; font-weight: normal; letter-spacing: var(--spacing); text-transform: uppercase; color: var(--grey-mid); }
    .cities button:hover { border-bottom-color: var(--black); }
    .cities button[aria-pressed="true"] { font-weight: bold; border-bottom-color: var(--black); }
    @media (max-width: 768px) { .cities { columns: 2; column-gap: 16px; } .map { aspect-ratio: 4 / 3; } }`;

const MAP_SCRIPT = `    (function () {
      var svg = document.querySelector('.explorer .map');
      if (!svg) return;
      var W = +svg.dataset.w, H = +svg.dataset.h;
      var marks = Array.prototype.slice.call(svg.querySelectorAll('.mk'));
      var pts = marks.map(function (m) {
        var t = m.querySelector('title').textContent;
        return { x: +m.getAttribute('cx'), y: +m.getAttribute('cy'), title: t, name: t.slice(0, t.lastIndexOf(', ')), country: t.slice(t.lastIndexOf(', ') + 2) };
      });
      var labels = svg.querySelector('.labels');
      var readout = document.querySelector('.explorer .readout');
      var listButtons = Array.prototype.slice.call(document.querySelectorAll('.cities button[data-i]'));
      var views = document.querySelector('.explorer .views');
      var box = { x: 0, y: 0, w: W }, selected = -1, groups = [], frame = 0;
      var all = pts.map(function (p, i) { return i; });

      function ratio() { return svg.clientHeight / svg.clientWidth || H / W; }
      // The box that holds the given cities, never tighter than min units wide.
      function fit(ids, min) {
        var xs = ids.map(function (i) { return pts[i].x; }), ys = ids.map(function (i) { return pts[i].y; });
        var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
        var w = Math.max((x1 - x0) * 1.35, (y1 - y0) * 1.35 / ratio(), min || 12);
        return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - w * ratio() / 2, w: w };
      }
      function clamp(b) {
        var w = Math.min(Math.max(b.w, 4), Math.max(W, H / ratio()));
        var h = w * ratio();
        var x = w >= W ? (W - w) / 2 : Math.min(Math.max(b.x, 0), W - w);
        var y = h >= H ? (H - h) / 2 : Math.min(Math.max(b.y, 0), H - h);
        return { x: x, y: y, w: w };
      }
      // Cities too close to tell apart at this zoom share one ringed marker.
      function draw() {
        var unit = box.w / (svg.clientWidth || W);   // map units per CSS pixel
        svg.setAttribute('viewBox', [box.x, box.y, box.w, box.w * ratio()].join(' '));
        svg.classList.toggle('zoomed', box.w < W * 0.99);
        groups = [];
        var order = selected < 0 ? all : [selected].concat(all.filter(function (i) { return i !== selected; }));
        order.forEach(function (i) {
          var p = pts[i];
          var g = groups.filter(function (g) { return Math.hypot(g.x - p.x, g.y - p.y) < 11 * unit; })[0];
          if (g) g.ids.push(i); else groups.push({ x: p.x, y: p.y, lead: i, ids: [i] });
        });
        marks.forEach(function (m) { m.style.display = 'none'; m.classList.remove('group', 'on'); });
        labels.textContent = '';
        var taken = [];
        groups.forEach(function (g) {
          var m = marks[g.lead], many = g.ids.length > 1, on = g.lead === selected;
          m.style.display = '';
          m.setAttribute('r', (on ? 7 : many ? 5 : 4.5) * unit);
          m.classList.toggle('group', many && !on);
          m.classList.toggle('on', on);
          if (box.w > W * 0.3 && !on) return;
          var text = pts[g.lead].name + (many ? ' +' + (g.ids.length - 1) : '');
          var wide = text.length * 6.6 * unit;
          var left = g.x + wide + 10 * unit > box.x + box.w;
          var r = { x: left ? g.x - 9 * unit - wide : g.x + 9 * unit, y: g.y - 6 * unit, w: wide, h: 12 * unit };
          if (!on && taken.some(function (t) { return r.x < t.x + t.w && t.x < r.x + r.w && r.y < t.y + t.h && t.y < r.y + r.h; })) return;
          taken.push(r);
          var el = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          el.setAttribute('x', r.x); el.setAttribute('y', g.y + 3.6 * unit);
          el.setAttribute('font-size', 11 * unit); el.setAttribute('stroke-width', 3 * unit);
          el.textContent = text;
          labels.appendChild(el);
        });
      }
      function go(target) {
        var from = box, to = clamp(target), start = null;
        cancelAnimationFrame(frame);
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) { box = to; draw(); return; }
        frame = requestAnimationFrame(function step(t) {
          if (start === null) start = t;
          var k = Math.min(1, (t - start) / 450), e = 1 - Math.pow(1 - k, 3);
          box = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, w: from.w * Math.pow(to.w / from.w, e) };
          draw();
          if (k < 1) frame = requestAnimationFrame(step);
        });
      }
      function pressed(i) {
        selected = i;
        listButtons.forEach(function (b) { b.setAttribute('aria-pressed', +b.dataset.i === i ? 'true' : 'false'); });
      }
      function view(name) {
        Array.prototype.forEach.call(views.children, function (b) { b.setAttribute('aria-pressed', b.textContent === name ? 'true' : 'false'); });
      }
      function choose(i) {
        pressed(i); view('');
        readout.textContent = pts[i].title;
        var near = all.filter(function (j) { return Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y) < 8; });
        var b = fit(near, 14);
        go({ x: pts[i].x - b.w / 2, y: pts[i].y - b.w * ratio() / 2, w: b.w });
      }

      // Quick views, each fitted to the cities it holds.
      [['World', function () { return true; }],
       ['North America', function (p) { return p.country === 'United States' || p.country === 'Canada'; }],
       ['US East', function (p) { return p.country === 'United States' && p.x > eastEdge(); }],
       ['UK & Europe', function (p) { return ['United Kingdom', 'France', 'Belgium', 'Germany'].indexOf(p.country) >= 0; }],
       ['Nigeria', function (p) { return p.country === 'Nigeria'; }]].forEach(function (v) {
        var ids = all.filter(function (i) { return v[1](pts[i]); });
        if (!ids.length) return;
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = v[0]; b.setAttribute('aria-pressed', v[0] === 'World' ? 'true' : 'false');
        b.addEventListener('click', function () {
          pressed(-1); view(v[0]);
          readout.textContent = v[0] === 'World' ? 'Choose an area.' : ids.length + (ids.length === 1 ? ' area' : ' areas');
          go(v[0] === 'World' ? { x: 0, y: 0, w: W } : fit(ids, v[0] === 'Nigeria' ? 120 : 12));
        });
        views.appendChild(b);
      });
      // US East is the seaboard: within 45 map units west of New York.
      function eastEdge() {
        var ny = pts.filter(function (p) { return p.name === 'New York, NY'; })[0];
        return ny ? ny.x - 45 : 0;
      }

      listButtons.forEach(function (b) { b.addEventListener('click', function () {
        choose(+b.dataset.i);
        var r = svg.getBoundingClientRect();
        if (r.top < 60 || r.bottom > innerHeight) document.querySelector('.explorer').scrollIntoView({ block: 'start' });
      }); });
      document.querySelectorAll('.country h3 button').forEach(function (b) { b.addEventListener('click', function () {
        var country = b.textContent, ids = all.filter(function (i) { return pts[i].country === country; });
        pressed(-1); view('');
        readout.textContent = country + ': ' + ids.length + (ids.length === 1 ? ' area' : ' areas');
        go(fit(ids, 60));
        document.querySelector('.explorer').scrollIntoView({ block: 'start' });
      }); });

      function zoom(factor, cx, cy) {
        var w = clamp({ x: 0, y: 0, w: box.w * factor }).w, k = w / box.w;
        return { x: cx - (cx - box.x) * k, y: cy - (cy - box.y) * k, w: w };
      }
      document.querySelectorAll('.zoom button').forEach(function (b) { b.addEventListener('click', function () {
        var s = pts[selected];
        view('');
        go(zoom(+b.dataset.zoom, s ? s.x : box.x + box.w / 2, s ? s.y : box.y + box.w * ratio() / 2));
      }); });

      // Tap a marker; drag to pan and pinch to zoom. The wheel is left to the page.
      var down = {}, moved = 0;
      function mid() {
        var ids = Object.keys(down), a = down[ids[0]], b = down[ids[1]] || a;
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
      }
      svg.addEventListener('pointerdown', function (e) {
        if (!Object.keys(down).length) moved = 0;
        down[e.pointerId] = { x: e.clientX, y: e.clientY };
        cancelAnimationFrame(frame);
      });
      addEventListener('pointermove', function (e) {
        if (!down[e.pointerId]) return;
        var was = mid();
        down[e.pointerId] = { x: e.clientX, y: e.clientY };
        var now = mid(), unit = box.w / svg.clientWidth, r = svg.getBoundingClientRect();
        moved += Math.hypot(now.x - was.x, now.y - was.y) + Math.abs(now.d - was.d);
        if (moved < 6) return;
        var b = was.d && now.d ? zoom(was.d / now.d, box.x + (now.x - r.left) * unit, box.y + (now.y - r.top) * unit) : box;
        box = clamp({ x: b.x - (now.x - was.x) * unit, y: b.y - (now.y - was.y) * unit, w: b.w });
        view(''); draw();
      });
      function up(e) { delete down[e.pointerId]; }
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
      svg.addEventListener('click', function (e) {
        if (moved >= 6) return;
        var r = svg.getBoundingClientRect(), unit = box.w / r.width;
        var x = box.x + (e.clientX - r.left) * unit, y = box.y + (e.clientY - r.top) * unit;
        var best = null, d = 18 * unit;
        groups.forEach(function (g) { var n = Math.hypot(g.x - x, g.y - y); if (n < d) { d = n; best = g; } });
        if (!best) return;
        if (best.ids.length === 1) return choose(best.ids[0]);
        var next = clamp(fit(best.ids, 4));
        // Already as close as it goes: name everything under the finger.
        pressed(-1); view('');
        readout.textContent = best.ids.map(function (i) { return pts[i].name; }).join(' · ');
        if (next.w < box.w * 0.9) go(next);
      });

      views.hidden = false;
      document.querySelector('.explorer .zoom').hidden = false;
      addEventListener('resize', function () { box = clamp(box); draw(); });
      box = clamp(box);
      draw();
    })();`;

export function render(ledger, works, land) {
  const { rows, cities, countries, collected } = editionSummary(ledger, works);

  // The commonest edition is the house edition; others are called out per row.
  const freq = {};
  for (const r of rows) freq[r.ed.label] = (freq[r.ed.label] ?? 0) + 1;
  const house = Object.entries(freq).sort((a, b) => b[1] - a[1])[0][0];
  const houseEd = parseEdition(house);
  const anyProofs = rows.some((r) => r.ed.proofs);
  const uniform = Object.keys(freq).length === 1;

  const tableRows = rows.map((r, i) => {
    const note = [
      r.ed.label !== house ? esc(r.ed.label) : null,
      r.parent ? null : (r.offWall ? 'Off the wall' : null),
    ].filter(Boolean).join(' · ');
    const name = r.id ? `<a href="/prints#${esc(r.id)}">${esc(r.title)}</a>` : esc(r.title);
    const thumb = r.thumb
      ? `<img src="${esc(r.thumb)}" alt="" width="40" height="40" loading="lazy" decoding="async" />`
      : '<span class="nothumb"></span>';
    const pct = Math.round(100 * share(r));
    return `        <tr${r.id ? ` id="${esc(r.id)}"` : ''} data-wall="${i}" data-sold="${share(r).toFixed(4)}"${r.parent ? ' class="sub"' : ''}>
          <td class="no">${r.n ? String(r.n).padStart(2, '0') : '—'}</td>
          <td class="th">${thumb}</td>
          <td class="ti">${name}${note ? `<span class="off">${note}</span>` : ''}</td>
          <td class="me">${meter(r)}</td>
          <td class="num pct">${pct >= 100 ? 'Sold out' : `${pct}%`}</td>
        </tr>`;
  }).join('\n');

  const lede = [
    uniform
      ? `Every work is an edition of ${houseEd.size}${houseEd.proofs ? `, plus ${houseEd.proofs} artist’s proof${houseEd.proofs === 1 ? '' : 's'}` : ''}, counted across all sizes.`
      : `Every work is a numbered edition, counted across all sizes: ${houseEd.size} unless stated.`,
    'Each print is numbered and comes with a certificate of authenticity.',
    'The bar shows how much of each numbered edition has been collected.',
    anyProofs ? 'Artist’s proofs (AP) are kept apart and are not on general sale.' : null,
    'When the last of an edition is placed, the edition is closed. It is never reprinted or enlarged. Open-edition posters, if any, are separate products: unnumbered, unsigned, without a certificate, and labelled as open editions.',
  ].filter(Boolean).join(' ');

  const body = `  <main class="ed-wrap">
    <h1>Editions</h1>
    <p class="lede">${lede}</p>
    <p class="asof">As of ${dateLabel(ledger.asOf)}</p>

    <dl class="stats">
      <div><dt>Works collected</dt><dd>${collected} of ${rows.length}</dd></div>
      <div><dt>Metro areas</dt><dd>${cities.length}</dd></div>
      <div><dt>Countries</dt><dd>${countries.size}</dd></div>
    </dl>

    <section class="where" aria-labelledby="where-h">
      <h2 id="where-h">Where they live</h2>
      ${renderExplorer(cities, land, JSON.parse(readFileSync(OUTLINES, 'utf8')))}
      <p class="note">A ring marks areas close together: tap to zoom. Shown by metro area, never by collector.</p>
    </section>

    <section class="eds" aria-labelledby="eds-h">
      <div class="eds-head">
        <h2 id="eds-h">The editions</h2>
        <div class="sort" role="group" aria-label="Sort">
          <button type="button" data-sort="wall" aria-pressed="true">Wall order</button>
          <button type="button" data-sort="sold" aria-pressed="false">Most collected</button>
        </div>
      </div>
      <table>
        <thead>
          <tr><th class="no" scope="col">No.</th><th class="th"><span class="vh">Image</span></th><th class="ti" scope="col">Work</th><th class="me" scope="col"><span class="vh">Share collected</span></th><th class="num" scope="col">Collected</th></tr>
        </thead>
        <tbody id="eds">
${tableRows}
        </tbody>
      </table>
      <a class="cta" href="/prints">See the wall</a>
    </section>
  </main>

  <script>
${MAP_SCRIPT}
  </script>

  <script>
    (function () {
      var body = document.getElementById('eds');
      var buttons = document.querySelectorAll('.sort button');
      buttons.forEach(function (b) {
        b.addEventListener('click', function () {
          var key = b.getAttribute('data-sort');
          var rows = Array.prototype.slice.call(body.rows);
          rows.sort(function (x, y) {
            if (key === 'sold') { var d = y.dataset.sold - x.dataset.sold; if (d) return d; }
            return x.dataset.wall - y.dataset.wall;
          });
          rows.forEach(function (r) { body.appendChild(r); });
          buttons.forEach(function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
        });
      });
    })();
  </script>`;

  const css = `    .ed-wrap { max-width: 860px; margin: 0 auto; padding: 110px 24px 80px; }
    .ed-wrap h1 { font-size: 36px; font-weight: 200; letter-spacing: 0.4em; text-transform: uppercase; text-align: center; margin-bottom: 28px; }
    .lede { font-size: 12px; line-height: 1.9; letter-spacing: 0.04em; max-width: 540px; margin: 0 auto 10px; text-align: center; }
    .asof { font-size: 10px; letter-spacing: var(--spacing); text-transform: uppercase; color: var(--grey-mid); text-align: center; margin-bottom: 40px; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); border-top: 1px solid var(--grey-light); border-bottom: 1px solid var(--grey-light); margin-bottom: 64px; }
    .stats div { padding: 20px 8px; text-align: center; }
    .stats div + div { border-left: 1px solid var(--grey-light); }
    .stats dt { font-size: 10px; letter-spacing: var(--spacing); text-transform: uppercase; color: var(--grey-mid); margin-bottom: 8px; }
    .stats dd { font-size: 24px; letter-spacing: 0.06em; }
    .ed-wrap h2 { font-size: 11px; font-weight: normal; letter-spacing: var(--spacing); text-transform: uppercase; }
    .where h2 { margin-bottom: 20px; }
${MAP_CSS}
    .note { font-size: 10px; letter-spacing: 0.08em; color: var(--grey-mid); margin-top: 14px; }
    .eds { margin-top: 72px; }
    .eds-head { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; margin-bottom: 16px; flex-wrap: wrap; }
    .sort { display: flex; }
    .sort button { font-family: var(--font); font-size: 10px; letter-spacing: 0.15em; text-transform: uppercase; background: var(--white); color: var(--black); border: 1px solid var(--black); padding: 7px 12px; cursor: pointer; }
    .sort button + button { border-left: none; }
    .sort button[aria-pressed="true"] { background: var(--black); color: var(--white); }
    table { width: 100%; border-collapse: collapse; }
    th { font-size: 10px; font-weight: normal; letter-spacing: 0.15em; text-transform: uppercase; color: var(--grey-mid); text-align: left; padding: 0 8px 10px; border-bottom: 1px solid var(--black); }
    td { font-size: 12px; letter-spacing: 0.04em; padding: 8px; border-bottom: 1px solid var(--grey-light); vertical-align: middle; }
    tr.sub td.ti { padding-left: 24px; }
    tbody tr { scroll-margin-top: calc(var(--nav-height) + 24px); }
    tr:target td { background: var(--grey-light); }
    .no { width: 40px; color: var(--grey-mid); font-size: 10px; }
    .th { width: 56px; }
    .th img, .nothumb { display: block; width: 40px; height: 40px; object-fit: cover; background: var(--grey-light); }
    .ti a { color: var(--black); text-decoration: none; border-bottom: 1px solid transparent; }
    .ti a:hover { border-bottom-color: var(--black); }
    .off { display: block; font-size: 9px; letter-spacing: 0.15em; text-transform: uppercase; color: var(--grey-mid); margin-top: 3px; }
    .me { width: 220px; }
    .meter { display: block; width: 100%; height: 10px; border: 1px solid var(--black); vertical-align: middle; }
    .meter i { display: block; height: 100%; background: var(--black); }
    .num { width: 96px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    td.pct { font-weight: bold; }
    .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .cta { display: block; width: max-content; margin: 40px auto 0; font-size: 11px; letter-spacing: var(--spacing); text-transform: uppercase; color: var(--white); background: var(--black); text-decoration: none; padding: 14px 28px; }
    @media (max-width: 768px) {
      .ed-wrap { padding: 96px 16px 64px; }
      .ed-wrap h1 { font-size: 24px; letter-spacing: 0.25em; }
      .stats dd { font-size: 17px; white-space: nowrap; }
      .stats dt { font-size: 9px; letter-spacing: 0.12em; }
      .me { display: none; }
      .num { width: 72px; }
      td { font-size: 11px; padding: 8px 4px; }
    }`;

  return readFileSync(TEMPLATE, 'utf8').replace('{{CSS}}', css).replace('{{BODY}}', body);
}

/** Record the edition of every work that has placed a print and none yet. */
function declare(ledger, rows) {
  const declared = { ...(ledger.declared ?? {}) };
  for (const r of rows) if (r.sold + r.proofsPlaced && !declared[r.handle]) declared[r.handle] = r.ed.label;
  return sortObj(declared);
}

/**
 * Rebuild editions/index.html from the ledger and the wall as they stand, with
 * no Shopify call. hang-print.mjs runs this, since a new work is a new row.
 * Returns the paths written, relative to the repo; throws on a lock problem.
 */
export function rebuildEditions() {
  const ledger = JSON.parse(readFileSync(LEDGER, 'utf8'));
  const works = wallWorks(readFileSync(PRINTS, 'utf8'));
  const rows = editionRows(ledger, works);
  const problems = lockProblems({ ...ledger, declared: declare(ledger, rows) }, rows);
  if (problems.length) throw new Error(problems.join('\n'));
  ledger.declared = declare(ledger, rows);
  writeFileSync(LEDGER, JSON.stringify(ledger, null, 2) + '\n');
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, render(ledger, works, JSON.parse(readFileSync(LAND, 'utf8'))));
  return ['editions/index.html', 'scripts/editions-ledger.json'];
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const ordersArg = args.includes('--orders') ? args[args.indexOf('--orders') + 1] : null;
  const ledger = JSON.parse(readFileSync(LEDGER, 'utf8'));
  const works = wallWorks(readFileSync(PRINTS, 'utf8'));
  if (works.length < 10) throw new Error(`found only ${works.length} works on prints/index.html — has the markup changed?`);
  const land = JSON.parse(readFileSync(LAND, 'utf8'));

  let orders = null;
  if (ordersArg) {
    const raw = JSON.parse(readFileSync(resolve(ordersArg), 'utf8'));
    orders = raw.data?.orders?.nodes ?? raw.orders?.nodes ?? raw;
  } else if (args.includes('--refresh')) {
    const env = loadEnv();
    if (!hasShopifyAccess(env)) {
      console.error('build-editions: --refresh needs SHOPIFY_STORE, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in .env.');
      console.error('  Without them, save an orders query to a file outside the repo and pass --orders <file>.');
      process.exit(1);
    }
    orders = await fetchOrders(env.SHOPIFY_STORE, await shopifyToken(env, ['read_orders', 'read_all_orders']));
  }

  if (orders) {
    const known = new Set([...works.map((w) => w.handle), ...Object.keys(ledger.works ?? {}), ...(ledger.offShop ?? []).map((s) => s.handle)]);
    const { sold, places, cities, unplaced, unlisted } = tally(orders, known);
    if (args.includes('--no-decrease')) {
      const fell = Object.entries(ledger.shop?.sold ?? {}).filter(([h, n]) => (sold[h] ?? 0) < n).map(([h, n]) => `${h} ${n} → ${sold[h] ?? 0}`);
      if (fell.length) {
        console.error(`build-editions: refused, ${fell.length} work(s) would lose sales: ${fell.join(', ')}.`);
        console.error('  Check the token has read_all_orders (older orders are hidden without it). For a real refund, run the refresh by hand without --no-decrease.');
        process.exit(1);
      }
    }
    if (unplaced.length) {
      console.error(`build-editions: ${unplaced.length} order(s) ship to no known place (${[...new Set(unplaced)].join(', ')}).`);
      console.error('  Their prints count against the edition but are left off the map. Add the place to PLACES and placeFor().');
    }
    if (unlisted.length) {
      console.error(`build-editions: ${unlisted.length} order(s) are outside the listed metro areas (${[...new Set(unlisted)].join(', ')}), shown by region. Widen the ranges in lib/cities.mjs.`);
    }
    ledger.shop = { sold, places, cities };
    ledger.asOf = new Date().toISOString().slice(0, 10);
  }

  // The lock is checked against what was declared before this build: a new
  // sale records its work's current label, but never overwrites an old one.
  let rows = editionRows(ledger, works);
  const problems = lockProblems({ ...ledger, declared: declare(ledger, rows) }, rows);
  if (problems.length) {
    for (const p of problems) console.error(`build-editions: ${p}`);
    process.exit(1);
  }
  ledger.declared = declare(ledger, rows);

  const placed = rows.reduce((a, r) => a + r.sold + r.proofsPlaced, 0);
  console.log(`${placed} prints placed across ${rows.filter((r) => r.sold + r.proofsPlaced).length} works (as of ${ledger.asOf}).`);
  if (dryRun) {
    for (const r of [...rows].filter((r) => r.sold + r.proofsPlaced).sort((a, b) => b.sold - a.sold)) {
      console.log(`  ${String(r.sold).padStart(2)}${r.proofsPlaced ? ` + ${r.proofsPlaced} AP` : ''} of ${r.ed.label.replace('Edition of ', '')}  ${r.title}`);
    }
    return;
  }
  writeFileSync(LEDGER, JSON.stringify(ledger, null, 2) + '\n');
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, render(ledger, works, land));
  console.log(`wrote ${basename(dirname(OUT))}/index.html`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => { console.error(`build-editions: ${e.message}`); process.exit(1); });
}
