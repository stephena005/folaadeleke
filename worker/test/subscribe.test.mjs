// Stubs KV and beehiiv for POST /subscribe. Run with `npm test`.
import worker from '../src/index.js';
import { normalisePhone } from '../src/subscribe.js';

const store = new Map();
const KV = { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); } };

let existing = null;   // what beehiiv already holds
let createStatus = 201;
let calls = [];
globalThis.fetch = async (url, init = {}) => {
  const method = init.method || 'GET';
  calls.push({ method, url: String(url), body: init.body ? JSON.parse(init.body) : null });
  if (method === 'GET') return existing ? new Response(JSON.stringify({ data: existing })) : new Response('{}', { status: 404 });
  if (String(url).endsWith('/subscriptions')) return new Response(JSON.stringify({ data: { id: 'sub_1' } }), { status: createStatus });
  return new Response('{}');
};

const ORIGIN = 'https://folaadeleke.com';
const env = { CLAIMS: KV, BEEHIIV_API_KEY: 'k', BEEHIIV_PUBLICATION_ID: 'pub_1' };
const form = { first_name: 'Test', last_name: 'Person', email: 'Test@Example.com ', phone: '07700 900123', sms_consent: true };
const send = async (body, { ip = '1.1.1.1', from = ORIGIN } = {}) => {
  calls = [];
  const r = await worker.fetch(new Request('https://w/subscribe', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: from, 'CF-Connecting-IP': ip }, body: JSON.stringify(body),
  }), env, { waitUntil() {} });
  return [r.status, await r.json()];
};
let fail = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (cond ? '' : '  ' + extra)); if (!cond) fail++; };
const field = (fields, name) => fields.find((f) => f.name === name)?.value;

check('UK number gets +44', normalisePhone('07700 900123') === '+447700900123');
check('(0) and 00 handled', normalisePhone('0044 (0)7700 900123') === '+447700900123');
check('blank is allowed, junk is not', normalisePhone('') === '' && normalisePhone('call me') === null && normalisePhone('123') === null);

let [s] = await send(form);
const create = calls.find((c) => c.method === 'POST' && c.url.endsWith('/subscriptions'));
check('new address is created', s === 200 && create.body.email === 'test@example.com', JSON.stringify(calls));
check('name, phone and consent sent', field(create.body.custom_fields, 'First Name') === 'Test' && field(create.body.custom_fields, 'Phone') === '+447700900123' && /sms-v1$/.test(field(create.body.custom_fields, 'SMS Consent')));
check('tagged website', calls.some((c) => c.url.endsWith('/sub_1/tags') && c.body.tags[0] === 'website'));

await send({ ...form, sms_consent: false });
check('no tick, no consent record', field(calls[1].body.custom_fields, 'SMS Consent') === undefined);
await send({ ...form, phone: '' });
check('no phone, no consent record', field(calls[1].body.custom_fields, 'Phone') === undefined && field(calls[1].body.custom_fields, 'SMS Consent') === undefined);

existing = { id: 'sub_9', status: 'active', custom_fields: [{ name: 'First Name', value: 'Real' }, { name: 'Phone', value: '+447700900999' }] };
[s] = await send(form);
const put = calls.find((c) => c.method === 'PUT');
check('existing subscriber: only empty fields filled', s === 200 && put.body.custom_fields.map((f) => f.name).join() === 'Last Name', JSON.stringify(put));
check('existing subscriber: not recreated', !calls.some((c) => c.method === 'POST'));
existing = null;

[s] = await send(form, { from: 'https://evil.example' });
check('other origins refused', s === 403 && calls.length === 0);
[s] = await send({ ...form, website: 'x' });
check('honeypot sends nothing', s === 200 && calls.length === 0);
[s] = await send({ ...form, first_name: ' ' });
check('name required', s === 400 && calls.length === 0);
[s] = await send({ ...form, email: 'nope' });
check('bad email refused', s === 400 && calls.length === 0);
createStatus = 500;
[s] = await send(form, { ip: '2.2.2.2' });
check('beehiiv failure is reported', s === 502);
createStatus = 201;
for (let i = 0; i < 8; i++) await send(form, { ip: '3.3.3.3' });
[s] = await send(form, { ip: '3.3.3.3' });
check('rate limited after 8', s === 429);

process.exit(fail ? 1 : 0);
