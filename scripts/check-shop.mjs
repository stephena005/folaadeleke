#!/usr/bin/env node
// Compares what the site says about prints with what the Shopify store
// actually sells, so a price or stock change made in Shopify Admin is
// caught before a buyer finds the gap.
//
//   node scripts/check-shop.mjs          # report drift, exit 1 if any
//   node scripts/check-shop.mjs --fix    # also rewrite prices on the prints page
//
// Source of truth is the shop: shop.folaadeleke.com is where people pay.
// The site only quotes it. The shop's public storefront JSON needs no
// credentials (/products.json for the catalogue, /products/<handle>.js
// for availability), so this runs in CI with no secrets.
//
// Checks:
//   1. Every shop link on the site — the wall, the products pages, the
//      live email templates — points at a product that exists.
//   2. On the wall, each print's data-sizes and tomb price match the
//      shop's A0/A1/A2 variant prices (--fix rewrites these two; A3 is no longer sold).
//   3. Sold-out on the wall matches availability in the shop, both ways.
//      Reported, never fixed: a sold-out edition can be a deliberate
//      call even while Shopify shows stock.
//   4. Each product card on the World page (/products) and its product
//      page quote the shop price.
//   5. The retail column on the trade page (the trade column is a
//      proposal derived from it, so it is checked as 75% of retail).
//   6. Shop products the site never links — informational.
//   7. Shipping weights. International shipping is tiered on order weight
//      (under 1 kg £19.99, 1 kg and over £27.99), so A0 must weigh 1 kg
//      and A1/A2 0.5 kg; any other shipped variant must weigh more than
//      0 g. A print left at 0 kg ships an A0 basket at the A1 rate.
//   8. US prices. Every print sells in the US at the fixed USD house prices
//      in scripts/prices.mjs. A print without fixed USD prices on the US
//      market falls back to a converted price that drifts with the
//      exchange rate; npm run shop-prices sets them.
//
// Sent newsletters (newsletter-*.html) are not checked: they are history.
// welcome-email.html and coa-email.html are live templates, so they are.
//
// Run weekly by .github/workflows/shop-sync.yml, which opens or updates
// a GitHub issue when anything drifts.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRINT_PRICES } from './prices.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHOP = 'https://shop.folaadeleke.com';
const fix = process.argv.includes('--fix');
const SIZES = ['A0', 'A1', 'A2'];
// Grams per print size, as the International shipping tiers expect.
const PRINT_GRAMS = { A0: 1000, A1: 500, A2: 500 };

// Works Stephen has said are NOT for sale (none now: Loud Celebration,
// listed 2026-09-16, went back on sale 2026-11-01).
// The wall shows them sold out; anything that still sells them — the shop
// itself, or a live email template — is the thing that is wrong.
const NOT_FOR_SALE = new Map();

const problems = [];
const notes = [];
const fail = (file, msg) => problems.push(`${file}  ${msg}`);
const note = (msg) => notes.push(msg);

const money = (pence) => `£${(pence / 100).toFixed(2).replace(/\.00$/, '')}`;
const parseMoney = (s) => Math.round(parseFloat(String(s).replace(/[£,]/g, '')) * 100);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Shopify's storefront endpoints rate-limit bursts with 429; back off and
// retry, and give up with exit 2 ("could not read the shop", not "drift").
async function getJson(url, attempt = 1, country = 'GB') {
  // Pin the market: from a non-UK IP the storefront answers in that
  // market's currency (a US runner sees £500 as 661), which reads as drift.
  const currency = country === 'US' ? 'USD' : 'GBP';
  const res = await fetch(url, { headers: { accept: 'application/json', cookie: `localization=${country}; cart_currency=${currency}` } });
  if (res.status === 404) return null;
  if (res.status === 429 || res.status >= 500) {
    if (attempt >= 5) { console.error(`check-shop: ${url} still answering ${res.status} after ${attempt} tries — try again later`); process.exit(2); }
    await sleep((Number(res.headers.get('retry-after')) || 2 ** attempt) * 1000);
    return getJson(url, attempt + 1, country);
  }
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

// A few requests at a time, not thirty at once.
async function mapLimit(items, limit, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: limit }, async () => { while (i < items.length) out.push(await fn(items[i++])); }));
  return out;
}

// ── the catalogue ────────────────────────────────────────────────────────
const products = new Map(); // handle -> { title, variants: {A1: pence, ...}, available, variantAvail }
const weights = []; // { handle, size, grams, ships }
for (let page = 1; ; page++) {
  const data = await getJson(`${SHOP}/products.json?limit=250&page=${page}`);
  const list = data?.products ?? [];
  for (const p of list) {
    const variants = {};
    for (const v of p.variants) {
      variants[v.title] = parseMoney(v.price);
      weights.push({ handle: p.handle, size: v.title, grams: v.grams, ships: v.requires_shipping });
    }
    products.set(p.handle, { title: p.title, variants, available: null });
  }
  if (list.length < 250) break;
}
if (products.size === 0) { console.error('check-shop: the shop returned no products — is shop.folaadeleke.com up?'); process.exit(2); }

// ── what the site links ──────────────────────────────────────────────────
const tracked = execFileSync('git', ['ls-files', '-z', '*.html'], { cwd: repoRoot, encoding: 'utf8' }).split('\0').filter(Boolean)
  .filter((f) => !/^(mockups|shopify-theme)\//.test(f) && !/^newsletter-.*\.html$/.test(f));
// Working tree first, index second: a tracked file deleted locally but not yet committed is still live.
const contents = (file) => existsSync(resolve(repoRoot, file)) ? readFileSync(resolve(repoRoot, file), 'utf8') : execFileSync('git', ['show', `:${file}`], { cwd: repoRoot, encoding: 'utf8' });
const linked = new Map(); // handle -> Set(files)
for (const file of tracked) {
  const text = contents(file);
  for (const m of text.matchAll(/shop\.folaadeleke\.com\/products\/([a-z0-9-]+)/g)) {
    if (!linked.has(m[1])) linked.set(m[1], new Set());
    linked.get(m[1]).add(file);
  }
}

// 1. every link resolves, and nothing sells a work that is not for sale
for (const [handle, files] of linked) {
  if (!products.has(handle)) fail([...files].join(', '), `links to ${SHOP}/products/${handle}, which is not in the shop (404 for the buyer)`);
  else if (NOT_FOR_SALE.has(handle)) fail([...files].join(', '), `sells ${NOT_FOR_SALE.get(handle)}, which is not for sale — replace the link or the tile`);
}

// availability for the handles the wall uses (one request each)
const prints = resolve(repoRoot, 'prints/index.html');
let wall = readFileSync(prints, 'utf8');
// One block per print; the attribute line is parsed on its own so an
// optional attribute (data-shop) cannot be skipped by a lazy match.
const BLOCK_RE = /^ {8}<a class="hang([^"]*)" href="#[^"]+" id="([^"]+)"\n([^\n]*)>\n[\s\S]*?^ {8}<\/a>\n/gm;
const attr = (line, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(line)?.[1] ?? null;
const hangs = [...wall.matchAll(BLOCK_RE)].map((m) => ({
  classes: m[1], slug: m[2], attrs: m[3],
  title: attr(m[3], 'data-title'), sizes: attr(m[3], 'data-sizes'),
  handle: /\/products\/([a-z0-9-]+)/.exec(attr(m[3], 'data-shop') ?? '')?.[1] ?? null,
  tomb: /<div class="tomb"><b>[^<]*<\/b><span>([^<]*)<\/span>/.exec(m[0])?.[1] ?? '',
}));
await mapLimit(hangs, 4, async (h) => {
  const handle = h.handle ?? (products.has(h.slug) ? h.slug : null);
  if (!handle) return;
  const js = await getJson(`${SHOP}/products/${handle}.js`).catch(() => null);
  if (js && products.has(handle)) products.get(handle).available = js.available;
});

// 2 + 3. the wall
let fixed = 0;
for (const h of hangs) {
  const soldOutOnSite = /\bsold-out\b/.test(h.classes) || !h.handle;
  const handle = h.handle ?? (products.has(h.slug) ? h.slug : null);
  const p = handle ? products.get(handle) : null;
  if (!p) {
    if (h.handle) continue; // already reported under 1
    continue; // sold out with no product anywhere: nothing to compare
  }
  const shopSizes = SIZES.filter((s) => s in p.variants);
  if (h.handle) {
    const want = shopSizes.map((s) => `${s} — ${money(p.variants[s])}`).join(' / ');
    const top = shopSizes[0]; // largest size the shop sells
    const tombEdition = h.tomb.split(' · ')[0]; // "Edition of 15", "Edition of 15 + 2 AP"…
    const wantTomb = `${tombEdition} · ${top} — ${money(p.variants[top] ?? 0)}`;
    if (h.sizes !== want) {
      fail('prints/index.html', `${h.title}: data-sizes says "${h.sizes}" but the shop sells ${want}`);
      if (fix) { wall = wall.replace(h.attrs, h.attrs.replace(`data-sizes="${h.sizes}"`, `data-sizes="${want}"`)); fixed++; }
    }
    if (top && h.tomb !== wantTomb && h.tomb.startsWith('Edition of ')) {
      fail('prints/index.html', `${h.title}: tomb says "${h.tomb}" but ${top} is ${money(p.variants[top])}`);
      if (fix) { wall = wall.replace(`<b>${h.title.replace(/&/g, '&amp;')}</b><span>${h.tomb}</span>`, `<b>${h.title.replace(/&/g, '&amp;')}</b><span>${wantTomb}</span>`); fixed++; }
    }
  }
  if (p.available === true && soldOutOnSite) {
    if (NOT_FOR_SALE.has(handle)) fail('shop', `${h.title} is not for sale, but ${SHOP}/products/${handle} still takes orders — unpublish it or zero its inventory in Shopify Admin`);
    else fail('prints/index.html', `${h.title} is marked sold out on the wall but ${SHOP}/products/${handle} is available — sold out for real, or drift? (if for real, add it to NOT_FOR_SALE in scripts/check-shop.mjs)`);
  }
  if (p.available === false && !soldOutOnSite) fail('prints/index.html', `${h.title} is for sale on the wall but ${SHOP}/products/${handle} shows no stock — mark it sold out or restock`);
}
if (fix && fixed) { writeFileSync(prints, wall); console.log(`check-shop: rewrote ${fixed} price string${fixed === 1 ? '' : 's'} in prints/index.html — review the diff and commit`); }

// 4. World page: each product card on /products, and the page it opens.
// A card's shop product shares its slug (the wallpaper pack), or, for a
// product sold as several shop products (Mama Comfort's colourways), it
// is every shop link on its page, which must then share one price.
const PRICE = /class="(?:card|product)-price"[^>]*>(?:&#163;|£)([\d.]+)</;
for (const [, slug, card] of contents('products/index.html').matchAll(/<a class="product-card" href="\/products\/([\w-]+)">([\s\S]*?)<\/a>/g)) {
  const pageFile = `products/${slug}/index.html`;
  const page = contents(pageFile);
  const handles = products.has(slug) ? [slug]
    : [...new Set([...page.matchAll(/shop\.folaadeleke\.com\/products\/([\w-]+)/g)].map((m) => m[1]))].filter((h) => products.has(h));
  // A page listing several products (greeting cards) quotes a price beside
  // each one, so check every entry against its own shop product.
  const entries = [...page.matchAll(/<article\b[\s\S]*?<\/article>/g)]
    .map(([a]) => ({ handle: /\/products\/([\w-]+)"/.exec(a)?.[1], price: /(?:&#163;|£)([\d.]+)/.exec(a)?.[1] }))
    .filter((e) => handles.includes(e.handle));
  const prices = new Set(handles.map((h) => Object.values(products.get(h).variants)[0]));
  if (prices.size === 0) { fail('products/index.html', `the ${slug} card has no product in the shop`); continue; }
  if (prices.size > 1) { fail(pageFile, `the shop sells ${handles.join(', ')} at different prices (${[...prices].map(money).join(', ')}) — which one does the site quote?`); continue; }
  const [price] = prices;
  for (const e of entries) {
    const want = Object.values(products.get(e.handle).variants)[0];
    if (!e.price) fail(pageFile, `no price found for ${e.handle}`);
    else if (parseMoney(e.price) !== want) fail(pageFile, `shows £${e.price} for ${e.handle} but the shop sells it at ${money(want)}`);
  }
  for (const [file, text] of [['products/index.html', card], ...(entries.length ? [] : [[pageFile, page]])]) {
    const m = PRICE.exec(text);
    if (!m) fail(file, `no price found for ${slug}`);
    else if (parseMoney(m[1]) !== price) fail(file, `shows £${m[1]} for ${slug} but the shop sells it at ${money(price)}`);
  }
}

// 5. trade page retail column
const tradeFile = 'trade/cd95f790da1e/index.html';
const trade = readFileSync(resolve(repoRoot, tradeFile), 'utf8');
const ref = products.get('sisterhood') ?? [...products.values()].find((p) => 'A1' in p.variants);
if (ref) {
  for (const s of SIZES) {
    const row = new RegExp(`<td>${s}</td><td class="num">[^<]*</td><td class="num">£([\\d.]+)</td><td class="num">£([\\d.]+)</td>`).exec(trade);
    if (!row) continue;
    const retail = ref.variants[s];
    if (parseMoney(row[1]) !== retail) fail(tradeFile, `${s} retail column says £${row[1]} but the shop sells ${s} at ${money(retail)}`);
    if (parseMoney(row[2]) !== Math.round(retail * 0.75)) fail(tradeFile, `${s} trade column says £${row[2]}, which is not 75% of the shop's ${money(retail)}`);
  }
}

// 6. products nobody links
for (const handle of products.keys()) {
  if (!linked.has(handle)) note(`${SHOP}/products/${handle} ("${products.get(handle).title}") is in the shop but nothing on the site links to it`);
}

// 7. shipping weights
for (const w of weights) {
  const want = PRINT_GRAMS[w.size];
  if (want !== undefined && w.grams !== want) fail('shop', `${w.handle} ${w.size} weighs ${w.grams} g but should be ${want} g — international shipping is tiered on weight (set it in Shopify Admin, variant → Shipping)`);
  else if (want === undefined && w.ships && !(w.grams > 0)) fail('shop', `${w.handle} ${w.size} ships but weighs 0 g — set its weight in Shopify Admin`);
}

// 8. US prices
for (let page = 1; ; page++) {
  const list = (await getJson(`${SHOP}/products.json?limit=250&page=${page}`, 1, 'US'))?.products ?? [];
  for (const p of list) {
    if (!p.variants.length || !p.variants.every((v) => v.title in PRINT_PRICES)) continue;
    for (const v of p.variants) {
      const want = PRINT_PRICES[v.title].USD;
      if (parseMoney(v.price) !== want * 100) fail('shop', `${p.handle} ${v.title} sells in the US at $${Number(v.price)}, not the house $${want} — run npm run shop-prices (or set a fixed USD price on the US market)`);
    }
  }
  if (list.length < 250) break;
}

// ── report ───────────────────────────────────────────────────────────────
for (const n of notes) console.log(`note   ${n}`);
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`\n${problems.length} difference${problems.length === 1 ? '' : 's'} between the site and the shop.`);
  process.exit(1);
}
console.log(`check-shop: ${products.size} products, ${hangs.length} hangs on the wall, ${linked.size} handles linked — site and shop agree.`);
