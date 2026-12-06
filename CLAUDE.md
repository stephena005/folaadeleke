# Fola Adeleke® — folaadeleke.com

Static site for the artist Fola Adeleke: limited-edition prints, the Mama
Comfort figure, the Living Room (playing cards, wallpapers), the newsletter,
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
- A new top-level directory is a new public URL: add it to `PUBLIC_DIRS` in
  `scripts/check-site.mjs` on purpose, or the guardrails fail.
- Every image a page links to must be tracked, or it 404s live.

## Guardrails

`.githooks/pre-commit` runs `scripts/update-sitemap.mjs` (re-stages
`sitemap.xml`) then `scripts/check-site.mjs`. Don't bypass it with
`--no-verify`. CI (`.github/workflows/guardrails.yml`) runs the same check,
but by then the commit is already live.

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
npm run shop-order     # put the Shopify Shop collection in wall order
npm run residence -- ...   # add/remove a collector's wall on /residence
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
- **In Residence** (`/residence`, collectors' walls) → `scripts/residence.mjs`
  (`--photo`, `--print` slug or `mama-comfort`, `--edition 4/15`, `--size`,
  `--place` area or `none`; `--remove <id>` for a takedown; `--sync`). Only
  for a collector whose reply said "Publish"; never a name. It strips EXIF
  (GPS) and keeps the page noindex and unlinked until 6 homes are up. Never
  add a photo to `images/residence/` any other way.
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
(Prints, Living Room), Artist, Press, Contact.

## Where things live

| Path | What |
|---|---|
| `index.html` | Home page ("the Drift Wall") |
| `prints/` | The gallery wall ("the Hang"), rooms and plate numbers |
| `living-room/` | Living Room (formerly `/world`) |
| `products/` | Product pages (Mama Comfort, wallpaper pack) |
| `shopify-theme/` | Shopify prints theme |
| `shopify-theme-figure/` | Shopify objects theme (Mama Comfort figure) |
| `worker/` | Cloudflare Worker that mints single-use subscriber discount codes for `/claim` |
| `newsletter-*.html` | Newsletter issues and email templates |
| `verify/` | Public certificate verify pages |
| `residence/` | In Residence: collectors' walls (generated, see above) |
| `press-kit/`, `press/` | EPK and press page |
| `scripts/` | All the tooling above |

## Working conventions

- Commit messages: one short, plain sentence in sentence case, describing
  the outcome ("Hang Throne at the Entrance", "Correct print dimensions on
  eight verify pages").
- Work on a branch and open a PR into `main`; don't push straight to `main`.
- Print prices: A1 £250 / A2 £200 / A3 £150, Edition of 15, unless told
  otherwise.
- Every Beehiiv newsletter draft gets a 1200×630 thumbnail made and uploaded
  with it. Buyer-only sends go to the "Buyers" segment.
