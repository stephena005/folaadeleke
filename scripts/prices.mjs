// House prices for a print, per size and currency. The one place they are
// written down: hang-print.mjs quotes the GBP column on the wall,
// sync-shop-prices.mjs sets both columns in Shopify, and check-shop.mjs
// flags any print the shop sells at something else.
//
// GBP is Shopify's base price (the UK, and every market priced by
// conversion from it: the EU and the rest of the world). USD is a fixed
// price on the "United States and Canada" market's price list, so buyers
// there see round dollar prices that don't drift with the exchange rate.
//
// A2 GBP cut to £200 on 20 Dec 2026 (USD unchanged). Set 15 Dec 2026: A0 £500 / A1 £300 / A2 £250.
// Before that: A0 £500 / A1 £250 / A2 £200, USD converted.

export const PRINT_SIZES = ['A0', 'A1', 'A2'];

export const PRINT_PRICES = {
  A0: { GBP: 500, USD: 700 },
  A1: { GBP: 300, USD: 350 },
  A2: { GBP: 200, USD: 250 },
};

/** "A0 — £500 / A1 — £300 / A2 — £200", as the wall's data-sizes reads. */
export const wallSizes = () => PRINT_SIZES.map((s) => `${s} — £${PRINT_PRICES[s].GBP}`).join(' / ');

/** The lowest GBP price, for "From £…" lines. */
export const fromGBP = () => Math.min(...PRINT_SIZES.map((s) => PRINT_PRICES[s].GBP));
