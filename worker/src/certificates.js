/**
 * "Find your certificate" on folaadeleke.com/verify → an email of verify links.
 *
 *   POST /certificates  { email, website }  -> { status: 'ok' }
 *
 * Nothing about a buyer is ever returned to the page: the links go only to the
 * address on the order, and a match, a miss and a cooldown all answer the same.
 * The lookup and the send happen after the response, so timing gives nothing
 * away either. `website` is a honeypot.
 *
 * KV holds cert:<sha256 of email> → { items: [{ token, title, edition }] },
 * uploaded by scripts/build-certificate-index.mjs. No names, no addresses.
 *
 * Needs RESEND_API_KEY.
 */

import { sha256Hex } from './shared.js';
import { esc } from './comeback-email.js';

const IP_LIMIT = 8;                 // requests...
const IP_WINDOW = 3600;             // ...per IP per hour
const COOLDOWN = 60 * 15;           // one email per address per 15 minutes
const DAY_LIMIT = 4;                // and no more than this a day
const VERIFY_BASE = 'https://folaadeleke.com/verify';

export const normaliseAddress = (value) => String(value || '').trim().toLowerCase();
export const indexKey = async (email) => 'cert:' + (await sha256Hex(normaliseAddress(email)));

/** Returns { code, body } for the Worker to send. */
export async function findCertificates(env, ctx, body, ip) {
  const fail = (code, status, message) => ({ code, body: { status, message } });
  const done = { code: 200, body: { status: 'ok' } };

  if (body.website) return done; // bot: say nothing useful
  const email = normaliseAddress(body.email);
  if (email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(email)) {
    return fail(400, 'invalid_email', 'That email address does not look right.');
  }

  const rlKey = `rl:cert:${ip}`;
  const count = Number((await env.CLAIMS.get(rlKey)) || 0);
  if (count >= IP_LIMIT) return fail(429, 'rate_limited', 'Too many attempts. Try again later.');
  await env.CLAIMS.put(rlKey, String(count + 1), { expirationTtl: IP_WINDOW });

  // Checked here so an unconfigured Worker says so, rather than promising an
  // email it cannot send. It reads the same for every address.
  if (!env.RESEND_API_KEY) {
    console.error('certificates: RESEND_API_KEY is not set');
    return fail(502, 'error', 'Something went wrong. Try again shortly.');
  }

  ctx.waitUntil(send(env, email).catch((err) => console.error('certificates: send failed', err?.stack || err)));
  return done;
}

async function send(env, email) {
  const key = await indexKey(email);
  const held = await env.CLAIMS.get(key);
  if (!held) return;
  const { items } = JSON.parse(held);

  const hash = key.slice('cert:'.length);
  const cooling = `certcool:${hash}`;
  const daily = `certday:${hash}:${new Date().toISOString().slice(0, 10)}`;
  const today = Number((await env.CLAIMS.get(daily)) || 0);
  if (today >= DAY_LIMIT || (await env.CLAIMS.get(cooling))) return;

  const { subject, html, text } = buildCertificateEmail(items);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.CERT_FROM || 'Fola Adeleke <hello@send.folaadeleke.com>',
      reply_to: env.CERT_REPLY_TO || 'hello@folaadeleke.com',
      to: [email],
      subject,
      html,
      text,
    }),
  });
  // A refused send leaves no cooldown, so trying again can work.
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  await env.CLAIMS.put(cooling, '1', { expirationTtl: COOLDOWN });
  await env.CLAIMS.put(daily, String(today + 1), { expirationTtl: 60 * 60 * 24 });
}

// design.md §9: 560px card, Courier for furniture, Helvetica/Arial body.
export function buildCertificateEmail(items) {
  const many = items.length > 1;
  const subject = many ? 'Your certificates of authenticity' : 'Your certificate of authenticity';
  const intro = `You asked for your ${many ? 'certificates' : 'certificate'} on folaadeleke.com. ${many ? 'Each link opens' : 'This link opens'} the verification page for that edition.`;
  const ignore = 'If you did not ask for this, you can ignore it. Nothing has changed.';
  const label = (i) => `${i.title} · ${i.edition}`;
  const url = (i) => `${VERIFY_BASE}/${i.token}/`;
  const mono = "font-family:'Courier New',Courier,monospace;";
  const body = 'font-family:Helvetica,Arial,sans-serif; font-size:16px; line-height:1.65;';

  const text = [intro, '', ...items.flatMap((i) => [label(i), url(i), '']), ignore, '', 'Fola Adeleke®'].join('\n');

  const rows = items.map((i) => `
          <tr><td style="padding:20px 32px 0;">
            <p style="margin:0 0 12px; ${mono} font-size:12px; letter-spacing:0.16em; text-transform:uppercase; color:#111111;">${esc(label(i))}</p>
            <a href="${esc(url(i))}" style="display:block; border:1px solid #111111; background-color:#000000; color:#ffffff; ${mono} font-size:12px; letter-spacing:0.18em; text-transform:uppercase; text-align:center; text-decoration:none; padding:16px;">View certificate &rarr;</a>
          </td></tr>`).join('');

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${esc(subject)}</title></head>
<body style="margin:0; padding:0; background-color:#faf9f7;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#faf9f7;">
    <tr><td align="center" style="padding:32px 12px;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px; background-color:#ffffff; border:1px solid #e4e4e4;">
          <tr><td style="padding:24px 32px; border-bottom:1px solid #111111; ${mono} font-size:13px; letter-spacing:0.26em; text-transform:uppercase; color:#111111;">Fola Adeleke&reg;</td></tr>
          <tr><td style="padding:32px 32px 4px; ${body} color:#111111;">${esc(intro)}</td></tr>${rows}
          <tr><td style="padding:32px; ${body} color:#6f6f6f;">${esc(ignore)}</td></tr>
        </table>
    </td></tr>
  </table>
</body></html>`;

  return { subject, html, text };
}
