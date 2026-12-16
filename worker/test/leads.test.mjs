// Instagram sign-up form leads → beehiiv: stubs KV, the Graph API and beehiiv. `npm test`.
import worker, { HOURLY_CRON } from '../src/index.js';
import { runLeads, leadEmail, LEADS_CRON } from '../src/meta-leads.js';

const store = new Map();
const KV = {
  async get(k) { return store.has(k) ? store.get(k) : null; },
  async put(k, v) { store.set(k, v); },
  async delete(k) { store.delete(k); },
};

const T = (iso) => iso.replace('Z', '+0000');
let forms;      // form id -> leads
let graphDown;
let createStatus;
let tagStatus;
let calls;
const reset = () => { calls = { graph: [], create: [], tag: [] }; graphDown = false; createStatus = 200; tagStatus = 200; };

globalThis.fetch = async (url, init = {}) => {
  url = new URL(String(url));
  if (url.hostname === 'graph.facebook.com') {
    calls.graph.push(url.pathname);
    if (graphDown) return new Response('{"error":{}}', { status: 500 });
    if (url.pathname.endsWith('/leadgen_forms')) {
      return Response.json({ data: Object.keys(forms).map((id) => ({ id, status: 'ACTIVE' })) });
    }
    const formId = url.pathname.split('/')[2];
    const after = JSON.parse(url.searchParams.get('filtering'))[0].value;
    const data = (forms[formId] || []).filter((l) => Date.parse(l.created_time) / 1000 > after);
    return Response.json({ data });
  }
  if (url.hostname === 'api.beehiiv.com') {
    const body = JSON.parse(init.body);
    if (url.pathname.endsWith('/tags')) {
      calls.tag.push({ id: url.pathname.split('/')[5], body });
      return new Response('{}', { status: tagStatus });
    }
    calls.create.push(body);
    if (createStatus !== 200) return new Response('nope', { status: createStatus });
    return Response.json({ data: { id: 'sub_' + body.email } });
  }
  throw new Error('unexpected request ' + url);
};

const env = {
  CLAIMS: KV, LEADS_ENABLED: 'true', META_PAGE_ID: 'page1', META_PAGE_TOKEN: 'tok',
  BEEHIIV_API_KEY: 'bh', BEEHIIV_PUBLICATION_ID: 'pub_1', LEADS_SINCE: '2026-12-15T17:00:00Z',
};
const lead = (id, iso, email, platform = 'ig') => ({
  id, created_time: T(iso), platform, field_data: [{ name: 'email', values: [email] }, { name: 'full_name', values: ['X'] }],
});

let failures = 0;
const check = (name, cond, detail) => {
  if (cond) console.log('ok  ', name);
  else { failures++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); }
};

// 1. Disabled by default.
reset();
check('off unless LEADS_ENABLED', (await runLeads({ ...env, LEADS_ENABLED: undefined })).skipped === 'disabled');
check('missing token reported', (await runLeads({ ...env, META_PAGE_TOKEN: '' })).missing?.includes('META_PAGE_TOKEN'));

// 2. First run reads from LEADS_SINCE, adds and tags each lead, skips older ones.
reset();
forms = {
  f1: [lead('L0', '2026-12-14T10:00:00Z', 'old@example.com'), lead('L1', '2026-12-16T09:00:00Z', 'A@Example.com ')],
  f2: [lead('L2', '2026-12-16T08:00:00Z', 'b@example.com', 'fb')],
};
let s = await runLeads(env, new Date('2026-12-16T10:00:00Z'));
check('two new leads added', s.added === 2 && s.found === 2, s);
check('older lead ignored', !calls.create.some((c) => c.email === 'old@example.com'));
check('email normalised', calls.create.some((c) => c.email === 'a@example.com'));
check('no beehiiv welcome, reactivates', calls.create.every((c) => c.send_welcome_email === false && c.reactivate_existing === true));
check('utm source by platform', calls.create.find((c) => c.email === 'b@example.com').utm_source === 'facebook'
  && calls.create.find((c) => c.email === 'a@example.com').utm_source === 'instagram');
check('each tagged instagram', calls.tag.length === 2 && calls.tag.every((t) => t.body.tags[0] === 'instagram'), calls.tag);
check('processed oldest first', calls.create[0].email === 'b@example.com');
check('since advanced to newest', store.get('meta:leads-since') === String(Date.parse('2026-12-16T09:00:00Z') / 1000));

// 3. Re-run: nothing re-sent (overlap window re-reads them, lead:<id> skips).
reset();
s = await runLeads(env, new Date('2026-12-16T10:30:00Z'));
check('no repeats', calls.create.length === 0 && s.duplicate === 1, s);

// 4. beehiiv failure: since does not pass the failed lead; it is retried and succeeds.
reset();
forms.f1.push(lead('L3', '2026-12-16T11:00:00Z', 'c@example.com'));
forms.f1.push(lead('L4', '2026-12-16T11:05:00Z', 'd@example.com'));
createStatus = 503;
const before = store.get('meta:leads-since');
s = await runLeads(env, new Date('2026-12-16T11:30:00Z'));
check('failure counted', s.failed === 2 && s.added === 0, s);
check('since held on failure', store.get('meta:leads-since') === before);
reset();
s = await runLeads(env, new Date('2026-12-16T12:00:00Z'));
check('retried next run', s.added === 2, s);

// 5. Tag failure is a failure too (else no welcome would ever go).
reset();
forms.f1.push(lead('L5', '2026-12-16T13:00:00Z', 'e@example.com'));
tagStatus = 500;
s = await runLeads(env, new Date('2026-12-16T13:30:00Z'));
check('tag failure retried', s.failed === 1 && !store.has('lead:L5'), s);
reset();
s = await runLeads(env, new Date('2026-12-16T14:00:00Z'));
check('tag retry succeeds', s.added === 1 && store.get('lead:L5') === 'added', s);

// 6. A lead with no usable email is recorded, not retried forever.
reset();
forms.f1.push({ id: 'L6', created_time: T('2026-12-16T15:00:00Z'), field_data: [{ name: 'email', values: ['<test lead: dummy data for email>'] }] });
s = await runLeads(env, new Date('2026-12-16T15:30:00Z'));
check('invalid email skipped', s.invalid === 1 && calls.create.length === 0 && store.get('lead:L6') === 'invalid', s);

// 7. Graph outage: nothing moves.
reset();
graphDown = true;
const held = store.get('meta:leads-since');
s = await runLeads(env, new Date('2026-12-16T16:00:00Z'));
check('graph error reported, since held', !!s.error && store.get('meta:leads-since') === held, s);

// 8. Per-run cap: the rest wait for the next run.
reset();
for (let i = 0; i < 4; i++) forms.f2.push(lead('C' + i, `2026-12-16T17:0${i}:00Z`, `cap${i}@example.com`));
s = await runLeads({ ...env, LEADS_MAX_PER_RUN: '3' }, new Date('2026-12-16T17:30:00Z'));
check('cap respected', s.added === 3, s);
reset();
s = await runLeads({ ...env, LEADS_MAX_PER_RUN: '3' }, new Date('2026-12-16T18:00:00Z'));
check('remainder next run', s.added === 1 && calls.create[0].email === 'cap3@example.com', s);

// 9. Explicit form ids skip the form listing.
reset();
await runLeads({ ...env, META_FORM_IDS: 'f2' }, new Date('2026-12-16T18:30:00Z'));
check('META_FORM_IDS used', !calls.graph.some((p) => p.endsWith('/leadgen_forms')) && calls.graph.every((p) => p.includes('/f2/')), calls.graph);

// 10. Field name variants.
check('E-mail field read', leadEmail({ field_data: [{ name: 'E-mail', values: ['x@y.co'] }] }) === 'x@y.co');

// 11. Cron routing: :22 and :52 run leads and record /health.
reset();
store.delete('meta:last-leads');
await worker.scheduled({ cron: HOURLY_CRON, scheduledTime: Date.UTC(2026, 11, 16, 19, 22) }, env, { waitUntil: (p) => p });
await new Promise((r) => setTimeout(r, 0));
check(':22 routes to leads', store.has('meta:last-leads'));
store.delete('meta:last-leads');
await worker.scheduled({ cron: LEADS_CRON }, env, { waitUntil: (p) => p });
await new Promise((r) => setTimeout(r, 0));
check('LEADS_CRON runs leads', store.has('meta:last-leads'));
const health = await (await worker.fetch(new Request('https://w/health'), env, {})).json();
check('/health shows lastLeads', !!health.lastLeads, health);

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall leads tests passed');
