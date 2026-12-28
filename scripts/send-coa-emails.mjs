#!/usr/bin/env node
// Sends the rendered certificate emails through Resend, one per buyer.
//
//   npm run send-coa -- --list <csv>                        check only, sends nothing
//   npm run send-coa -- --list <csv> --test you@… --only 1036
//   npm run send-coa -- --list <csv> --send --confirm 52    the real send
//
// The list is a CSV with the columns order, name, email, status, subject,
// email_html, attachments (PDF paths joined by " | "). It names buyers, so it
// lives in back-office/, which is gitignored. Render the emails with
// scripts/render-coa-email.mjs --resend --attached.
//
//   --only 1036,1040   just these orders
//   --except 1053      all but these orders
//   --test <address>   send to this address instead of the buyer. Needs --only,
//                      is marked [Test] in the subject and is not logged as sent.
//   --confirm <n>      how many buyers --send will write to. It must match.
//
// Every email is checked before the first one goes, and one problem stops the
// whole run. Each accepted email is logged beside the list (<list>.sent.jsonl)
// and never sent again, so a run that stops part way is safe to repeat.
//
// Needs RESEND_API_KEY in .env: a "Sending access" key limited to
// send.folaadeleke.com is enough.

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FROM = 'Fola Adeleke <hello@send.folaadeleke.com>'; // the Resend-verified domain
const REPLY_TO = 'hello@folaadeleke.com';
const API = process.env.RESEND_API_URL ?? 'https://api.resend.com/emails';
const GAP_MS = 600;               // Resend allows 10 a second across the account
const MAX_BYTES = 10 * 1024 * 1024; // Resend takes 40 MB; many inboxes refuse far less

function fail(message) {
  console.error(`send-coa-emails: ${message}`);
  process.exit(1);
}

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const key = argv[i].replace(/^--/, '');
  if (!argv[i].startsWith('--') || !['list', 'only', 'except', 'test', 'send', 'confirm', 'env'].includes(key)) fail(`unknown argument ${argv[i]}`);
  if (key === 'send') { args.send = true; continue; }
  i += 1;
  if (argv[i] === undefined || argv[i].startsWith('--')) fail(`--${key} needs a value`);
  args[key] = argv[i];
}
if (!args.list) fail('pass --list <csv>');
if (args.test && args.send) fail('pass --test or --send, not both');
if (args.test && !args.only) fail('--test needs --only, so a test is a few emails and not the whole list');

function parseCsv(text) {
  const rows = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(field); field = ''; }
    else if (c === '\n') { rows.at(-1).push(field.replace(/\r$/, '')); field = ''; rows.push([]); }
    else field += c;
  }
  if (field || rows.at(-1).length) rows.at(-1).push(field);
  const [head, ...body] = rows.filter((r) => r.length > 1);
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&reg;/g, '®').replace(/&copy;/g, '©')
  .replace(/&middot;/g, '·').replace(/&[rl]squo;/g, (m) => (m === '&rsquo;' ? '’' : '‘'))
  .replace(/&ldquo;/g, '“').replace(/&rdquo;/g, '”').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–')
  .replace(/&times;/g, '×').replace(/&eacute;/g, 'é').replace(/&uuml;/g, 'ü').replace(/&rarr;/g, '→')
  .replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// The plain-text part, for inboxes that show it and for spam filters.
function toText(html) {
  return decode(html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(head|style|title)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<div[^>]*display:\s*none[\s\S]*?<\/div>/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<a\b[^>]*href="(https:[^"]+)"[^>]*>(.*?)<\/a>/gi, '$2 ($1)')
    .replace(/<br\s*\/?>|<\/(p|tr|h\d|table|div)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .split('\n').map((l) => l.replace(/[ \t\u200c\u00a0]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

const listPath = resolve(args.list);
if (!existsSync(listPath)) fail(`no list at ${listPath}`);
const logPath = `${listPath}.sent.jsonl`;
const sent = new Map((existsSync(logPath) ? readFileSync(logPath, 'utf8').split('\n').filter(Boolean) : [])
  .map((line) => JSON.parse(line)).map((entry) => [entry.order, entry]));

const orders = (s) => new Set((s ?? '').split(',').map((o) => `#${o.trim().replace(/^#/, '')}`).filter((o) => o !== '#'));
const all = parseCsv(readFileSync(listPath, 'utf8'));
const only = orders(args.only);
const except = orders(args.except);
for (const o of [...only, ...except]) if (!all.some((r) => r.order === o)) fail(`${o} is not in the list`);
if (new Set(all.map((r) => r.order)).size !== all.length) fail('an order is in the list twice');

const rows = all.filter((r) => (!only.size || only.has(r.order)) && !except.has(r.order));
const problems = [];
const queue = [];
const skipped = [];
for (const row of rows) {
  const bad = (m) => problems.push(`${row.order} ${row.name}: ${m}`);
  if (!args.test && sent.has(row.order)) { skipped.push(`${row.order} ${row.name}: already sent ${sent.get(row.order).at}`); continue; }
  if (!row.email && !args.test) { skipped.push(`${row.order} ${row.name}: no email address`); continue; }
  if (!args.test && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(row.email)) bad(`"${row.email}" is not an email address`);
  if (!row.subject) bad('no subject');
  if (!existsSync(row.email_html)) { bad(`no email at ${row.email_html}`); continue; }
  const html = readFileSync(row.email_html, 'utf8');
  // What the buyer sees. Links that survive only inside a comment (Outlook's
  // buttons are in one) do not count.
  const shown = html.replace(/<!--[\s\S]*?-->/g, '');
  if (!/<\/html>\s*$/i.test(shown) || !/All rights reserved/.test(shown)) bad('the email is cut short');
  if (/\{\{|\}\}|\[[A-Z][A-Z ]+\]/.test(shown)) bad('the email still has an unfilled placeholder');
  if (!shown.includes(row.name.replace(/&/g, '&amp;'))) bad('the email does not name this buyer');
  const tokens = [...new Set([...shown.matchAll(/href="https:\/\/folaadeleke\.com\/verify\/([0-9a-f]{12})/g)].map((m) => m[1]))];
  const files = row.attachments.split(' | ').filter(Boolean);
  if (!tokens.length || tokens.length !== files.length) bad(`${tokens.length} certificate links but ${files.length} PDFs`);
  for (const t of tokens) if (!existsSync(resolve(repoRoot, 'verify', t, 'index.html'))) bad(`no verify page for ${t}`);
  const attachments = [];
  for (const file of files) {
    if (!existsSync(file)) { bad(`no PDF at ${file}`); continue; }
    const bytes = readFileSync(file);
    if (bytes.subarray(0, 5).toString() !== '%PDF-') bad(`${basename(file)} is not a PDF`);
    attachments.push({ filename: basename(file), content: bytes.toString('base64') });
  }
  const size = html.length + attachments.reduce((n, a) => n + a.content.length, 0);
  if (size > MAX_BYTES) bad(`${(size / 1e6).toFixed(1)} MB is too big for many inboxes`);
  queue.push({ row, size, attachments, html });
}

for (const { row, size, attachments } of queue) {
  console.log(`${row.order}  ${args.test ?? row.email}  ${row.name}  ·  ${row.subject}  ·  ${attachments.length} PDF, ${(size / 1e6).toFixed(1)} MB`);
}
for (const s of skipped) console.log(`skipped  ${s}`);
if (problems.length) fail(`nothing sent. Fix these first:\n  ${problems.join('\n  ')}`);
console.log(`\n${queue.length} email(s) ready, ${skipped.length} skipped. From ${FROM}, replies to ${REPLY_TO}.`);
if (!args.send && !args.test) {
  console.log(`Nothing sent. To send: add --send --confirm ${queue.length}`);
  process.exit(0);
}
if (args.send && Number(args.confirm) !== queue.length) fail(`nothing sent. --confirm must be ${queue.length}, the number of buyers this would write to`);
if (args.test && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(args.test)) fail('--test needs one email address');

function apiKey() {
  if (process.env.RESEND_API_KEY) return process.env.RESEND_API_KEY;
  const file = resolve(args.env ?? resolve(repoRoot, '.env'));
  const line = existsSync(file) && readFileSync(file, 'utf8').match(/^\s*RESEND_API_KEY\s*=\s*(.+?)\s*$/m);
  return line ? line[1].replace(/^(["'])(.*)\1$/, '$2') : fail('nothing sent. RESEND_API_KEY is not in .env');
}
const key = apiKey();
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

let count = 0;
for (const { row, html, attachments } of queue) {
  const to = args.test ?? row.email;
  const body = JSON.stringify({
    from: FROM, to: [to], reply_to: REPLY_TO,
    subject: args.test ? `[Test] ${row.subject}` : row.subject,
    html, text: toText(html), attachments,
  });
  // Resend drops a repeat of the same key for 24 hours, which covers a send
  // that was accepted but lost its reply before it could be logged.
  const idempotency = `coa-${createHash('sha256').update(`${row.order}|${body}`).digest('hex')}`;
  let res;
  let answer;
  for (let attempt = 1; ; attempt += 1) {
    try {
      res = await fetch(API, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotency },
        body,
        signal: AbortSignal.timeout(60000),
      });
      answer = await res.json().catch(() => ({}));
    } catch (error) {
      res = null;
      answer = { message: error.message };
    }
    const retry = !res || res.status >= 500 || (res.status === 429 && !/quota/.test(answer.name ?? ''));
    if ((res && res.ok) || !retry || attempt === 4) break;
    await wait(2000 * attempt);
  }
  if (!res || !res.ok || !answer.id) {
    fail(`${row.order} ${row.name} was refused (${res ? res.status : 'no reply'}): ${answer.message ?? ''}\n`
      + `  Stopped after ${count} sent. Run the same command again once it is fixed; sent orders are skipped.`);
  }
  if (args.send) appendFileSync(logPath, `${JSON.stringify({ order: row.order, email: to, id: answer.id, at: new Date().toISOString() })}\n`);
  count += 1;
  console.log(`sent  ${row.order}  ${to}  ${answer.id}`);
  await wait(GAP_MS);
}
console.log(`\n${count} sent.${args.send ? ` Logged in ${logPath}` : ' These were tests: nothing logged.'}`);
