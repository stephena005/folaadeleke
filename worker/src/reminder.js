/**
 * ═══════════════════════════════════════════════════════════════
 * WELCOME CODE EXPIRY REMINDER
 * ═══════════════════════════════════════════════════════════════
 * When /claim mints a welcome code, a reminder is queued in KV under
 *   remind:<expiresAt ISO>:<sha256(email)>
 * so a prefix list returns them soonest-expiring first.
 *
 * Hourly (REMINDER_CRON), for each code that expires within
 * REMINDER_LEAD_HOURS (12) but not within REMINDER_MIN_HOURS (1):
 *   - skip if the code has already been used (Shopify asyncUsageCount)
 *   - skip if the address is not an active beehiiv subscriber
 *     (the claim form takes any typed address; this is what stops the
 *      reminder being sent to someone who never signed up)
 *   - skip if the address opted out via /unsubscribe
 *   - otherwise send one email via Resend
 * The queue entry is deleted either way: one reminder per code, ever.
 *
 * Off unless REMINDER_ENABLED = "true". REMINDER_ALLOWLIST (comma-
 * separated) restricts queuing to those addresses for testing.
 * Plain-text addresses live in KV only until the code expires.
 * ═══════════════════════════════════════════════════════════════
 */

import { shopifyGraphQL, sha256Hex } from './shared.js';
import { buildReminderEmail } from './reminder-email.js';
import { esc } from './comeback-email.js';

export const REMINDER_CRON = '37 * * * *';
export const REMINDER_MINUTE = 37; // the :37 firing of HOURLY_CRON in index.js
const PREFIX = 'remind:';
const OPTOUT_PREFIX = 'optout:';
const OPTOUT_TTL = 60 * 60 * 24 * 365 * 3;

const USAGE_QUERY = `
  query welcomeCodeUsage($code: String!) {
    codeDiscountNodeByCode(code: $code) {
      id
      codeDiscount { ... on DiscountCodeBasic { asyncUsageCount status } }
    }
  }`;

export function config(env) {
  return {
    enabled: env.REMINDER_ENABLED === 'true',
    leadHours: Number(env.REMINDER_LEAD_HOURS || 12),
    minHours: Number(env.REMINDER_MIN_HOURS || 1),
    maxPerRun: Number(env.REMINDER_MAX_PER_RUN || 12),
    percent: Number(env.DISCOUNT_PERCENTAGE || 15),
    storefront: (env.SHOP_STOREFRONT || 'https://shop.folaadeleke.com').replace(/\/$/, ''),
    from: env.REMINDER_FROM || env.COMEBACK_FROM,
    replyTo: env.REMINDER_REPLY_TO || env.COMEBACK_REPLY_TO,
    unsubscribeBase: (env.REMINDER_UNSUBSCRIBE_BASE || '').replace(/\/$/, ''),
    allowlist: (env.REMINDER_ALLOWLIST || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  };
}

function missingConfig(env, cfg) {
  const missing = [];
  if (!env.RESEND_API_KEY) missing.push('RESEND_API_KEY');
  if (!env.BEEHIIV_API_KEY) missing.push('BEEHIIV_API_KEY');
  if (!env.BEEHIIV_PUBLICATION_ID) missing.push('BEEHIIV_PUBLICATION_ID');
  if (!env.UNSUBSCRIBE_SECRET) missing.push('UNSUBSCRIBE_SECRET');
  if (!cfg.from) missing.push('REMINDER_FROM');
  if (!cfg.unsubscribeBase) missing.push('REMINDER_UNSUBSCRIBE_BASE');
  return missing;
}

/** Called from /claim right after a new code is stored. Never throws. */
export async function queueReminder(env, email, code, expiresAt) {
  try {
    const cfg = config(env);
    if (!cfg.enabled) return false;
    if (cfg.allowlist.length && !cfg.allowlist.includes(email)) return false;
    const key = PREFIX + expiresAt.toISOString() + ':' + (await sha256Hex(email));
    const ttl = Math.max(60, Math.ceil((expiresAt.getTime() - Date.now()) / 1000) + 3600);
    await env.CLAIMS.put(key, JSON.stringify({ email, code, expiresAt: expiresAt.toISOString() }), { expirationTtl: ttl });
    return true;
  } catch (err) {
    console.error('reminder: queue failed', err && err.stack ? err.stack : err);
    return false;
  }
}

export async function runReminders(env, now = new Date()) {
  const cfg = config(env);
  const summary = { due: 0, sent: 0, failed: 0, skipped: {} };
  const skip = (reason) => { summary.skipped[reason] = (summary.skipped[reason] || 0) + 1; };

  if (!cfg.enabled) return { ...summary, disabled: true };
  const missing = missingConfig(env, cfg);
  if (missing.length) {
    console.error('reminder: missing ' + missing.join(', '));
    return { ...summary, misconfigured: missing };
  }

  const horizon = now.getTime() + cfg.leadHours * 3600e3;
  const floor = now.getTime() + cfg.minHours * 3600e3;
  let cursor;

  outer:
  for (let page = 0; page < 10; page++) {
    const list = await env.CLAIMS.list({ prefix: PREFIX, cursor });
    for (const { name } of list.keys) {
      const expiresAt = Date.parse(name.slice(PREFIX.length, name.lastIndexOf(':')));
      if (!(expiresAt <= horizon)) break outer; // sorted: everything after is later still
      if (summary.due >= cfg.maxPerRun) break outer; // each costs up to 3 subrequests
      summary.due++;

      if (expiresAt < floor) { skip('too_late'); await env.CLAIMS.delete(name); continue; }

      const raw = await env.CLAIMS.get(name);
      if (!raw) { skip('gone'); continue; }
      const entry = JSON.parse(raw);

      const verdict = await assess(env, entry);
      if (!verdict.ok) {
        skip(verdict.reason);
        // A Shopify or beehiiv outage is worth another try next hour; anything else is final.
        if (!verdict.retry) await env.CLAIMS.delete(name);
        continue;
      }

      const sent = await send(env, cfg, entry);
      if (sent) { summary.sent++; await env.CLAIMS.delete(name); } else { summary.failed++; }
    }
    if (list.list_complete) break;
    cursor = list.cursor;
  }

  console.log('reminder:', JSON.stringify(summary));
  return summary;
}

async function assess(env, entry) {
  if (await env.CLAIMS.get(OPTOUT_PREFIX + (await sha256Hex(entry.email)))) return { ok: false, reason: 'opted_out' };

  const usage = await shopifyGraphQL(env, USAGE_QUERY, { code: entry.code });
  if (!usage.ok) return { ok: false, reason: 'shopify_error', retry: true };
  const discount = usage.data?.data?.codeDiscountNodeByCode?.codeDiscount;
  if (!discount) return { ok: false, reason: 'code_missing' };
  if (discount.asyncUsageCount > 0) return { ok: false, reason: 'used' };
  if (discount.status && discount.status !== 'ACTIVE') return { ok: false, reason: 'not_active' };

  const status = await beehiivStatus(env, entry.email);
  if (status === null) return { ok: false, reason: 'beehiiv_error', retry: true };
  if (status !== 'active') return { ok: false, reason: 'not_subscribed' };

  return { ok: true };
}

async function beehiivStatus(env, email) {
  const res = await fetch(beehiivUrl(env, email), {
    headers: { Authorization: `Bearer ${env.BEEHIIV_API_KEY}`, Accept: 'application/json' },
  });
  if (res.status === 404) return 'missing';
  if (!res.ok) { console.error('reminder: beehiiv lookup failed', res.status); return null; }
  const data = await res.json();
  return String(data?.data?.status || '').toLowerCase();
}

function beehiivUrl(env, email) {
  return `https://api.beehiiv.com/v2/publications/${env.BEEHIIV_PUBLICATION_ID}/subscriptions/by_email/${encodeURIComponent(email)}`;
}

async function send(env, cfg, entry) {
  const unsubscribeUrl = `${cfg.unsubscribeBase}/unsubscribe?e=${encodeURIComponent(entry.email)}&t=${await unsubscribeToken(env, entry.email)}`;
  const email = buildReminderEmail({
    code: entry.code,
    endsAt: new Date(entry.expiresAt),
    ctaUrl: `${cfg.storefront}/discount/${encodeURIComponent(entry.code)}`,
    unsubscribeUrl,
    percent: cfg.percent,
  });

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      // A retried run must not double-send for the same code.
      'Idempotency-Key': 'reminder-' + entry.code,
    },
    body: JSON.stringify({
      from: cfg.from,
      to: [entry.email],
      reply_to: cfg.replyTo || undefined,
      subject: email.subject,
      html: email.html,
      text: email.text,
      headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    }),
  });
  if (!res.ok) {
    console.error('reminder: resend error', res.status, await res.text());
    return false;
  }
  return true;
}

/* ── unsubscribe ───────────────────────────────────────────── */

export async function unsubscribeToken(env, email) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.UNSUBSCRIBE_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('unsubscribe:' + email));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * GET shows a confirm button (so link scanners that prefetch URLs can't
 * unsubscribe anyone); POST does it — that is also what mail clients send
 * for RFC 8058 one-click unsubscribe.
 */
export async function handleUnsubscribe(request, env) {
  const url = new URL(request.url);
  const email = String(url.searchParams.get('e') || '').trim().toLowerCase();
  const token = String(url.searchParams.get('t') || '');

  if (!env.UNSUBSCRIBE_SECRET || !email || token !== (await unsubscribeToken(env, email))) {
    return page('Link Not Valid', '<p>This unsubscribe link is incomplete. Reply to any of our emails and we will take you off the list by hand.</p>', 400);
  }

  if (request.method === 'GET') {
    return page('Unsubscribe', `<p>Stop all emails from Fola Adeleke&reg; to <strong>${esc(email)}</strong>?</p>
      <form method="post" action="${esc(url.pathname + url.search)}"><button type="submit">Unsubscribe</button></form>`);
  }

  await env.CLAIMS.put(OPTOUT_PREFIX + (await sha256Hex(email)), '1', { expirationTtl: OPTOUT_TTL });

  let beehiivOk = false;
  if (env.BEEHIIV_API_KEY && env.BEEHIIV_PUBLICATION_ID) {
    const res = await fetch(beehiivUrl(env, email), {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${env.BEEHIIV_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ unsubscribe: true }),
    });
    beehiivOk = res.ok || res.status === 404;
    if (!res.ok && res.status !== 404) console.error('unsubscribe: beehiiv update failed', res.status, await res.text());
  }

  if (!beehiivOk) {
    return page('Partly Done', '<p>You will get no more reminders, but we could not reach the newsletter list just now. Use the unsubscribe link in any newsletter, or reply to this email, and we will finish it.</p>', 502);
  }
  return page('Unsubscribed', `<p><strong>${esc(email)}</strong> will get no more emails from us.</p>`);
}

function page(title, body, status = 200) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} — Fola Adeleke®</title>
<style>
  body{margin:0;background:#faf9f7;color:#111;font:16px/1.65 'Courier New',Courier,monospace}
  main{max-width:480px;margin:12vh auto;padding:40px 32px;background:#fff;border:1px solid #e4e4e4}
  .brand{font-size:13px;letter-spacing:.26em;text-transform:uppercase;border-bottom:1px solid #111;padding-bottom:16px;margin:0 0 32px}
  h1{font-size:22px;letter-spacing:.16em;text-transform:uppercase;font-weight:normal;margin:0 0 16px}
  button{margin-top:16px;background:#000;color:#fff;border:1px solid #000;border-radius:0;padding:14px 32px;font:13px 'Courier New',Courier,monospace;letter-spacing:.18em;text-transform:uppercase;cursor:pointer}
  a{color:#111}
</style></head><body><main>
<p class="brand"><a href="https://folaadeleke.com" style="text-decoration:none">Fola Adeleke&reg;</a></p>
<h1>${esc(title)}</h1>${body}
</main></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
