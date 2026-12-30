# Fola Adeleke® — folaadeleke.com

Static site for the artist Fola Adeleke: limited-edition prints, the Mama
Comfort figure, the Living Room (playing cards), the newsletter,
puzzle drops, and certificate-of-authenticity verify pages. The shop itself
is Shopify (shop.folaadeleke.com); the newsletter is Beehiiv.

## The one rule that matters most

**This repo is public and its root IS the live site.** GitHub Pages deploys
`main` the moment it is pushed, with no CI gate. Every tracked file is
readable at `folaadeleke.com/<path>`, including this one.

- Never commit anything under `back-office/` (buyers, invoices, agreements,
  certificates). It is gitignored; keep it that way.
- Never commit `.env*`, `welcome-email.rendered.html` (carries the live
  `CLAIM_SECRET`), `trade/lookbook-src/` or `scripts/relief/out/`.
- Never name private buyers on public pages (verify pages included).
- Every new top-level file or directory goes in
  `scripts/lib/publish-list.mjs`, as published or withheld, or the guardrails
  fail. The list drives the planned Cloudflare deploy (`npm run build`);
  GitHub Pages still serves every tracked file until it is switched off.
- Every image a page links to must be tracked, or it 404s live.

## Guardrails

`.githooks/pre-commit` runs `scripts/update-sitemap.mjs` (re-stages
`sitemap.xml`) then `scripts/check-site.mjs`. Don't bypass it with
`--no-verify`. CI (`.github/workflows/guardrails.yml`) runs the same check,
but by then the commit is already live. On a push to `main`, CI also re-dates a stale `sitemap.xml` itself
and commits it as `github-actions[bot]`; branches are never modified.

## Commands

```bash
npm install            # also enables the pre-commit hook
npm run check          # site guardrails against what git would commit
npm run sitemap        # set sitemap <lastmod> dates from git
npm run hang -- ...    # hang a new print at the Entrance (see below)
npm run newsletter -- ...  # scaffold a numbered newsletter issue
npm run close-drop     # close puzzle drops whose window has ended
npm run shop           # check site vs Shopify
npm run live           # check the live estate
npm run send-coa -- ...    # email certificates through Resend (dry run unless --send)
npm run shop-order     # put the Shopify Shop collection in wall order
npm run shop-prices    # set every print to the house GBP and USD prices
```

Local preview: `python3 -m http.server 8123` (configured as `site` in
`.claude/launch.json`).

## Routine jobs — use the script, don't do it by hand

- **New print** → `scripts/hang-print.mjs` (`--title`, `--source` the .jpg
  master, `--shop` handle, `--pair`, `--moves-to` room, `--caption-file`).
  Use `--dry-run` first. It updates `prints/index.html`, the home wall in
  `index.html`, thumbnails and `design.md` together, then puts the Shopify
  "Shop" collection in wall order (`scripts/sync-shop-order.mjs`, also
  `npm run shop-order`; needs `SHOPIFY_STORE` and `SHOPIFY_ADMIN_TOKEN` in
  `.env`, skipped with a note without them).
  **Always create the Shopify product in the same job**, if it doesn't exist
  yet. Don't leave it to the user. Copy the setup from the last print that
  went on sale:
  - Handle the same as `--shop`. Title as hung. Vendor `fola adeleke`. Status
    Active.
  - Collections "Prints" and "Shop". Published to every sales channel the
    last print is on.
  - Option "Size" with A0 / A1 / A2 at the house GBP prices, plus fixed
    USD prices on the US market price list (`npm run shop-prices`, or
    `priceListFixedPricesAdd` via the connector). Weights 1 kg /
    0.5 kg / 0.5 kg. Tracked stock of 15 per size. Deny overselling.
  - Image: the web export, alt `<Title> — fine art print by Fola Adeleke`.
  - Description: the caption as italic `<h2>`s, then the stock paper/size
    block. Square works list "A0 square (30 x 30 in, approx. 76 x 76 cm)", "A1
    square (24 x 24 in, approx. 61 x 61 cm)" and "A2 square (20 x 20 in,
    approx. 51 x 51 cm)", and go in `square_handles` in both theme sections. Every
    other work lists the A-size dimensions.
  - Then put the "Shop" collection in wall order: the Entrance work first,
    and the outgoing work at its new room position.
  - With no `.env` token, use the Shopify connector instead. Before the
    branch merges, the image can come from the branch's
    `raw.githubusercontent.com` URL.
- **Home wall** is generated from `prints/index.html` by
  `scripts/build-home-wall.mjs`; never hand-edit the wall cards on
  `index.html`, the guardrails will reject a mismatch.
- **Newsletter issue** → `scripts/new-newsletter.mjs`, optionally from a JSON
  brief in `scripts/briefs/`. `newsletter-template.html` is authoritative
  for email design. Push first so every image is live before pasting into
  Beehiiv.
- **Certificate verify pages** → `scripts/generate-verify-pages.mjs`
  (`verify/<token>/`). The token comes from the already-printed QR; never mint
  a new one.
- **Find your certificate** (`/verify/`) emails buyers their links, from a
  lookup in the claim Worker's KV. After issuing certificates, run
  `npm run cert-index -- --list <csv> --upload` with the send list.
- **Editions** → `/editions` refreshes from Shopify daily
  (`.github/workflows/editions-refresh.yml`, 03:17 UTC, pushes to `main`
  only when a figure changed). It needs the `SHOPIFY_STORE`,
  `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` Actions secrets, from the
  "Editions page refresh" app in Shopify's Dev Dashboard (`read_orders`,
  `read_all_orders`, `read_products`). A count that would go down is refused: make a real
  refund by hand with `npm run editions -- --refresh`.
- **Puzzle drops** (`find/`, `guess/`, `match/`, `rearrange/`) close
  automatically via `.github/workflows/close-drops.yml`; once closed, the
  discount code must be gone from the page source.

## Design and voice

Read `design.md` before designing or restyling anything. In short:
monochrome only (no accent colours, gradients or shadows), Courier New on the
site (emails use Helvetica/Arial for body), sharp corners, hairline borders,
uppercase tracked labels, terse copy, WCAG AA contrast (`#6f6f6f` for muted
text, never `#999`/`#ccc` as text colour). Brand is written **Fola Adeleke®**
in nav/footer/brand contexts. Keep primary navigation small: Home, Products
(Prints with Editions beneath, Living Room), Artist, Press, Contact.

## Where things live

| Path | What |
|---|---|
| `index.html` | Home page ("the Drift Wall") |
| `prints/` | The gallery wall ("the Hang"), rooms and plate numbers |
| `living-room/` | Living Room (formerly `/world`) |
| `products/` | Product pages (Mama Comfort, greeting cards) |
| `shopify-theme/` | Shopify prints theme |
| `shopify-theme-figure/` | Shopify objects theme (Mama Comfort figure) |
| `worker/` | Cloudflare Worker that mints single-use subscriber discount codes for `/claim` |
| `ar-worker/` | Cloudflare Worker (`fa-print-ar`) that builds the iPhone AR models for `/prints` "In your room" |
| `newsletter-*.html` | Newsletter issues and email templates |
| `verify/` | Public certificate verify pages |
| `press-kit/`, `press/` | EPK and press page |
| `scripts/` | All the tooling above |

## Working conventions

- Commit messages: one short, plain sentence in sentence case, describing
  the outcome ("Hang Throne at the Entrance", "Correct print dimensions on
  eight verify pages").
- Work on a branch and open a PR into `main`; don't push straight to `main`.
- Print prices (from 15 Dec 2026, in `scripts/prices.mjs`): A0 £500 /
  A1 £300 / A2 £200 in the UK (A2 cut from £250 on 20 Dec 2026) (Shopify's base price; the EU converts from
  it), and fixed A0 $700 / A1 $350 / A2 $250 on the "United States and
  Canada" market price list. `npm run shop-prices` sets both; `hang` runs
  it, and `npm run shop` flags any print selling at anything else. New
  prints are "Edition of 15 + 2 AP" (the `hang` default since 14 Dec 2026);
  works hung before stay "Edition of 15". An edition that has sold a print
  is locked (`scripts/build-editions.mjs`): never enlarge it or add proofs,
  release a new edition under its own handle instead. A3 is no longer sold (dropped December 2026).
- Shipping weights: A0 1 kg, A1/A2 0.5 kg. International shipping is tiered
  on order weight (under 1 kg £19.99, 1 kg and over £27.99), so a new print
  left at 0 kg ships too cheaply; `npm run shop` flags it.
- Every Beehiiv newsletter draft gets a 1200×630 thumbnail made and uploaded
  with it. Buyer-only sends go to the "Buyers" segment.
