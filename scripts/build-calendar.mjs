#!/usr/bin/env node
// Builds calendar/index.html and calendar/black-calendar.ics from
// scripts/calendar-events.mjs.
//
//   node scripts/build-calendar.mjs

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENTS, MOVING, MONTH_NOTES } from './calendar-events.mjs';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'calendar');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const KINDS = { I: 'Independence', B: 'Birthday', H: 'History', O: 'Observance' };

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const events = [...EVENTS].sort((a, b) => a[0].localeCompare(b[0]));

// ── Page ──────────────────────────────────────────────────────────

const row = ([date, kind, title, note]) => `
        <li class="entry" data-kind="${kind}" data-date="${date}">
          <span class="day">${Number(date.slice(3))}</span>
          <div>
            <h3>${esc(title)}</h3>
            <p>${esc(note)}</p>
          </div>
          <span class="kind">${KINDS[kind]}</span>
        </li>`;

const month = (name, i) => {
  const number = i + 1;
  const notes = [
    MONTH_NOTES[number],
    ...MOVING.filter((m) => m.month === number).map((m) => `${m.title}: ${m.note}`),
  ].filter(Boolean);
  return `
    <section class="month" id="${name.toLowerCase()}">
      <h2>${name}</h2>${notes.map((n) => `\n      <p class="month-note">${esc(n)}</p>`).join('')}
      <ol>${events.filter((e) => Number(e[0].slice(0, 2)) === number).map(row).join('')}
      </ol>
    </section>`;
};

const DESCRIPTION = 'Birthdays, independence days and moments in Black history, January to December.';

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <!-- Built by scripts/build-calendar.mjs. Edit scripts/calendar-events.mjs, not this file. -->
  <!-- Google tag (gtag.js) — consent mode: analytics denied until accepted -->
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
      wait_for_update: 500
    });
    try {
      if (localStorage.getItem('fa_consent') === 'granted') {
        gtag('consent', 'update', { analytics_storage: 'granted' });
      }
    } catch (e) {}
    gtag('js', new Date());
    gtag('config', 'G-K7ZCQ4YEN6');
  </script>
  <script async src="https://www.googletagmanager.com/gtag/js?id=G-K7ZCQ4YEN6"></script>
  <script defer src="/js/consent.js"></script>
  <script defer src="/js/analytics.js"></script>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <title>Dates for the Diaspora — Fola Adeleke®</title>
  <meta name="description" content="${DESCRIPTION}" />
  <link rel="canonical" href="https://folaadeleke.com/calendar" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Fola Adeleke®" />
  <meta property="og:title" content="Dates for the Diaspora — Fola Adeleke®" />
  <meta property="og:description" content="${DESCRIPTION}" />
  <meta property="og:url" content="https://folaadeleke.com/calendar" />
  <meta property="og:image" content="https://folaadeleke.com/images/social/og-image.jpg" />
  <meta name="twitter:card" content="summary_large_image" />
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root { --grey-light: #eee; --grey-mid: #6f6f6f; }
    html { scroll-behavior: smooth; }
    body { font-family: 'Courier New', Courier, monospace; background: #fff; color: #000; }
    a { color: #000; }
    nav { position: sticky; top: 0; height: 56px; background: #fff; border-bottom: 1px solid var(--grey-light); display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 0 20px; z-index: 10; }
    nav a { text-decoration: none; text-transform: uppercase; font-size: 11px; letter-spacing: 0.2em; }
    nav .brand { font-size: 13px; text-transform: none; }
    nav .right { text-align: right; }
    main { max-width: 760px; margin: 0 auto; padding: 64px 20px; }
    h1 { font-weight: normal; font-size: clamp(24px, 5vw, 36px); letter-spacing: 0.2em; text-transform: uppercase; }
    .intro { margin-top: 16px; font-size: 13px; line-height: 1.9; }
    .actions, .filters, .jump { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 24px; }
    .actions a, .filters button { font: inherit; font-size: 10px; letter-spacing: 0.2em; text-transform: uppercase; text-decoration: none; border: 1px solid #000; background: #fff; color: #000; padding: 10px 14px; cursor: pointer; }
    .filters button[aria-pressed="true"] { background: #000; color: #fff; }
    .jump a { font-size: 10px; letter-spacing: 0.2em; text-transform: uppercase; text-decoration: none; color: var(--grey-mid); padding: 4px 2px; }
    .month { margin-top: 64px; scroll-margin-top: 72px; }
    h2 { font-weight: normal; font-size: 16px; letter-spacing: 0.35em; text-transform: uppercase; border-bottom: 1px solid #000; padding-bottom: 12px; }
    .month-note { font-size: 11px; line-height: 1.8; color: var(--grey-mid); margin-top: 12px; }
    ol { list-style: none; }
    .entry { display: grid; grid-template-columns: 44px 1fr auto; gap: 16px; padding: 18px 0; border-bottom: 1px solid var(--grey-light); }
    .entry[hidden] { display: none; }
    .day { font-size: 20px; }
    h3 { font-weight: normal; font-size: 13px; letter-spacing: 0.1em; text-transform: uppercase; }
    .entry p { font-size: 12px; line-height: 1.8; color: var(--grey-mid); margin-top: 4px; }
    .kind { font-size: 9px; letter-spacing: 0.2em; text-transform: uppercase; color: var(--grey-mid); }
    .entry.today { background: #000; color: #fff; padding-left: 12px; padding-right: 12px; }
    .entry.today p, .entry.today .kind { color: #c9c9c9; }
    footer { border-top: 1px solid var(--grey-light); padding: 24px 20px; text-align: center; font-size: 10px; letter-spacing: 0.1em; color: var(--grey-mid); }
    footer a { color: var(--grey-mid); margin: 0 8px; text-transform: uppercase; }
    @media (max-width: 520px) { .entry { grid-template-columns: 36px 1fr; } .kind { grid-column: 2; } }
  </style>
</head>
<body>
  <nav>
    <a href="/">Home</a>
    <a class="brand" href="/">Fola Adeleke&#174;</a>
    <a class="right" href="/#contact">Contact</a>
  </nav>

  <main>
    <h1>Dates for the Diaspora</h1>
    <p class="intro">${DESCRIPTION}</p>
    <div class="actions">
      <a href="/calendar/black-calendar.ics" download>Add to your calendar</a>
    </div>
    <div class="filters" role="group" aria-label="Show">
      <button type="button" data-filter="" aria-pressed="true">All</button>
${Object.entries(KINDS).map(([k, label]) => `      <button type="button" data-filter="${k}" aria-pressed="false">${label}</button>`).join('\n')}
    </div>
    <div class="jump">
${MONTHS.map((m) => `      <a href="#${m.toLowerCase()}">${m.slice(0, 3)}</a>`).join('\n')}
    </div>
${MONTHS.map(month).join('\n')}
  </main>

  <footer>
    <p><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/verify/">Certificates</a></p>
    <p>&#169; 2027 Fola Adeleke&#174;. All rights reserved.</p>
  </footer>

  <script>
    (function () {
      var entries = document.querySelectorAll('.entry');
      var buttons = document.querySelectorAll('.filters button');
      buttons.forEach(function (button) {
        button.addEventListener('click', function () {
          var kind = button.dataset.filter;
          buttons.forEach(function (b) { b.setAttribute('aria-pressed', b === button); });
          entries.forEach(function (e) { e.hidden = !!kind && e.dataset.kind !== kind; });
        });
      });
      var now = new Date();
      var today = ('0' + (now.getMonth() + 1)).slice(-2) + '-' + ('0' + now.getDate()).slice(-2);
      entries.forEach(function (e) { if (e.dataset.date === today) e.classList.add('today'); });
    })();
  </script>
</body>
</html>
`;

// ── Calendar file ─────────────────────────────────────────────────

const YEAR = 2027;
const icsText = (s) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');

// RFC 5545: lines are at most 75 octets; continuations start with a space.
const fold = (line) => {
  const parts = [''];
  for (const ch of line) {
    if (Buffer.byteLength(parts.at(-1) + ch) > 74) parts.push('');
    parts[parts.length - 1] += ch;
  }
  return parts.join('\r\n ');
};

const vevent = (uid, start, rule, summary, description) => [
  'BEGIN:VEVENT',
  `UID:${uid}@folaadeleke.com`,
  'DTSTAMP:20261229T000000Z',
  `DTSTART;VALUE=DATE:${start}`,
  `RRULE:${rule}`,
  `SUMMARY:${icsText(summary)}`,
  `DESCRIPTION:${icsText(description)}`,
  'TRANSP:TRANSPARENT',
  'END:VEVENT',
];

const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// The first matching weekday of the month in YEAR, counting back when nth is -1.
const movingStart = ({ month: m, weekday, nth }) => {
  const want = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(weekday);
  const d = new Date(Date.UTC(YEAR, nth > 0 ? m - 1 : m, nth > 0 ? 1 : 0));
  while (d.getUTCDay() !== want) d.setUTCDate(d.getUTCDate() + Math.sign(nth));
  d.setUTCDate(d.getUTCDate() + (nth > 0 ? nth - 1 : nth + 1) * 7);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
};

const ics = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Fola Adeleke//Dates for the Diaspora//EN',
  'X-WR-CALNAME:Dates for the Diaspora',
  ...events.flatMap(([date, kind, title, note]) => vevent(
    `${date}-${kind}-${slug(title)}`,
    `${YEAR}${date.replace('-', '')}`,
    'FREQ=YEARLY',
    kind === 'B' ? `${title}, born` : kind === 'I' ? `${title}: national day` : title,
    note,
  )),
  ...MOVING.flatMap((m) => vevent(
    slug(m.title),
    movingStart(m),
    `FREQ=YEARLY;BYMONTH=${m.month};BYDAY=${m.nth}${m.weekday}`,
    m.title,
    m.note,
  )),
  'END:VCALENDAR',
].map(fold).join('\r\n') + '\r\n';

mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, 'index.html'), html);
writeFileSync(resolve(out, 'black-calendar.ics'), ics);
console.log(`build-calendar: ${events.length} dated entries, ${MOVING.length} moving.`);
