#!/usr/bin/env node
// Keeps the Shopify "Shop" collection in the same order as the wall on
// prints/index.html, so shop.folaadeleke.com lists the works the way they
// hang. The shop theme's home grid and /collections/all read that
// collection (shopify-theme/sections/main-index.liquid, main-collection.liquid).
//
//   npm run shop-order              # sync now
//   npm run shop-order -- --dry-run # show what would change; write nothing
//
// hang-print.mjs runs this after it updates the wall.
//
// What it does:
//   1. Reads every data-shop product handle on the wall, in wall order.
//   2. Adds any of those products that are missing from the collection
//      (a newly hung print). A handle with no Shopify product is reported
//      and skipped: create and publish the product, then run this again.
//   3. Reorders the collection: wall works first, in wall order; anything
//      else in the collection (Mama Comfort, cards, wallpapers…) keeps its
//      current relative order after them.
//
// Needs a Shopify Admin API access token with read_products and
// write_products, from a custom app (Shopify admin → Settings → Apps and
// sales channels → Develop apps). Put it in .env at the repo root, which is
// gitignored. Never commit it: this repository is public.
//
//   SHOPIFY_STORE=<store>.myshopify.com
//   SHOPIFY_ADMIN_TOKEN=shpat_…
//   SHOPIFY_ORDER_COLLECTION=shop   # optional, the collection's handle
//
// Without a token it prints how to set one up and exits 0, so hanging a
// print never fails because of it.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const API_VERSION = '2026-10';
const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '..');
const PRINTS = resolve(repoRoot, 'prints/index.html');

export function loadEnv() {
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

/** Product handles on the wall, in hanging order (Entrance first). */
export function wallHandles(html) {
  const wall = html.slice(Math.max(0, html.indexOf('id="track"')));
  const out = [];
  for (const m of wall.matchAll(/data-shop="https:\/\/shop\.folaadeleke\.com\/products\/([^"?#/]+)/g)) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

/** Wall works first in wall order, then everything else as it stands. */
export function desiredOrder(current, wall) {
  const inCollection = new Set(current);
  const head = wall.filter((h) => inCollection.has(h));
  const onWall = new Set(head);
  return [...head, ...current.filter((h) => !onWall.has(h))];
}

export function client(store, token) {
  return async function gql(query, variables = {}) {
    const res = await fetch(`https://${store}/admin/api/${API_VERSION}/graphql.json`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-shopify-access-token': token },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) throw new Error(`Shopify Admin API returned ${res.status} ${res.statusText}`);
    const body = await res.json();
    if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join('; '));
    return body.data;
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readCollection(gql, handle) {
  let after = null;
  let col = null;
  const products = [];
  do {
    const data = await gql(
      `query($handle: String!, $after: String) {
        collectionByIdentifier(identifier: { handle: $handle }) {
          id title sortOrder
          sources { ... on CollectionConditionsSource { id } }
          products(first: 100, after: $after, sortKey: COLLECTION_DEFAULT) {
            nodes { id handle }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { handle, after },
    );
    col = data.collectionByIdentifier;
    if (!col) return null;
    products.push(...col.products.nodes);
    after = col.products.pageInfo.hasNextPage ? col.products.pageInfo.endCursor : null;
  } while (after);
  return { id: col.id, title: col.title, sortOrder: col.sortOrder, sourceId: col.sources.find((s) => s?.id)?.id ?? null, products };
}

/**
 * Sync the collection to the wall. Returns a short summary; never throws for
 * a missing token (it reports and skips).
 * @param {{ dryRun?: boolean, html?: string, log?: (s: string) => void }} [o]
 */
export async function syncShopOrder({ dryRun = false, html, log = console.log } = {}) {
  const env = loadEnv();
  const store = env.SHOPIFY_STORE;
  const token = env.SHOPIFY_ADMIN_TOKEN;
  const handle = env.SHOPIFY_ORDER_COLLECTION || 'shop';
  if (!store || !token) {
    log('shop    order not synced: set SHOPIFY_STORE and SHOPIFY_ADMIN_TOKEN in .env (see scripts/sync-shop-order.mjs),');
    log(`        or drag the print into place in Shopify admin → Products → Collections → ${handle}.`);
    return { skipped: true };
  }

  const gql = client(store, token);
  const wall = wallHandles(html ?? readFileSync(PRINTS, 'utf8'));
  let col = await readCollection(gql, handle);
  if (!col) throw new Error(`no collection with handle "${handle}" in Shopify`);
  if (col.sortOrder !== 'MANUAL') throw new Error(`collection "${handle}" is sorted ${col.sortOrder}, not MANUAL — set it to Manual in Shopify admin`);

  // 1. Add wall works that aren't in the collection yet.
  const have = new Set(col.products.map((p) => p.handle));
  const missing = wall.filter((h) => !have.has(h));
  const toAdd = [];
  for (const h of missing) {
    const { productByIdentifier: p } = await gql(
      `query($h: String!) { productByIdentifier(identifier: { handle: $h }) { id status } }`,
      { h },
    );
    if (!p) log(`warn    ${h} is on the wall but has no Shopify product — create it, then run npm run shop-order`);
    else toAdd.push({ handle: h, id: p.id, status: p.status });
  }
  if (toAdd.length) {
    if (!col.sourceId) throw new Error(`collection "${handle}" has no hand-picked source to add products to`);
    log(`shop    ${dryRun ? 'would add' : 'adding'} ${toAdd.map((p) => p.handle + (p.status === 'ACTIVE' ? '' : ` (${p.status.toLowerCase()})`)).join(', ')} to "${col.title}"`);
    if (!dryRun) {
      const { collectionUpdate } = await gql(
        `mutation($c: CollectionUpdateInput!) { collectionUpdate(collection: $c) { userErrors { field message } } }`,
        { c: { id: col.id, sourcesToUpdate: [{ condition: { id: col.sourceId, inclusion: { selectionsToAdd: toAdd.map((p) => ({ productId: p.id })) } } }] } },
      );
      if (collectionUpdate.userErrors.length) throw new Error(collectionUpdate.userErrors.map((e) => e.message).join('; '));
      // Membership updates land asynchronously; wait until they show.
      for (let i = 0; i < 20; i++) {
        col = await readCollection(gql, handle);
        const now = new Set(col.products.map((p) => p.handle));
        if (toAdd.every((p) => now.has(p.handle))) break;
        await sleep(1000);
      }
    }
  }

  // 2. Reorder. In a dry run, count the would-be additions at the end, which
  // is where Shopify puts new members.
  const current = col.products.map((p) => p.handle);
  if (dryRun) current.push(...toAdd.map((p) => p.handle).filter((h) => !current.includes(h)));
  const want = desiredOrder(current, wall);
  const first = want.findIndex((h, i) => h !== current[i]);
  if (first === -1) {
    log(`shop    "${col.title}" already matches the wall (${want.length} products)`);
    return { added: toAdd.length, moved: 0 };
  }
  const idOf = Object.fromEntries([...col.products, ...toAdd].map((p) => [p.handle, p.id]));
  const moves = want.slice(first).map((h, i) => ({ id: idOf[h], newPosition: String(first + i) }));
  log(`shop    ${dryRun ? 'would reorder' : 'reordering'} "${col.title}" from position ${first + 1} (${want[first]} first of ${moves.length})`);
  if (dryRun) return { added: toAdd.length, moved: moves.length, dryRun: true };

  for (let i = 0; i < moves.length; i += 250) {
    const { collectionReorderProducts: r } = await gql(
      `mutation($id: ID!, $moves: [MoveInput!]!) { collectionReorderProducts(id: $id, moves: $moves) { job { id done } userErrors { field message } } }`,
      { id: col.id, moves: moves.slice(i, i + 250) },
    );
    if (r.userErrors.length) throw new Error(r.userErrors.map((e) => e.message).join('; '));
    for (let n = 0; r.job && !r.job.done && n < 30; n++) {
      await sleep(1000);
      r.job = (await gql(`query($id: ID!) { job(id: $id) { id done } }`, { id: r.job.id })).job;
    }
  }
  log(`shop    "${col.title}" now follows the wall: ${want.slice(0, 3).join(', ')}…`);
  return { added: toAdd.length, moved: moves.length };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  syncShopOrder({ dryRun: process.argv.includes('--dry-run') }).catch((e) => {
    console.error(`sync-shop-order: ${e.message}`);
    process.exit(1);
  });
}
