#!/usr/bin/env node
// Builds the lookup behind "Find your certificate" (/verify): which verify
// pages to email to which address. Run it on the machine that holds
// back-office/, every time certificates are issued.
//
//   npm run cert-index -- --list <csv> [--list <csv> …]            check only
//   npm run cert-index -- --list … --upload                        add / replace
//   npm run cert-index -- --list … --upload --prune                and remove addresses not listed
//
// A list needs an email column and either
//   tokens      the verify tokens, space separated, or
//   email_html  path to the certificate email, as in a send-coa list.
//
// --prune removes every address not in the lists given, so pass ALL of them.
//
// Only a hash of each address is uploaded, with the public tokens. The index
// is written to back-office/, which is gitignored. Uploading uses wrangler
// (`cd worker && npm install && npx wrangler login` once).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCsv } from './lib/csv.mjs';
import { decodeEntities } from './lib/certificate.mjs';
import { indexKey, normaliseAddress } from '../worker/src/certificates.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(repoRoot, 'back-office/certificates/kv-index.json');
const STALE = resolve(repoRoot, 'back-office/certificates/kv-stale.json');

function fail(message) {
  console.error(`build-certificate-index: ${message}`);
  process.exit(1);
}

const lists = [];
let upload = false;
let prune = false;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '--upload') upload = true;
  else if (argv[i] === '--prune') prune = true;
  else if (argv[i] === '--list' && argv[i + 1]) lists.push(argv[(i += 1)]);
  else fail(`unknown argument ${argv[i]}`);
}
if (!lists.length) fail('pass --list <csv>');

function verifyPage(token) {
  const page = resolve(repoRoot, 'verify', token, 'index.html');
  if (!existsSync(page)) return null;
  const html = readFileSync(page, 'utf8');
  const row = (name) => {
    const found = html.match(new RegExp(`<dt>${name}</dt>\\s*<dd>([\\s\\S]*?)</dd>`));
    return found ? decodeEntities(found[1]).trim() : null;
  };
  return { token, title: row('Work'), edition: row('Edition') };
}

const byEmail = new Map(); // address → Set of tokens
const problems = [];
const noEmail = [];
for (const list of lists) {
  if (!existsSync(list)) fail(`no list at ${list}`);
  for (const [n, row] of parseCsv(readFileSync(list, 'utf8')).entries()) {
    const where = `${list} row ${n + 2}`;
    const email = normaliseAddress(row.email);
    if (!email) { noEmail.push(row.order || where); continue; }
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/.test(email)) { problems.push(`${where}: not an email address`); continue; }
    let tokens = (row.tokens || '').split(/[\s|;,]+/).filter(Boolean);
    if (!tokens.length && row.email_html) {
      if (!existsSync(row.email_html)) { problems.push(`${where}: no email at ${row.email_html}`); continue; }
      tokens = [...readFileSync(row.email_html, 'utf8').matchAll(/folaadeleke\.com\/verify\/([0-9a-f]{12})/g)].map((m) => m[1]);
    }
    if (!tokens.length) { problems.push(`${where}: no certificates`); continue; }
    if (!byEmail.has(email)) byEmail.set(email, new Set());
    for (const t of tokens) byEmail.get(email).add(t);
  }
}

const pages = new Map();
const owners = new Map();
for (const [email, tokens] of byEmail) {
  for (const t of tokens) {
    if (!pages.has(t)) pages.set(t, verifyPage(t));
    const page = pages.get(t);
    if (!page) problems.push(`no verify page for ${t}`);
    else if (!page.title || !page.edition) problems.push(`verify/${t} has no Work or Edition row`);
    // One certificate has one owner: two addresses means a list is wrong.
    if (owners.has(t) && owners.get(t) !== email) problems.push(`${t} is listed under two different addresses`);
    owners.set(t, email);
  }
}
if (problems.length) fail(`nothing written. Fix these first:\n  ${[...new Set(problems)].join('\n  ')}`);
if (!byEmail.size) fail('the lists hold no addresses');

const entries = [];
for (const [email, tokens] of byEmail) {
  entries.push({ key: await indexKey(email), value: JSON.stringify({ items: [...tokens].map((t) => pages.get(t)) }) });
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(entries, null, 2));

const all = execFileSync('git', ['ls-files', 'verify/*/index.html'], { cwd: repoRoot, encoding: 'utf8' })
  .split('\n').filter(Boolean).map((p) => p.split('/')[1]);
const uncovered = all.filter((t) => !owners.has(t));
console.log(`${entries.length} addresses, ${owners.size} of ${all.length} certificates`);
if (noEmail.length) console.log(`no address, so left out: ${noEmail.join(', ')}`);
if (uncovered.length) {
  console.log(`\n${uncovered.length} certificate(s) nobody can find by email:`);
  for (const t of uncovered) {
    const p = verifyPage(t);
    console.log(`  ${t}  ${p?.title}  ${p?.edition}`);
  }
}

if (!upload) {
  console.log('\nCheck only. Add --upload to send it to Cloudflare.');
  process.exit(0);
}

const wrangler = (args, options = {}) => execFileSync('npx', ['wrangler', 'kv', ...args, '--binding', 'CLAIMS', '--remote', '--config', 'wrangler.toml'],
  { cwd: resolve(repoRoot, 'worker'), encoding: 'utf8', stdio: ['inherit', 'inherit', 'inherit'], ...options });

wrangler(['bulk', 'put', OUT]);
if (prune) {
  const listed = wrangler(['key', 'list', '--prefix', 'cert:'], { stdio: ['inherit', 'pipe', 'inherit'] });
  const keep = new Set(entries.map((e) => e.key));
  const stale = JSON.parse(listed.slice(listed.indexOf('['))).map((k) => k.name).filter((k) => !keep.has(k));
  if (stale.length) {
    writeFileSync(STALE, JSON.stringify(stale));
    wrangler(['bulk', 'delete', STALE]);
  }
  console.log(`removed ${stale.length} old address(es)`);
}
console.log('uploaded');
