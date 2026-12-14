#!/usr/bin/env node
// Builds /editions: how many of each edition of 15 are placed and how many
// remain, and a map of where the placed prints now hang.
//
//   npm run editions                          # rebuild the page from the ledger
//   npm run editions -- --refresh             # pull orders from Shopify first
//   npm run editions -- --orders orders.json  # …or from a saved orders query
//   npm run editions -- --dry-run             # print the figures, write nothing
//
// AN EDITION IS 15 PER ARTWORK, ACROSS ALL SIZES. The certificates are
// numbered that way (Loud Celebration 1–9 spans A1 and A2), and the A3s sold
// before December 2026 count too. Shopify stock is per size, so it cannot
// say how many of an edition are left: this page counts orders instead.
//
// Sources, both in scripts/editions-ledger.json:
//   shop     — generated. Shopify orders, less test, cancelled and refunded
//              lines (currentQuantity). Rewritten by --refresh / --orders.
//   offShop  — kept by hand. Sales that never went through Shopify (the
//              Wheatbaker commission). Add a line per print when one is sold
//              directly, with the place it went to.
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
// the same as scripts/sync-shop-order.mjs.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_VERSION = '2026-10';
const EDITION = 15;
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

/** Reduce orders to { sold: {handle: n}, places: {place: n} }. */
export function tally(orders, wall) {
  const sold = {};
  const places = {};
  const unplaced = [];
  for (const o of orders) {
    if (o.test || o.cancelledAt) continue;
    let prints = 0;
    for (const li of o.lineItems?.nodes ?? []) {
      const handle = li.product?.handle;
      const qty = li.currentQuantity ?? 0;
      if (!handle || qty <= 0 || !wall.has(handle)) continue; // figures, wallpapers, refunds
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

/** Works on the wall, in hanging order: { handle, title, n, id, thumb }. */
export function wallWorks(html) {
  const wall = html.slice(Math.max(0, html.indexOf('id="track"')));
  const works = [];
  const re = /<a class="hang[^"]*" href="#([^"]+)"[^>]*?\s+data-n="(\d+)" data-title="([^"]+)"[^>]*?data-shop="https:\/\/shop\.folaadeleke\.com\/products\/([^"?#/]+)"[\s\S]*?<img src="\/images\/prints\/web\/([^"]+)"/g;
  for (const m of wall.matchAll(re)) {
    if (works.some((w) => w.handle === m[4])) continue;
    works.push({ id: m[1], n: +m[2], title: m[3], handle: m[4], thumb: `/images/prints/thumbs/${m[5]}` });
  }
  return works;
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

function meter(sold) {
  let cells = '';
  for (let i = 1; i <= EDITION; i++) cells += `<i${i <= sold ? ' class="on"' : ''}></i>`;
  return `<span class="meter" aria-hidden="true">${cells}</span>`;
}

function render(ledger, works, land) {
  const offTitles = {};
  const sold = { ...ledger.shop.sold };
  const placeCounts = { ...ledger.shop.places };
  for (const s of ledger.offShop) {
    sold[s.handle] = (sold[s.handle] ?? 0) + s.qty;
    placeCounts[s.place] = (placeCounts[s.place] ?? 0) + s.qty;
    offTitles[s.handle] = s.title;
  }

  const onWall = new Set(works.map((w) => w.handle));
  const rows = [
    ...works,
    // Works sold but no longer on the wall still count against their edition.
    ...Object.keys(sold).filter((h) => !onWall.has(h)).sort()
      .map((h) => ({ handle: h, title: offTitles[h] ?? h, n: null, id: null, thumb: null })),
  ];

  const totalSold = Object.values(sold).reduce((a, b) => a + b, 0);
  const places = Object.entries(placeCounts)
    .map(([name, count]) => {
      if (!PLACES[name]) throw new Error(`no map position for place "${name}" — add it to PLACES`);
      const [lon, lat, country] = PLACES[name];
      return { name, count, lon, lat, country };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const countries = new Set(places.map((p) => p.country));
  const startedCount = rows.filter((r) => sold[r.handle]).length;

  const tableRows = rows.map((w, i) => {
    const s = sold[w.handle] ?? 0;
    const left = Math.max(0, EDITION - s);
    const title = w.id
      ? `<a href="/prints#${esc(w.id)}">${esc(w.title)}</a>`
      : `${esc(w.title)}<span class="off">Off the wall</span>`;
    const thumb = w.thumb
      ? `<img src="${esc(w.thumb)}" alt="" width="40" height="40" loading="lazy" decoding="async" />`
      : '<span class="nothumb"></span>';
    return `        <tr data-wall="${i}" data-sold="${s}">
          <td class="no">${w.n ? String(w.n).padStart(2, '0') : '—'}</td>
          <td class="th">${thumb}</td>
          <td class="ti">${title}</td>
          <td class="me">${meter(s)}</td>
          <td class="num">${s}</td>
          <td class="num left">${left ? left : 'Sold out'}</td>
        </tr>`;
  }).join('\n');

  const placeList = places.map((p) =>
    `<li><span>${esc(p.name)}</span><span class="pc">${p.count}</span></li>`).join('\n          ');

  const body = `  <main class="ed-wrap">
    <h1>Editions</h1>
    <p class="lede">Every work is an edition of ${EDITION}, counted across all sizes. Each print is numbered and comes with a certificate of authenticity. When the ${EDITION}th is placed, the work is closed.</p>
    <p class="asof">As of ${dateLabel(ledger.asOf)}</p>

    <dl class="stats">
      <div><dt>Prints placed</dt><dd>${totalSold}</dd></div>
      <div><dt>Works collected</dt><dd>${startedCount} of ${rows.length}</dd></div>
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
    .lede { font-size: 12px; line-height: 1.9; letter-spacing: 0.04em; max-width: 520px; margin: 0 auto 10px; text-align: center; }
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
    .no { width: 40px; color: var(--grey-mid); font-size: 10px; }
    th.no { color: var(--grey-mid); }
    .th { width: 56px; }
    .th img, .nothumb { display: block; width: 40px; height: 40px; object-fit: cover; background: var(--grey-light); }
    .ti a { color: var(--black); text-decoration: none; border-bottom: 1px solid transparent; }
    .ti a:hover { border-bottom-color: var(--black); }
    .off { display: block; font-size: 9px; letter-spacing: 0.15em; text-transform: uppercase; color: var(--grey-mid); margin-top: 3px; }
    .me { width: 200px; }
    .meter { display: inline-grid; grid-template-columns: repeat(${EDITION}, 8px); gap: 3px; vertical-align: middle; }
    .meter i { width: 8px; height: 8px; border: 1px solid var(--black); }
    .meter i.on { background: var(--black); }
    .num { width: 84px; text-align: right; font-variant-numeric: tabular-nums; }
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
      .num { width: 64px; }
      td { font-size: 11px; padding: 8px 4px; }
    }`;

  return readFileSync(TEMPLATE, 'utf8').replace('{{CSS}}', css).replace('{{BODY}}', body);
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
    const wall = new Set(works.map((w) => w.handle));
    for (const s of ledger.offShop) wall.add(s.handle);
    const { sold, places, unplaced } = tally(orders, wall);
    if (unplaced.length) {
      console.error(`build-editions: ${unplaced.length} order(s) ship to no known place (${[...new Set(unplaced)].join(', ')}).`);
      console.error('  Their prints count against the edition but are left off the map. Add the place to PLACES and placeFor().');
    }
    ledger.shop = { sold, places };
    ledger.asOf = new Date().toISOString().slice(0, 10);
  }

  const html = render(ledger, works, land);
  const sold = { ...ledger.shop.sold };
  for (const s of ledger.offShop) sold[s.handle] = (sold[s.handle] ?? 0) + s.qty;
  const top = Object.entries(sold).sort((a, b) => b[1] - a[1]);
  console.log(`${top.reduce((a, [, n]) => a + n, 0)} prints placed across ${top.length} works (as of ${ledger.asOf}).`);
  for (const [h, n] of top) if (n > EDITION) console.warn(`  warning: ${h} shows ${n} placed — more than an edition of ${EDITION}.`);
  if (dryRun) {
    for (const [h, n] of top) console.log(`  ${String(n).padStart(2)}  ${h}`);
    return;
  }
  if (orders) writeFileSync(LEDGER, JSON.stringify(ledger, null, 2) + '\n');
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, html);
  console.log(`wrote ${basename(dirname(OUT))}/index.html`);
}

main().catch((e) => { console.error(`build-editions: ${e.message}`); process.exit(1); });
