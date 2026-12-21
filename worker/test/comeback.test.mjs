// Abandoned checkout offer: stubs KV, Shopify and Resend. `npm test`.
import worker, { HOURLY_CRON } from '../src/index.js';
import { runComeback, assessCheckout, buildCtaUrl, config, COMEBACK_CRON } from '../src/comeback.js';
import { formatDeadline } from '../src/comeback-email.js';

const PRINTS = 'gid://shopify/Collection/693260288383';
const NOW = new Date('2026-12-04T12:07:00Z');
const h = (n) => new Date(NOW.getTime() - n * 3600e3).toISOString();

const store = new Map();
const KV = {
  async get(k) { return store.has(k) ? store.get(k) : null; },
  async put(k, v) { store.set(k, v); },
};

const checkout = (id, o = {}) => ({
  id: `gid://shopify/AbandonedCheckout/${id}`,
  updatedAt: h(25),
  completedAt: null,
  abandonedCheckoutUrl: `https://shop.folaadeleke.com/123/checkouts/ac/tok${id}/recover?key=k${id}`,
  customer: {
    id: `gid://shopify/Customer/${id}`,
    firstName: 'Ada',
    lastOrder: null,
    defaultEmailAddress: { emailAddress: `c${id}@example.com`, marketingState: 'SUBSCRIBED', marketingUnsubscribeUrl: `https://shop.folaadeleke.com/unsub/${id}` },
  },
  lineItems: { nodes: [{ title: 'Throne', image: { url: 'https://cdn.shopify.com/throne.jpg?v=1' }, product: { id: 'p1', title: 'Throne', inCollection: true } }] },
  ...o,
});

let checkouts = [];
let calls;
let resendStatus = 200;
const reset = () => { calls = { query: [], create: [], del: [], email: [] }; };
reset();

globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  if (String(url).startsWith('https://api.resend.com/')) {
    calls.email.push({ body, headers: init.headers });
    return new Response(JSON.stringify({ id: 'em_1' }), { status: resendStatus });
  }
  if (body.query.includes('abandonedCheckouts')) {
    calls.query.push(body.variables);
    return new Response(JSON.stringify({ data: { abandonedCheckouts: { pageInfo: { hasNextPage: false }, nodes: checkouts } } }), { status: 200 });
  }
  if (body.query.includes('discountCodeBasicCreate')) {
    calls.create.push(body.variables.discount);
    return new Response(JSON.stringify({ data: { discountCodeBasicCreate: { codeDiscountNode: { id: 'gid://shopify/DiscountCodeNode/' + calls.create.length }, userErrors: [] } } }), { status: 200 });
  }
  if (body.query.includes('discountCodeDelete')) {
    calls.del.push(body.variables.id);
    return new Response(JSON.stringify({ data: { discountCodeDelete: { deletedCodeDiscountId: body.variables.id, userErrors: [] } } }), { status: 200 });
  }
  if (body.query.includes('codeDiscountNodes')) {
    return new Response(JSON.stringify({ data: { codeDiscountNodes: { pageInfo: { hasNextPage: false }, nodes: [
      { id: 'w', codeDiscount: { title: 'Subscriber welcome — FA-WELCOME-AAA' } },
      { id: 'b', codeDiscount: { title: 'Abandoned checkout — FA-BACK-BBB' } },
      { id: 'x', codeDiscount: { title: 'PUZZLE0926' } },
    ] } } }), { status: 200 });
  }
  throw new Error('unexpected request ' + url);
};

const baseEnv = {
  CLAIMS: KV, SHOPIFY_SHOP: 'x.myshopify.com', SHOPIFY_ADMIN_TOKEN: 't',
  COMEBACK_ENABLED: 'true', RESEND_API_KEY: 're_test', COMEBACK_FROM: 'Fola Adeleke <hello@folaadeleke.com>',
  PRINTS_COLLECTION_ID: PRINTS,
};

let fail = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (cond ? '' : '  ' + extra)); if (!cond) fail++; };

// ── off by default ───────────────────────────────────────────────
let s = await runComeback({ ...baseEnv, COMEBACK_ENABLED: undefined }, NOW);
check('disabled unless COMEBACK_ENABLED=true', s.disabled && calls.query.length === 0);
s = await runComeback({ ...baseEnv, RESEND_API_KEY: undefined }, NOW);
check('refuses to run half-configured', s.misconfigured && calls.query.length === 0);

// ── eligibility ──────────────────────────────────────────────────
checkouts = [
  checkout(1),                                                                                  // eligible
  checkout(2, { customer: { ...checkout(2).customer, lastOrder: { createdAt: h(2) } } }),        // ordered since
  checkout(3, { customer: { ...checkout(3).customer, defaultEmailAddress: { ...checkout(3).customer.defaultEmailAddress, marketingState: 'NOT_SUBSCRIBED' } } }),
  checkout(4, { lineItems: { nodes: [{ title: 'Mama Comfort', product: { id: 'p9', title: 'Mama Comfort', inCollection: false } }] } }),
  checkout(5, { completedAt: h(1) }),
  checkout(6, { customer: null }),
  checkout(7, { customer: { ...checkout(1).customer } }),                                        // same address as #1
  checkout(8, { customer: { ...checkout(8).customer, lastOrder: { createdAt: h(400) } } }),      // older order: still eligible
];
s = await runComeback(baseEnv, NOW);
check('sends to the two eligible checkouts', s.sent === 2 && calls.email.length === 2, JSON.stringify(s));
check('skip reasons recorded', s.skipped.ordered_since === 1 && s.skipped.no_consent === 1 && s.skipped.no_prints === 1
  && s.skipped.completed === 1 && s.skipped.no_email === 1 && s.skipped.already_offered === 1, JSON.stringify(s.skipped));

const q = calls.query[0];
check('queries the 24h window with 6h lookback', q.q.includes(`updated_at:<='${h(24)}'`) && q.q.includes(`updated_at:>='${h(30)}'`) && q.q.includes('not_recovered'), q.q);
check('prints collection passed for inCollection', q.prints === PRINTS);

// ── the discount ────────────────────────────────────────────────
const d = calls.create[0];
check('10% off', d.customerGets.value.percentage === 0.1, JSON.stringify(d.customerGets));
check('prints collection only', JSON.stringify(d.customerGets.items) === JSON.stringify({ collections: { add: [PRINTS] } }));
check('combines with nothing', d.combinesWith.orderDiscounts === false && d.combinesWith.productDiscounts === false && d.combinesWith.shippingDiscounts === false);
check('locked to the customer', JSON.stringify(d.context) === JSON.stringify({ customers: { add: ['gid://shopify/Customer/1'] } }));
check('single use', d.usageLimit === 1 && d.appliesOncePerCustomer === true);
check('valid 48h', Date.parse(d.endsAt) - Date.parse(d.startsAt) === 48 * 3600e3);
check('code prefix', /^FA-BACK-[A-Z2-9]{8}$/.test(d.code), d.code);

// ── the email ───────────────────────────────────────────────────
const e = calls.email[0];
check('sent to the customer', e.body.to[0] === 'c1@example.com');
check('email carries the code', e.body.html.includes(d.code) && e.body.text.includes(d.code));
const cta = `https://shop.folaadeleke.com/discount/${d.code}?redirect=${encodeURIComponent('/123/checkouts/ac/tok1/recover?key=k1')}`;
check('CTA applies the code then reopens the checkout', e.body.html.includes(cta.replace(/&/g, '&amp;')) && e.body.text.includes(cta), cta);
check('states the real deadline', e.body.html.includes('12:07 on Sunday 6 December'), e.body.text);
check('unsubscribe link + header', e.body.html.includes('https://shop.folaadeleke.com/unsub/1') && e.body.headers['List-Unsubscribe'] === '<https://shop.folaadeleke.com/unsub/1>');
check('idempotency key per checkout', e.headers['Idempotency-Key'] === 'comeback-1');
check('hero image resized from CDN', e.body.html.includes('https://cdn.shopify.com/throne.jpg?v=1&amp;width=1120'));
check('subject', e.body.subject === 'Still yours: 10% off your prints until Sunday', e.body.subject);

// ── once per address, ever ──────────────────────────────────────
reset();
s = await runComeback(baseEnv, NOW);
check('re-run sends nothing new', s.sent === 0 && calls.create.length === 0, JSON.stringify(s));

// ── send failure: no orphaned code, retried next run ────────────
store.clear(); reset(); resendStatus = 500;
checkouts = [checkout(11)];
s = await runComeback(baseEnv, NOW);
check('failed send deletes the code', s.failed === 1 && calls.del.length === 1 && calls.del[0] === 'gid://shopify/DiscountCodeNode/1', JSON.stringify(calls.del));
check('failed send not remembered', ![...store.keys()].some((k) => k.startsWith('comeback:')));
resendStatus = 200; reset();
s = await runComeback(baseEnv, NOW);
check('retried on the next run', s.sent === 1);

// ── allowlist + cap ─────────────────────────────────────────────
store.clear(); reset();
checkouts = [checkout(21), checkout(22), checkout(23)];
s = await runComeback({ ...baseEnv, COMEBACK_ALLOWLIST: 'C22@example.com' }, NOW);
check('allowlist restricts sends', s.sent === 1 && calls.email[0].body.to[0] === 'c22@example.com' && s.skipped.not_allowlisted === 2, JSON.stringify(s));
store.clear(); reset();
s = await runComeback({ ...baseEnv, COMEBACK_MAX_PER_RUN: '2' }, NOW);
check('per-run cap', s.sent === 2);

// ── a failing Shopify query says why ────────────────────────────
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => JSON.parse(init.body).query?.includes('abandonedCheckouts')
  ? new Response(JSON.stringify({ errors: [{ message: 'Access denied for abandonedCheckouts field.' }] }), { status: 200 })
  : realFetch(url, init);
s = await runComeback(baseEnv, NOW);
check('query failure recorded with reason', s.failed === 1 && /Access denied for abandonedCheckouts/.test(s.lastError), JSON.stringify(s));
globalThis.fetch = realFetch;

// ── helpers ─────────────────────────────────────────────────────
check('CTA falls back to cart', buildCtaUrl('https://shop.folaadeleke.com', 'FA-BACK-X', 'not a url') === 'https://shop.folaadeleke.com/discount/FA-BACK-X?redirect=%2Fcart');
check('deadline in BST in summer', formatDeadline(new Date('2026-07-01T12:00:00Z')) === '13:00 on Wednesday 1 July', formatDeadline(new Date('2026-07-01T12:00:00Z')));
check('consent can be switched off', assessCheckout(checkout(3, { customer: { ...checkout(3).customer, defaultEmailAddress: { ...checkout(3).customer.defaultEmailAddress, marketingState: 'NOT_SUBSCRIBED' } } }), config({ ...baseEnv, COMEBACK_REQUIRE_CONSENT: 'false' })).ok);

// ── wiring through the Worker ───────────────────────────────────
store.clear(); reset(); checkouts = [checkout(31)];
await worker.scheduled({ cron: COMEBACK_CRON }, baseEnv, { waitUntil: (p) => p });
await new Promise((r) => setTimeout(r, 50));
check('hourly cron runs the offer, not the sweep', calls.email.length === 1 && calls.del.length === 0);
const health = await (await worker.fetch(new Request('https://w/health'), baseEnv, {})).json();
check('health reports the last run', health.lastComeback?.sent === 1, JSON.stringify(health));

store.clear(); reset(); checkouts = [checkout(31)];
await worker.scheduled({ cron: HOURLY_CRON, scheduledTime: Date.UTC(2026, 11, 8, 9, 7) }, baseEnv, { waitUntil: (p) => p });
await new Promise((r) => setTimeout(r, 50));
check('the :07 firing of the shared trigger runs the offer', calls.email.length === 1 && !(await baseEnv.CLAIMS.get('meta:last-reminder')));

reset();
await worker.scheduled({ cron: '15 2 * * *' }, baseEnv, { waitUntil: (p) => p });
await new Promise((r) => setTimeout(r, 50));
check('nightly sweep also clears FA-BACK codes', JSON.stringify(calls.del) === JSON.stringify(['w', 'b']), JSON.stringify(calls.del));

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
process.exit(fail ? 1 : 0);
