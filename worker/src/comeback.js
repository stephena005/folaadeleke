/**
 * ═══════════════════════════════════════════════════════════════
 * ABANDONED CHECKOUT OFFER ("comeback")
 * ═══════════════════════════════════════════════════════════════
 * Hourly. Finds Shopify checkouts untouched for COMEBACK_DELAY_HOURS
 * (24) that hold at least one print, and sends the customer a
 * single-use code for COMEBACK_PERCENTAGE (10) % off prints only.
 *
 * The code:
 *   - applies to the Prints collection only
 *   - cannot combine with any other discount (order, product or shipping)
 *   - is locked to that customer, one use, COMEBACK_HOURS (48) long
 *
 * Who gets one:
 *   - checkout not completed, and no order placed since it was abandoned
 *   - customer opted in to email marketing (PECR; see README)
 *   - first time ever for that address (KV, 365 days)
 *
 * Off unless COMEBACK_ENABLED = "true". COMEBACK_ALLOWLIST (comma-
 * separated addresses) restricts sends to those addresses for testing.
 * ═══════════════════════════════════════════════════════════════
 */

import { shopifyGraphQL, randomCode, sha256Hex } from './shared.js';
import { buildComebackEmail } from './comeback-email.js';

export const COMEBACK_CRON = '7 * * * *'; // the :07 firing of HOURLY_CRON in index.js
const OFFER_MEMORY_TTL = 60 * 60 * 24 * 365;

const CHECKOUTS_QUERY = `
  query comebackCheckouts($q: String!, $prints: ID!, $cursor: String) {
    abandonedCheckouts(first: 25, after: $cursor, query: $q, sortKey: CREATED_AT) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        updatedAt
        completedAt
        abandonedCheckoutUrl
        customer {
          id
          firstName
          lastOrder { createdAt }
          defaultEmailAddress { emailAddress marketingState marketingUnsubscribeUrl }
        }
        lineItems(first: 50) {
          nodes {
            title
            image { url }
            product { id title inCollection(id: $prints) }
          }
        }
      }
    }
  }`;

const CREATE_MUTATION = `
  mutation createComebackCode($discount: DiscountCodeBasicInput!) {
    discountCodeBasicCreate(basicCodeDiscount: $discount) {
      codeDiscountNode { id }
      userErrors { field code message }
    }
  }`;

const DELETE_MUTATION = `
  mutation deleteComebackCode($id: ID!) {
    discountCodeDelete(id: $id) {
      deletedCodeDiscountId
      userErrors { field message }
    }
  }`;

export function config(env) {
  return {
    enabled: env.COMEBACK_ENABLED === 'true',
    delayHours: Number(env.COMEBACK_DELAY_HOURS || 24),
    lookbackHours: Number(env.COMEBACK_LOOKBACK_HOURS || 6),
    codeHours: Number(env.COMEBACK_HOURS || 48),
    percent: Number(env.COMEBACK_PERCENTAGE || 10),
    prefix: env.COMEBACK_CODE_PREFIX || 'FA-BACK-',
    printsCollection: env.PRINTS_COLLECTION_ID,
    storefront: (env.SHOP_STOREFRONT || 'https://shop.folaadeleke.com').replace(/\/$/, ''),
    requireConsent: env.COMEBACK_REQUIRE_CONSENT !== 'false',
    maxPerRun: Number(env.COMEBACK_MAX_PER_RUN || 15),
    allowlist: (env.COMEBACK_ALLOWLIST || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  };
}

/**
 * Pure eligibility check, so it can be tested without Shopify.
 * Returns { ok: true, email, prints } or { ok: false, reason }.
 */
export function assessCheckout(co, cfg) {
  if (co.completedAt) return { ok: false, reason: 'completed' };

  const customer = co.customer;
  const address = customer?.defaultEmailAddress;
  const email = String(address?.emailAddress || '').trim().toLowerCase();
  if (!customer?.id || !email) return { ok: false, reason: 'no_email' };

  if (cfg.requireConsent && address.marketingState !== 'SUBSCRIBED') return { ok: false, reason: 'no_consent' };

  const lastOrderAt = Date.parse(customer.lastOrder?.createdAt || '');
  if (lastOrderAt && lastOrderAt >= Date.parse(co.updatedAt)) return { ok: false, reason: 'ordered_since' };

  const prints = (co.lineItems?.nodes || [])
    .filter((li) => li.product?.inCollection)
    .map((li) => ({ title: li.product.title || li.title, imageUrl: li.image?.url || null }));
  if (prints.length === 0) return { ok: false, reason: 'no_prints' };

  if (cfg.allowlist.length && !cfg.allowlist.includes(email)) return { ok: false, reason: 'not_allowlisted' };

  return { ok: true, email, prints };
}

/** /discount/CODE applies the code, then redirects into the saved checkout. */
export function buildCtaUrl(storefront, code, recoveryUrl) {
  let redirect = '/cart';
  try {
    const u = new URL(recoveryUrl);
    redirect = u.pathname + u.search;
  } catch { /* fall back to the cart */ }
  return `${storefront}/discount/${encodeURIComponent(code)}?redirect=${encodeURIComponent(redirect)}`;
}

export async function runComeback(env, now = new Date()) {
  const cfg = config(env);
  const summary = { scanned: 0, sent: 0, failed: 0, skipped: {} };
  const skip = (reason) => { summary.skipped[reason] = (summary.skipped[reason] || 0) + 1; };

  if (!cfg.enabled) return { ...summary, disabled: true };
  if (!cfg.printsCollection || !env.RESEND_API_KEY || !env.COMEBACK_FROM) {
    console.error('comeback: PRINTS_COLLECTION_ID, RESEND_API_KEY and COMEBACK_FROM are all required');
    return { ...summary, misconfigured: true };
  }

  const to = new Date(now.getTime() - cfg.delayHours * 3600e3);
  const from = new Date(to.getTime() - cfg.lookbackHours * 3600e3);
  const q = `recovery_state:not_recovered updated_at:>='${from.toISOString()}' updated_at:<='${to.toISOString()}'`;

  let cursor = null;
  for (let page = 0; page < 10 && summary.sent < cfg.maxPerRun; page++) {
    const res = await shopifyGraphQL(env, CHECKOUTS_QUERY, { q, prints: cfg.printsCollection, cursor });
    // Recorded in meta:last-comeback (and /health) so a failing run says why.
    if (!res.ok) { summary.failed++; summary.lastError = 'checkout query: ' + (res.error || 'unknown'); break; }
    const conn = res.data?.data?.abandonedCheckouts;
    if (!conn) break;

    for (const co of conn.nodes || []) {
      if (summary.sent >= cfg.maxPerRun) break;
      summary.scanned++;

      const verdict = assessCheckout(co, cfg);
      if (!verdict.ok) { skip(verdict.reason); continue; }

      const key = 'comeback:' + (await sha256Hex(verdict.email));
      if (await env.CLAIMS.get(key)) { skip('already_offered'); continue; }

      const outcome = await offer(env, cfg, co, verdict, now);
      if (!outcome.ok) { summary.failed++; continue; }

      await env.CLAIMS.put(key, JSON.stringify({
        code: outcome.code, checkout: co.id, sentAt: now.toISOString(), expiresAt: outcome.endsAt.toISOString(),
      }), { expirationTtl: OFFER_MEMORY_TTL });
      summary.sent++;
    }

    if (!conn.pageInfo?.hasNextPage) break;
    cursor = conn.pageInfo.endCursor;
  }

  console.log('comeback:', JSON.stringify(summary));
  return summary;
}

async function offer(env, cfg, co, verdict, now) {
  const endsAt = new Date(now.getTime() + cfg.codeHours * 3600e3);
  const minted = await mintCode(env, cfg, co.customer.id, now, endsAt);
  if (!minted.ok) return { ok: false };

  const unsubscribeUrl = co.customer.defaultEmailAddress.marketingUnsubscribeUrl;
  const email = buildComebackEmail({
    code: minted.code,
    endsAt,
    ctaUrl: buildCtaUrl(cfg.storefront, minted.code, co.abandonedCheckoutUrl),
    unsubscribeUrl,
    firstName: co.customer.firstName,
    prints: verdict.prints,
    percent: cfg.percent,
  });

  const sent = await sendEmail(env, verdict.email, email, unsubscribeUrl, co.id);
  if (!sent) {
    // Don't leave a live code nobody was told about.
    await shopifyGraphQL(env, DELETE_MUTATION, { id: minted.id });
    return { ok: false };
  }
  return { ok: true, code: minted.code, endsAt };
}

async function mintCode(env, cfg, customerId, startsAt, endsAt) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = cfg.prefix + randomCode(8);
    const result = await shopifyGraphQL(env, CREATE_MUTATION, {
      discount: {
        title: 'Abandoned checkout — ' + code,
        code,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        usageLimit: 1,
        appliesOncePerCustomer: true,
        // Locked to the customer who abandoned, so a forwarded email is useless.
        context: { customers: { add: [customerId] } },
        customerGets: {
          value: { percentage: cfg.percent / 100 },
          items: { collections: { add: [cfg.printsCollection] } },
        },
        // Cannot be used with any other active discount.
        combinesWith: { orderDiscounts: false, productDiscounts: false, shippingDiscounts: false },
      },
    });
    if (!result.ok) return { ok: false };

    const payload = result.data?.data?.discountCodeBasicCreate;
    const userErrors = payload?.userErrors || [];
    if (userErrors.length === 0 && payload?.codeDiscountNode?.id) return { ok: true, code, id: payload.codeDiscountNode.id };

    if (!userErrors.some((e) => /taken|already exists|duplicate/i.test(e.message || ''))) {
      console.error('comeback discountCodeBasicCreate userErrors', JSON.stringify(userErrors));
      return { ok: false };
    }
  }
  return { ok: false };
}

async function sendEmail(env, to, email, unsubscribeUrl, checkoutId) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      // A retried run must not double-send the same checkout.
      'Idempotency-Key': 'comeback-' + checkoutId.split('/').pop(),
    },
    body: JSON.stringify({
      from: env.COMEBACK_FROM,
      to: [to],
      reply_to: env.COMEBACK_REPLY_TO || undefined,
      subject: email.subject,
      html: email.html,
      text: email.text,
      headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>` },
    }),
  });
  if (!res.ok) {
    console.error('comeback resend error', res.status, await res.text());
    return false;
  }
  return true;
}
