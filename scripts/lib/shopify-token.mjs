// An Admin API token for the store.
//
// Shopify no longer issues permanent tokens for new apps. An app made in the
// Dev Dashboard has a client ID and secret instead, and swaps them for a token
// that lasts 24 hours, so a fresh one is asked for on every run:
// https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant
//
// Uses SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET when both are set, else a
// permanent SHOPIFY_ADMIN_TOKEN from an older app. Never log what this returns.

export function hasShopifyAccess(env) {
  return Boolean(env.SHOPIFY_STORE && ((env.SHOPIFY_CLIENT_ID && env.SHOPIFY_CLIENT_SECRET) || env.SHOPIFY_ADMIN_TOKEN));
}

export async function shopifyToken(env, needs = []) {
  if (!env.SHOPIFY_CLIENT_ID || !env.SHOPIFY_CLIENT_SECRET) return env.SHOPIFY_ADMIN_TOKEN;
  const res = await fetch(`https://${env.SHOPIFY_STORE}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: env.SHOPIFY_CLIENT_ID,
      client_secret: env.SHOPIFY_CLIENT_SECRET,
    }),
  });
  if (!res.ok) {
    throw new Error(`Shopify refused the app's client ID and secret (${res.status}). Check both, that SHOPIFY_STORE is the .myshopify.com address, and that the app is installed on the store.`);
  }
  const { access_token: token, scope = '' } = await res.json();
  if (!token) throw new Error('Shopify returned no access token.');
  const granted = scope.split(',').map((s) => s.trim());
  const missing = needs.filter((s) => !granted.includes(s));
  if (missing.length) {
    throw new Error(`the Shopify app is missing ${missing.join(', ')}. Add it to the app's version in the Dev Dashboard, then approve the change on the store.`);
  }
  return token;
}
