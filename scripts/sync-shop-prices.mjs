#!/usr/bin/env node
// Sets every print in the Shopify store to the house prices in
// scripts/prices.mjs: the GBP base price on each A0/A1/A2 variant, and a
// fixed USD price for each of those variants on the US market's price list.
//
//   npm run shop-prices              # set them now
//   npm run shop-prices -- --dry-run # show what would change; write nothing
//
// hang-print.mjs runs this after it updates the wall, so a new print sells
// at the house prices in the US too. Without the fixed USD prices a new
// print falls back to converting its GBP price (a $656 A0 that drifts with
// the exchange rate), which is how the newer prints ended up dearer in the
// US than the rest before 15 Dec 2026.
//
// A print is an active or draft product whose variants are all titled A0,
// A1 or A2. Anything else (Mama Comfort, cards, wallpapers, archived works
// that still list A3) is left alone.
//
// Needs the same .env as scripts/sync-shop-order.mjs (SHOPIFY_STORE,
// SHOPIFY_ADMIN_TOKEN with read_products, write_products and
// write_markets / read_markets). Without them it says so and exits 0. With
// no token, set prices with the Shopify connector instead, from the table
// in scripts/prices.mjs.

import { pathToFileURL } from 'node:url';
import { PRINT_PRICES, PRINT_SIZES } from './prices.mjs';
import { client, loadEnv } from './sync-shop-order.mjs';

const amount = (s) => Number(s).toFixed(2);

async function printProducts(gql) {
  const out = [];
  let after = null;
  do {
    const { products } = await gql(
      `query($after: String) {
        products(first: 100, after: $after, query: "status:active OR status:draft") {
          nodes { id handle variants(first: 10) { nodes { id title price } } }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { after },
    );
    for (const p of products.nodes) {
      const vs = p.variants.nodes;
      if (vs.length && vs.every((v) => PRINT_SIZES.includes(v.title))) out.push({ id: p.id, handle: p.handle, variants: vs });
    }
    after = products.pageInfo.hasNextPage ? products.pageInfo.endCursor : null;
  } while (after);
  return out;
}

/** The USD price list of the market that sells to the United States. */
async function usPriceList(gql) {
  const { markets } = await gql(
    `{ markets(first: 50) { nodes { name status
        conditions { regionsCondition { regions(first: 100) { nodes { ... on MarketRegionCountry { code } } } } }
        catalogs(first: 10) { nodes { priceList { id currency } } } } } }`,
  );
  const m = markets.nodes.find((n) => n.status === 'ACTIVE' && n.conditions?.regionsCondition?.regions.nodes.some((r) => r.code === 'US'));
  if (!m) throw new Error('no active market sells to the United States');
  const pl = m.catalogs.nodes.map((c) => c.priceList).find((p) => p?.currency === 'USD');
  if (!pl) throw new Error(`market "${m.name}" has no USD price list`);
  return { id: pl.id, market: m.name };
}

async function fixedPrices(gql, id) {
  const have = new Map();
  let after = null;
  do {
    const { priceList } = await gql(
      `query($id: ID!, $after: String) { priceList(id: $id) {
        prices(first: 100, after: $after, originType: FIXED) { nodes { variant { id } price { amount } } pageInfo { hasNextPage endCursor } } } }`,
      { id, after },
    );
    for (const n of priceList.prices.nodes) have.set(n.variant.id, amount(n.price.amount));
    after = priceList.prices.pageInfo.hasNextPage ? priceList.prices.pageInfo.endCursor : null;
  } while (after);
  return have;
}

/**
 * @param {{ dryRun?: boolean, log?: (s: string) => void }} [o]
 */
export async function syncShopPrices({ dryRun = false, log = console.log } = {}) {
  const env = loadEnv();
  if (!env.SHOPIFY_STORE || !env.SHOPIFY_ADMIN_TOKEN) {
    log('prices  not synced: set SHOPIFY_STORE and SHOPIFY_ADMIN_TOKEN in .env (see scripts/sync-shop-prices.mjs),');
    log('        or set them in Shopify (GBP on the variants, USD on the US market price list) from scripts/prices.mjs.');
    return { skipped: true };
  }
  const gql = client(env.SHOPIFY_STORE, env.SHOPIFY_ADMIN_TOKEN);
  const prints = await printProducts(gql);
  const pl = await usPriceList(gql);
  const usd = await fixedPrices(gql, pl.id);

  let gbpChanged = 0;
  const usdWanted = [];
  for (const p of prints) {
    const change = p.variants.filter((v) => amount(v.price) !== amount(PRINT_PRICES[v.title].GBP));
    for (const v of p.variants) {
      if (usd.get(v.id) !== amount(PRINT_PRICES[v.title].USD)) usdWanted.push({ handle: p.handle, title: v.title, variantId: v.id, price: { amount: amount(PRINT_PRICES[v.title].USD), currencyCode: 'USD' } });
    }
    if (!change.length) continue;
    gbpChanged += change.length;
    log(`prices  ${dryRun ? 'would set' : 'setting'} ${p.handle} ${change.map((v) => `${v.title} £${Number(v.price)}→£${PRINT_PRICES[v.title].GBP}`).join(', ')}`);
    if (dryRun) continue;
    const { productVariantsBulkUpdate: r } = await gql(
      `mutation($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $p, variants: $v) { userErrors { field message } } }`,
      { p: p.id, v: change.map((v) => ({ id: v.id, price: amount(PRINT_PRICES[v.title].GBP) })) },
    );
    if (r.userErrors.length) throw new Error(`${p.handle}: ${r.userErrors.map((e) => e.message).join('; ')}`);
  }

  if (usdWanted.length) {
    const handles = [...new Set(usdWanted.map((u) => u.handle))];
    log(`prices  ${dryRun ? 'would set' : 'setting'} ${usdWanted.length} USD price${usdWanted.length === 1 ? '' : 's'} on "${pl.market}" (${handles.slice(0, 5).join(', ')}${handles.length > 5 ? `, +${handles.length - 5} more` : ''})`);
    if (!dryRun) {
      for (let i = 0; i < usdWanted.length; i += 100) {
        const { priceListFixedPricesAdd: r } = await gql(
          `mutation($id: ID!, $p: [PriceListPriceInput!]!) { priceListFixedPricesAdd(priceListId: $id, prices: $p) { userErrors { field message } } }`,
          { id: pl.id, p: usdWanted.slice(i, i + 100).map(({ variantId, price }) => ({ variantId, price })) },
        );
        if (r.userErrors.length) throw new Error(r.userErrors.map((e) => e.message).join('; '));
      }
    }
  }

  if (!gbpChanged && !usdWanted.length) log(`prices  all ${prints.length} prints already at the house prices (GBP and USD)`);
  return { prints: prints.length, gbp: gbpChanged, usd: usdWanted.length, dryRun };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  syncShopPrices({ dryRun: process.argv.includes('--dry-run') }).catch((e) => {
    console.error(`sync-shop-prices: ${e.message}`);
    process.exit(1);
  });
}
