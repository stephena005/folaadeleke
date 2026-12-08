// Welcome-code expiry reminder: stubs KV, Shopify, beehiiv and Resend. `npm test`.
import worker, { HOURLY_CRON } from '../src/index.js';
import { runReminders, queueReminder, unsubscribeToken, REMINDER_CRON } from '../src/reminder.js';
import { buildReminderEmail } from '../src/reminder-email.js';

const NOW = new Date('2026-12-06T12:37:00Z');
const inH = (n) => new Date(NOW.getTime() + n * 3600e3);

const store = new Map();
const KV = {
  async get(k) { return store.has(k) ? store.get(k) : null; },
  async put(k, v) { store.set(k, v); },
  async delete(k) { store.delete(k); },
  async list({ prefix }) {
    const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name }));
    return { keys, list_complete: true };
  },
};
const queued = () => [...store.keys()].filter((k) => k.startsWith('remind:'));

let usage = {};          // code -> asyncUsageCount
let beehiiv = {};        // email -> status | 404
let shopifyDown = false;
let resendStatus = 200;
let calls;
const reset = () => { calls = { email: [], patch: [], create: 0 }; };
reset();

globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.startsWith('https://api.resend.com/')) {
    calls.email.push({ body: JSON.parse(init.body), headers: init.headers });
    return new Response('{}', { status: resendStatus });
  }
  if (url.startsWith('https://api.beehiiv.com/')) {
    const email = decodeURIComponent(url.split('/by_email/')[1]);
    if (init.method === 'PATCH') { calls.patch.push({ email, body: JSON.parse(init.body) }); return new Response('{}', { status: 200 }); }
    const st = beehiiv[email];
    if (st === undefined || st === 404) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify({ data: { status: st } }), { status: 200 });
  }
  const body = JSON.parse(init.body);
  if (body.query.includes('codeDiscountNodeByCode')) {
    if (shopifyDown) return new Response('down', { status: 503 });
    const n = usage[body.variables.code];
    const node = n === undefined ? null : { id: 'x', codeDiscount: { asyncUsageCount: n, status: 'ACTIVE' } };
    return new Response(JSON.stringify({ data: { codeDiscountNodeByCode: node } }), { status: 200 });
  }
  if (body.query.includes('discountCodeBasicCreate')) {
    calls.create++;
    return new Response(JSON.stringify({ data: { discountCodeBasicCreate: { codeDiscountNode: { id: 'gid://x/1' }, userErrors: [] } } }), { status: 200 });
  }
  throw new Error('unexpected request ' + url);
};

const env = {
  CLAIMS: KV, SHOPIFY_SHOP: 'x.myshopify.com', SHOPIFY_ADMIN_TOKEN: 't', CLAIM_SECRET: 's3cret',
  DISCOUNT_HOURS: '24', DISCOUNT_PERCENTAGE: '25',
  REMINDER_ENABLED: 'true', RESEND_API_KEY: 're_test', BEEHIIV_API_KEY: 'bh', BEEHIIV_PUBLICATION_ID: 'pub_1',
  UNSUBSCRIBE_SECRET: 'unsub-secret', REMINDER_FROM: 'Fola Adeleke <hello@send.folaadeleke.com>',
  REMINDER_UNSUBSCRIBE_BASE: 'https://w.example',
};

let fail = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (cond ? '' : '  ' + extra)); if (!cond) fail++; };
const q = (email, code, hours, e = env) => queueReminder(e, email, code, inH(hours));

// ── guards ───────────────────────────────────────────────────────
check('queues nothing when disabled', !(await q('a@x.com', 'C0', 3, { ...env, REMINDER_ENABLED: 'false' })) && queued().length === 0);
let s = await runReminders({ ...env, REMINDER_ENABLED: undefined }, NOW);
check('run disabled unless REMINDER_ENABLED=true', s.disabled);
s = await runReminders({ ...env, BEEHIIV_API_KEY: undefined, UNSUBSCRIBE_SECRET: undefined }, NOW);
check('refuses to run without beehiiv and unsubscribe secret', s.misconfigured?.includes('BEEHIIV_API_KEY') && s.misconfigured.includes('UNSUBSCRIBE_SECRET'));
check('allowlist limits queuing', !(await q('z@x.com', 'CZ', 3, { ...env, REMINDER_ALLOWLIST: 'only@x.com' })) && queued().length === 0);

// ── claim queues a reminder ──────────────────────────────────────
const res = await worker.fetch(new Request('https://w/claim', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.9.9.9' },
  body: JSON.stringify({ email: 'New@X.com', c: 's3cret' }),
}), { ...env, BEEHIIV_API_KEY: undefined }, { waitUntil() {} });
const claimed = await res.json();
const entry = JSON.parse(store.get(queued()[0]) || '{}');
check('claim queues a reminder for the new code', claimed.status === 'ok' && entry.code === claimed.code && entry.email === 'new@x.com', JSON.stringify(entry));
store.clear();

// ── the run ──────────────────────────────────────────────────────
await q('due@x.com', 'DUE', 5);            // due, unused, subscribed  -> send
await q('used@x.com', 'USED', 4);          // already used             -> drop
await q('gone@x.com', 'GONE', 3);          // unsubscribed from beehiiv -> drop
await q('late@x.com', 'LATE', 0.5);        // under an hour left       -> drop
await q('early@x.com', 'EARLY', 20);       // not due yet              -> keep
await new Promise((r) => setTimeout(r, 0));
usage = { DUE: 0, USED: 1, GONE: 0, LATE: 0, EARLY: 0 };
beehiiv = { 'due@x.com': 'active', 'used@x.com': 'active', 'gone@x.com': 'unsubscribed', 'early@x.com': 'active' };

s = await runReminders(env, NOW);
check('sends only to the due, unused, subscribed code', calls.email.length === 1 && calls.email[0].body.to[0] === 'due@x.com', JSON.stringify(s));
check('skips used, unsubscribed and too-late', s.skipped.used === 1 && s.skipped.not_subscribed === 1 && s.skipped.too_late === 1, JSON.stringify(s.skipped));
check('leaves codes that are not due yet queued', queued().length === 1 && queued()[0].includes(inH(20).toISOString()), queued().join());
const sent = calls.email[0];
check('idempotency key per code', sent.headers['Idempotency-Key'] === 'reminder-DUE');
check('one-click unsubscribe headers', sent.body.headers['List-Unsubscribe'].includes('/unsubscribe?e=due%40x.com&t=') && sent.body.headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click');
check('email carries code, deadline and storefront link', sent.body.html.includes('DUE') && sent.body.text.includes('https://shop.folaadeleke.com/discount/DUE') && /UK time/.test(sent.body.text));

reset();
s = await runReminders(env, NOW);
check('a second run sends nothing (one reminder per code)', calls.email.length === 0 && s.due === 0, JSON.stringify(s));

// ── outages retry, send failures retry ───────────────────────────
store.clear(); reset();
await q('retry@x.com', 'RETRY', 3);
usage = { RETRY: 0 }; beehiiv = { 'retry@x.com': 'active' };
shopifyDown = true;
s = await runReminders(env, NOW);
check('Shopify outage keeps the reminder for next hour', s.skipped.shopify_error === 1 && queued().length === 1);
shopifyDown = false; resendStatus = 500;
s = await runReminders(env, NOW);
check('Resend failure keeps the reminder for next hour', s.failed === 1 && queued().length === 1);
resendStatus = 200;
s = await runReminders(env, NOW);
check('then sends', s.sent === 1 && queued().length === 0);

// ── unsubscribe ──────────────────────────────────────────────────
reset();
const t = await unsubscribeToken(env, 'due@x.com');
let r = await worker.fetch(new Request(`https://w/unsubscribe?e=due%40x.com&t=${t}`), env, {});
check('GET only shows a confirm button', r.status === 200 && (await r.text()).includes('<form method="post"') && calls.patch.length === 0);
r = await worker.fetch(new Request(`https://w/unsubscribe?e=due%40x.com&t=bad`, { method: 'POST' }), env, {});
check('bad token is refused', r.status === 400 && calls.patch.length === 0);
r = await worker.fetch(new Request(`https://w/unsubscribe?e=due%40x.com&t=${t}`, { method: 'POST', body: 'List-Unsubscribe=One-Click' }), env, {});
check('POST unsubscribes in beehiiv', r.status === 200 && calls.patch[0]?.email === 'due@x.com' && calls.patch[0].body.unsubscribe === true);

store.clear(); reset();
await q('due@x.com', 'AGAIN', 3); await null;
await worker.fetch(new Request(`https://w/unsubscribe?e=due%40x.com&t=${t}`, { method: 'POST' }), env, {});
usage = { AGAIN: 0 }; beehiiv = { 'due@x.com': 'active' }; // beehiiv not caught up yet
s = await runReminders(env, NOW);
check('local opt-out wins even if beehiiv still says active', calls.email.length === 0 && s.skipped.opted_out === 1);

// ── cron routing + health ────────────────────────────────────────
// The live trigger is one "7,37 * * * *" cron, routed by scheduled minute.
store.clear();
await worker.scheduled({ cron: HOURLY_CRON, scheduledTime: Date.UTC(2026, 11, 8, 9, 37) }, env, { waitUntil: (p) => p });
await new Promise((r) => setTimeout(r, 0));
check('the :37 firing of the shared trigger runs the reminder', !!(await env.CLAIMS.get('meta:last-reminder')));
store.clear();
await worker.scheduled({ cron: REMINDER_CRON }, env, { waitUntil: (p) => p });
await new Promise((r) => setTimeout(r, 0));
const health = await (await worker.fetch(new Request('https://w/health'), env, {})).json();
check('health reports the last reminder run', health.lastReminder && 'sent' in health.lastReminder, JSON.stringify(health));

const e = buildReminderEmail({ code: 'FA-WELCOME-ABC', endsAt: new Date('2026-12-06T18:07:00Z'), ctaUrl: 'https://s/discount/FA-WELCOME-ABC', unsubscribeUrl: 'https://w/unsubscribe', percent: 25 });
check('subject states the UK deadline', e.subject === 'Your 25% off ends at 18:07', e.subject);

console.log(fail ? `\n${fail} failing` : '\nall reminder checks pass');
process.exit(fail ? 1 : 0);
