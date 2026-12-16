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
//               lines (currentQuantity). Rewritten by --refresh / --orders.
//   declared  — generated. The lock above.
//   offShop   — by hand. Sales that never went through Shopify (the
//               Wheatbaker commission, proofs). One line per print, with the
//               place it went to.
//   works     — by hand. Editions not on the wall: { title, edition, after? }.
//
// PRIVACY. This repository and the page are public. Nothing about a buyer is
// stored here: orders are reduced to a count per work and a count per place,
// and places are coarse — a US state (the Washington area and the New York
// tri-state are grouped), a Canadian province, a UK postcode region, or a
// country. The map never says which work went where. A shipping address that
// resolves to no place below is reported and left out, never guessed: add a
// row to PLACES / a rule to placeFor() on purpose.
//
// --orders takes the JSON of an Admin GraphQL orders query (data.orders.nodes
// with test, cancelledAt, shippingAddress { zip provinceCode countryCodeV2 }
// and lineItems { currentQuantity product { handle } }). Keep that file
// outside the repository: it is personal data.
//
// --refresh needs SHOPIFY_STORE and SHOPIFY_ADMIN_TOKEN (read_orders) in .env,
// the same as scripts/sync-shop-order.mjs. The token also needs
// read_all_orders: without it Shopify returns only the last 60 days of
// orders, and every older sale would silently drop off the count.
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

const API_VERSION = '2026-10';
const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '..');
const PRINTS = resolve(repoRoot, 'prints/index.html');
const LEDGER = resolve(scriptDir, 'editions-ledger.json');
const LAND = resolve(scriptDir, 'templates/editions-land.json');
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
const COUNTRIES = { FR: 'France', BE: 'Belgium' };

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

// One parser for every edition label: the wall, the ledger and the certificates.
export { parseEdition };

/** Reduce orders to { sold: {handle: n}, places: {place: n} }. */
export function tally(orders, known) {
  const sold = {};
  const places = {};
  const unplaced = [];
  for (const o of orders) {
    if (o.test || o.cancelledAt) continue;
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
    if (place) places[place] = (places[place] ?? 0) + prints;
    else unplaced.push(`${o.shippingAddress?.countryCodeV2 ?? '??'}/${o.shippingAddress?.provinceCode ?? '-'}`);
  }
  return { sold: sortObj(sold), places: sortObj(places), unplaced };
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
    nodes { test cancelledAt shippingAddress { zip provinceCode countryCodeV2 }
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
  const max = Math.max(...places.map((p) => p.count));
  const markers = [...places]
    .sort((a, b) => b.count - a.count) // big first, so small ones sit on top
    .map((p) => {
      const [x, y] = project([p.lon, p.lat], land);
      const r = 4 + 14 * Math.sqrt(p.count / max);
      const label = `${p.name} — ${p.count} ${p.count === 1 ? 'print' : 'prints'}`;
      return `<circle class="mk" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}"><title>${esc(label)}</title></circle>`;
    }).join('\n        ');
  return `<svg class="map" viewBox="0 0 ${land.width} ${land.height}" role="img" aria-labelledby="map-title map-desc">
        <title id="map-title">Where the prints live</title>
        <desc id="map-desc">A dot map of North America, Europe and West Africa. Circles, sized by number of prints, mark ${places.map((p) => `${p.name} (${p.count})`).join(', ')}.</desc>
        <path class="land" d="${dots}" />
        ${markers}
      </svg>`;
}

// Numbered cells, then the proofs after a gap, drawn as rings.
function meter(r) {
  let cells = '';
  for (let i = 1; i <= r.ed.size; i++) cells += `<i${i <= r.sold ? ' class="on"' : ''}></i>`;
  if (r.ed.proofs) {
    cells += '<b></b>';
    for (let i = 1; i <= r.ed.proofs; i++) cells += `<i class="ap${i <= r.proofsPlaced ? ' on' : ''}"></i>`;
  }
  return `<span class="meter" aria-hidden="true">${cells}</span>`;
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
  const collected = rows.filter((r) => r.sold + r.proofsPlaced).length;
  return { asOf: ledger.asOf, asOfLabel: dateLabel(ledger.asOf), rows, places, countries, totalPlaced, collected };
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

export function render(ledger, works, land) {
  const { rows, places, countries, totalPlaced, collected } = editionSummary(ledger, works);

  // The commonest edition is the house edition; others are called out per row.
  const freq = {};
  for (const r of rows) freq[r.ed.label] = (freq[r.ed.label] ?? 0) + 1;
  const house = Object.entries(freq).sort((a, b) => b[1] - a[1])[0][0];
  const houseEd = parseEdition(house);
  const anyProofs = rows.some((r) => r.ed.proofs);
  const uniform = Object.keys(freq).length === 1;
  const maxCells = Math.max(...rows.map((r) => r.ed.size + (r.ed.proofs ? r.ed.proofs + 1 : 0)));

  const tableRows = rows.map((r, i) => {
    const left = Math.max(0, r.ed.size - r.sold);
    const note = [
      r.ed.label !== house ? esc(r.ed.label) : null,
      r.parent ? null : (r.offWall ? 'Off the wall' : null),
    ].filter(Boolean).join(' · ');
    const name = r.id ? `<a href="/prints#${esc(r.id)}">${esc(r.title)}</a>` : esc(r.title);
    const thumb = r.thumb
      ? `<img src="${esc(r.thumb)}" alt="" width="40" height="40" loading="lazy" decoding="async" />`
      : '<span class="nothumb"></span>';
    const placed = r.proofsPlaced ? `${r.sold}<span class="apn"> + ${r.proofsPlaced} AP</span>` : `${r.sold}`;
    const share = (r.sold + r.proofsPlaced) / (r.ed.size + r.ed.proofs);
    return `        <tr${r.id ? ` id="${esc(r.id)}"` : ''} data-wall="${i}" data-sold="${share.toFixed(4)}"${r.parent ? ' class="sub"' : ''}>
          <td class="no">${r.n ? String(r.n).padStart(2, '0') : '—'}</td>
          <td class="th">${thumb}</td>
          <td class="ti">${name}${note ? `<span class="off">${note}</span>` : ''}</td>
          <td class="me">${meter(r)}</td>
          <td class="num">${placed}</td>
          <td class="num left">${left ? `${left}<span class="of"> / ${r.ed.size}</span>` : 'Sold out'}</td>
        </tr>`;
  }).join('\n');

  const placeList = places.map((p) =>
    `<li><span>${esc(p.name)}</span><span class="pc">${p.count}</span></li>`).join('\n          ');

  const lede = [
    uniform
      ? `Every work is an edition of ${houseEd.size}${houseEd.proofs ? `, plus ${houseEd.proofs} artist’s proof${houseEd.proofs === 1 ? '' : 's'}` : ''}, counted across all sizes.`
      : `Every work is a numbered edition, counted across all sizes: ${houseEd.size} unless stated.`,
    'Each print is numbered and comes with a certificate of authenticity.',
    anyProofs ? 'Artist’s proofs (AP) are shown as rings and are not on general sale.' : null,
    'When the last of an edition is placed, the edition is closed. It is never reprinted or enlarged. Open-edition posters, if any, are separate products: unnumbered, unsigned, without a certificate, and labelled as open editions.',
  ].filter(Boolean).join(' ');

  const body = `  <main class="ed-wrap">
    <h1>Editions</h1>
    <p class="lede">${lede}</p>
    <p class="asof">As of ${dateLabel(ledger.asOf)}</p>

    <dl class="stats">
      <div><dt>Prints placed</dt><dd>${totalPlaced}</dd></div>
      <div><dt>Works collected</dt><dd>${collected} of ${rows.length}</dd></div>
      <div><dt>Countries</dt><dd>${countries.size}</dd></div>
    </dl>

    <section class="where" aria-labelledby="where-h">
      <h2 id="where-h">Where they live</h2>
      ${renderMap(places, land)}
      <ul class="places">
          ${placeList}
      </ul>
      <p class="note">Shown by region, never by collector.</p>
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
          <tr><th class="no" scope="col">No.</th><th class="th"><span class="vh">Image</span></th><th class="ti" scope="col">Work</th><th class="me" scope="col"><span class="vh">Edition</span></th><th class="num" scope="col">Placed</th><th class="num" scope="col">Available</th></tr>
        </thead>
        <tbody id="eds">
${tableRows}
        </tbody>
      </table>
      <a class="cta" href="/prints">See the wall</a>
    </section>
  </main>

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
    .map { display: block; width: 100%; height: auto; }
    .map .land { stroke: #d4d4d4; stroke-width: 3.6; stroke-linecap: round; fill: none; }
    .map .mk { fill: var(--black); fill-opacity: 0.85; stroke: var(--white); stroke-width: 1.5; }
    .places { list-style: none; columns: 3; column-gap: 32px; margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--grey-light); }
    .places li { display: flex; justify-content: space-between; font-size: 11px; letter-spacing: 0.06em; padding: 5px 0; break-inside: avoid; }
    .places .pc { color: var(--grey-mid); }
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
    .me { width: ${Math.max(200, maxCells * 11 + 16)}px; }
    .meter { display: inline-flex; gap: 3px; vertical-align: middle; }
    .meter i { width: 8px; height: 8px; border: 1px solid var(--black); }
    .meter i.on { background: var(--black); }
    .meter i.ap { border-radius: 50%; }
    .meter b { width: 5px; }
    .num { width: 96px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .apn, .of { color: var(--grey-mid); font-weight: normal; font-size: 10px; }
    td.left { font-weight: bold; }
    .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .cta { display: block; width: max-content; margin: 40px auto 0; font-size: 11px; letter-spacing: var(--spacing); text-transform: uppercase; color: var(--white); background: var(--black); text-decoration: none; padding: 14px 28px; }
    @media (max-width: 768px) {
      .ed-wrap { padding: 96px 16px 64px; }
      .ed-wrap h1 { font-size: 24px; letter-spacing: 0.25em; }
      .stats dd { font-size: 17px; white-space: nowrap; }
      .stats dt { font-size: 9px; letter-spacing: 0.12em; }
      .places { columns: 2; }
      .me { display: none; }
      .num { width: 72px; }
      .of { display: none; }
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
    if (!env.SHOPIFY_STORE || !env.SHOPIFY_ADMIN_TOKEN) {
      console.error('build-editions: --refresh needs SHOPIFY_STORE and SHOPIFY_ADMIN_TOKEN in .env (read_orders).');
      console.error('  Without them, save an orders query to a file outside the repo and pass --orders <file>.');
      process.exit(1);
    }
    orders = await fetchOrders(env.SHOPIFY_STORE, env.SHOPIFY_ADMIN_TOKEN);
  }

  if (orders) {
    const known = new Set([...works.map((w) => w.handle), ...Object.keys(ledger.works ?? {}), ...(ledger.offShop ?? []).map((s) => s.handle)]);
    const { sold, places, unplaced } = tally(orders, known);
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
    ledger.shop = { sold, places };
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
