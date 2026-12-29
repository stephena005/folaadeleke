// Stubs KV and Resend for POST /certificates. Run with `npm test`.
import worker from '../src/index.js';
import { indexKey } from '../src/certificates.js';

const store = new Map();
const KV = { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); } };

let sent = [];
let resendStatus = 200;
globalThis.fetch = async (url, init) => {
  sent.push(JSON.parse(init.body));
  return new Response('{}', { status: resendStatus });
};

const ORIGIN = 'https://folaadeleke.com';
const env = { CLAIMS: KV, RESEND_API_KEY: 'k' };
store.set(await indexKey('buyer@example.com'), JSON.stringify({ items: [{ token: 'aaaaaaaaaaaa', title: 'Test <Work>', edition: '1 of 15' }] }));

const send = async (body, { ip = '1.1.1.1', from = ORIGIN, e = env } = {}) => {
  const waiting = [];
  const r = await worker.fetch(new Request('https://w/certificates', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: from, 'CF-Connecting-IP': ip }, body: JSON.stringify(body),
  }), e, { waitUntil(p) { waiting.push(p); } });
  await Promise.all(waiting);
  return [r.status, await r.json()];
};
let fail = 0;
const check = (name, cond) => { console.log((cond ? 'PASS  ' : 'FAIL  ') + name); if (!cond) fail++; };

resendStatus = 500;
const err = console.error; console.error = () => {};
let [s, b] = await send({ email: 'buyer@example.com' });
console.error = err;
check('a refused send still answers ok', s === 200 && b.status === 'ok');

resendStatus = 200; sent = [];
[s, b] = await send({ email: ' Buyer@Example.com ' });
check('a buyer is emailed, after a failed try too', sent.length === 1 && sent[0].to[0] === 'buyer@example.com');
check('the link and escaped title are in it', sent[0].html.includes('/verify/aaaaaaaaaaaa/') && sent[0].html.includes('Test &lt;Work&gt;'));
const hit = JSON.stringify([s, b]);
check('nothing about the certificate comes back', hit === '[200,{"status":"ok"}]');

sent = [];
check('a second try answers the same, sends nothing', JSON.stringify(await send({ email: 'buyer@example.com' })) === hit && sent.length === 0);
check('a stranger answers the same, sends nothing', JSON.stringify(await send({ email: 'nobody@example.com' })) === hit && sent.length === 0);
check('honeypot sends nothing', JSON.stringify(await send({ email: 'buyer@example.com', website: 'x' })) === hit && sent.length === 0);
check('bad address refused', (await send({ email: 'nope' }))[0] === 400);
check('two addresses refused', (await send({ email: 'a@b.com,c@d.com' }))[0] === 400);
check('other sites refused', (await send({ email: 'buyer@example.com' }, { from: 'https://evil.example' }))[0] === 403);
console.error = () => {};
check('no Resend key says so', (await send({ email: 'buyer@example.com' }, { ip: '3.3.3.3', e: { CLAIMS: KV } }))[0] === 502);
console.error = err;
for (let i = 0; i < 8; i++) await send({ email: 'nobody@example.com' }, { ip: '2.2.2.2' });
check('ninth request from one IP is limited', (await send({ email: 'nobody@example.com' }, { ip: '2.2.2.2' }))[0] === 429);

process.exit(fail ? 1 : 0);
