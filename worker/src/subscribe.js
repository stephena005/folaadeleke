/**
 * Newsletter sign-up form on folaadeleke.com/newsletter.html → beehiiv.
 *
 *   POST /subscribe  { first_name, last_name, email, phone?, sms_consent?, website }
 *                    -> { status: 'ok' }
 *
 * `website` is a honeypot. The answer is the same for a new and an existing
 * address, so the endpoint can't be used to test who is on the list. For an
 * existing subscriber only empty fields are filled: anyone can type someone
 * else's address, so nothing already held is overwritten.
 *
 * New subscribers are tagged LEAD_TAG, so the welcome automation can use a
 * "tag added" trigger as it does for Instagram leads.
 *
 * Needs BEEHIIV_API_KEY and BEEHIIV_PUBLICATION_ID. The beehiiv custom fields
 * below must exist: beehiiv silently drops names it doesn't know.
 */

const LIMIT = 8;       // sign-ups...
const WINDOW = 3600;   // ...per IP per hour
const TAG = 'website';
const CONSENT_VERSION = 'sms-v1'; // bump when the checkbox wording changes

const FIELDS = { first: 'First Name', last: 'Last Name', phone: 'Phone', sms: 'SMS Consent' };

/** E.164-ish, assuming the UK when there is no country code. '' = none given, null = bad. */
export function normalisePhone(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (!/^\+?[\d\s().-]+$/.test(raw)) return null;
  let n = raw.replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
  if (n.startsWith('00')) n = '+' + n.slice(2);
  else if (n.startsWith('0')) n = '+44' + n.slice(1);
  else if (!n.startsWith('+')) n = '+' + n;
  return /^\+[1-9]\d{6,14}$/.test(n) ? n : null;
}

const cleanName = (value) => String(value || '').replace(/[\u0000-\u001f<>{}]/g, '').trim().slice(0, 80);

/** Returns { code, body } for the Worker to send. */
export async function subscribe(env, body, ip, now = new Date()) {
  const fail = (code, status, message) => ({ code, body: { status, message } });
  const done = { code: 200, body: { status: 'ok' } };

  if (body.website) return done; // bot: say nothing useful
  const first = cleanName(body.first_name);
  const last = cleanName(body.last_name);
  const email = String(body.email || '').trim().toLowerCase();
  const phone = normalisePhone(body.phone);
  if (!first || !last) return fail(400, 'invalid_name', 'Add your first name and surname.');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return fail(400, 'invalid_email', 'That email address does not look right.');
  }
  if (phone === null) return fail(400, 'invalid_phone', 'Check the phone number, or leave it blank.');

  const rlKey = `rl:sub:${ip}`;
  const count = Number((await env.CLAIMS.get(rlKey)) || 0);
  if (count >= LIMIT) return fail(429, 'rate_limited', 'Too many attempts. Try again later.');
  await env.CLAIMS.put(rlKey, String(count + 1), { expirationTtl: WINDOW });

  const unavailable = fail(502, 'error', 'Something went wrong. Try again shortly.');
  if (!env.BEEHIIV_API_KEY || !env.BEEHIIV_PUBLICATION_ID) {
    console.error('subscribe: beehiiv not configured');
    return unavailable;
  }

  const base = `https://api.beehiiv.com/v2/publications/${env.BEEHIIV_PUBLICATION_ID}/subscriptions`;
  const headers = { Authorization: `Bearer ${env.BEEHIIV_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' };

  const wanted = [
    { name: FIELDS.first, value: first },
    { name: FIELDS.last, value: last },
  ];
  if (phone) {
    wanted.push({ name: FIELDS.phone, value: phone });
    // The record of consent: when, to which wording. No entry = no consent.
    if (body.sms_consent === true) wanted.push({ name: FIELDS.sms, value: `${now.toISOString()} ${CONSENT_VERSION}` });
  }

  const found = await fetch(`${base}/by_email/${encodeURIComponent(email)}?expand%5B%5D=custom_fields`, { headers });
  if (!found.ok && found.status !== 404) {
    console.error('subscribe: beehiiv lookup failed', found.status);
    return unavailable;
  }
  const existing = found.ok ? (await found.json())?.data : null;
  const held = new Set((existing?.custom_fields || []).filter((f) => f.value).map((f) => f.name));
  const fields = wanted.filter((f) => !held.has(f.name));
  // Consent belongs to the number it was given for.
  const custom_fields = held.has(FIELDS.phone) ? fields.filter((f) => f.name !== FIELDS.sms) : fields;

  if (existing && existing.status === 'active') {
    if (custom_fields.length) {
      const res = await fetch(`${base}/${existing.id}`, { method: 'PUT', headers, body: JSON.stringify({ custom_fields }) });
      if (!res.ok) console.error('subscribe: beehiiv update failed', res.status);
    }
    return done;
  }

  const res = await fetch(base, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email,
      custom_fields,
      reactivate_existing: true, // they are filling in the form themselves
      send_welcome_email: false, // the automation sends it
      utm_source: 'folaadeleke.com',
      utm_medium: 'signup_form',
    }),
  });
  if (!res.ok) {
    console.error('subscribe: beehiiv create failed', res.status, (await res.text()).slice(0, 300));
    return unavailable;
  }
  const id = (await res.json())?.data?.id;
  if (id) {
    const tag = await fetch(`${base}/${id}/tags`, { method: 'POST', headers, body: JSON.stringify({ tags: [TAG] }) });
    if (!tag.ok) console.error('subscribe: beehiiv tag failed', tag.status);
  }
  return done;
}
