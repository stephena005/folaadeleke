// Helpers shared by the subscriber claim (index.js) and the abandoned
// checkout offer (comeback.js).

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no O/0, I/1

export async function shopifyGraphQL(env, query, variables) {
  const version = env.SHOPIFY_API_VERSION || '2026-07';
  const endpoint = `https://${env.SHOPIFY_SHOP}/admin/api/${version}/graphql.json`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': env.SHOPIFY_ADMIN_TOKEN,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error('shopify http error', res.status, body);
    return { ok: false, error: `HTTP ${res.status}: ${body.slice(0, 300)}` };
  }

  const data = await res.json();
  if (data.errors) {
    console.error('shopify graphql errors', JSON.stringify(data.errors));
    return { ok: false, error: JSON.stringify(data.errors).slice(0, 300) };
  }

  return { ok: true, data };
}

export function randomCode(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const byte of bytes) out += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return out;
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
