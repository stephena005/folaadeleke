# Fola Adeleke® — Design System

This document captures the design principles and visual language of the Fola
Adeleke website (folaadeleke.com), for use as reference when designing new
pages, emails, product assets, or Claude Projects work for this brand. Use it
to keep new work indistinguishable in tone and craft from the existing site.

> **The site and the emails have diverged — deliberately.**
> In September 2026 the email system was rebuilt around legibility and
> body copy moved off Courier. The site keeps Courier throughout — that
> difference is deliberate, not an oversight to tidy away. Contrast is
> **not** a point of difference: both were audited and both pass WCAG
> AA (see Contrast below). See §9 for the email system;
> `newsletter-template.html` is authoritative there and this document
> defers to it.

## 1. Design Philosophy

The site reads like a **gallery catalogue crossed with a terminal** —
monochrome, typewritten, deliberate. Every visual decision reinforces three
ideas:

- **Restraint.** Pure black and white, one typeface, no decoration for
  decoration's sake. The art is the only thing allowed to have color or
  texture; the interface stays out of its way.
- **Precision.** Sharp corners, hairline borders, tight grids, uppercase
  labels tracked out like museum wall text. Nothing is rounded or soft unless
  it's a literal circular control (play button, dot).
- **Quiet confidence.** Small type, generous whitespace, slow/subtle
  transitions. The brand doesn't shout — it lets the imagery and the ® do the
  talking.

If in doubt, default to *less* — fewer colors, fewer weights, fewer effects.

## 2. Color Palette

Strictly monochrome. No accent colors anywhere in the product UI. (One
exception: the gold propeller, `#d4af37`, on the page loader and the home
page Entrance, §11.)

| Token | Value | Usage |
|---|---|---|
| `--black` | `#000000` | Primary text, buttons, borders, hero/section backgrounds |
| `--white` | `#ffffff` | Page background, inverted text on black |
| `--grey-light` | `#eeeeee` | Hairline dividers, subtle borders |
| `--grey-mid` | `#6f6f6f` | Secondary/muted text, placeholders, inactive labels — 5.02:1 on white |
| `--grey-bg` | `#000000` | Media placeholder background (hero, product images) |

Overlays use black at low opacity rather than a new color:
`rgba(0,0,0,0.4)` (drawer scrim), `rgba(0,0,0,0.45)` (modal scrim),
`rgba(0,0,0,0.92)` (lightbox scrim). White at low opacity is used the same
way on dark sections (`rgba(255,255,255,0.3–0.6)`).

**Never** introduce brand colors, gradients, or tinted greys — if a new
section needs emphasis, use black/white inversion (a full-bleed black
section with white text) instead of color.

### Contrast — audited 2026-09-09

Every page was audited in the browser by computing each text element's
rendered colour against its **effective** background (walking ancestors
and compositing alpha), not by reading the stylesheet. That matters:
source greps overstate the problem, because most `#999`/`#ccc` in this
codebase are borders, not text.

Result: the site passes WCAG AA. The token table above is current —
`--grey-mid` is `#6f6f6f` (5.02:1), not the `#999999` an older draft of
this document claimed.

Three genuine failures were found and fixed:

| Where | Was | Now |
|---|---|---|
| `claim/index.html` `--muted` | `#999999` — 2.85:1 | `#6f6f6f` — 5.02:1 |
| `feedback.html` rating labels + footer | `#cccccc` — 1.61:1 | `#6f6f6f` — 5.02:1 |
| Disabled slider arrows (3 pages) | `#cccccc` — 1.61:1 | `#8f8f8f` — 3.23:1 |

The disabled arrows are the one deliberate sub-4.5:1 value. WCAG 1.4.3
exempts inactive controls, but at 1.61:1 they were invisible rather
than merely dimmed; `#8f8f8f` still reads as disabled against the black
of an active control.

**Do not reintroduce `#999999` or `#cccccc` as a text colour.** They
remain valid as hairlines and borders, which is what `--grey-light` is
for.

Two caveats on the audit. It measures colour, not size — the site still
sets a lot of 9–10px type, which is legible at these ratios but tight,
and is a separate question from contrast. And it skips text sitting on
a background image, where contrast cannot be computed statically; the
hero is the main such case and uses white on a dark image.

### Accessible greys — use these for anything new

| Role | Hex | On | Ratio |
|---|---|---|---|
| Body ink | `#111111` | white | 18.9:1 |
| Secondary | `#4f4f4f` | white | 8.2:1 |
| Label | `#6f6f6f` | white | 5.0:1 |
| Footer ink | `#666666` | `#f2f0ed` | 5.1:1 |
| Reversed body | `#c9c9c9` | black | 12.7:1 |
| Reversed label | `#9a9a9a` | black | 7.5:1 |
| Hairline | `#dcdcdc` | white | structure only, never text |

Always measure a grey against the background it actually sits on, not
against white. `#6f6f6f` passes on white at 5.0:1 but reaches only
4.42:1 on the `#f2f0ed` footer ground — which is why the footer uses
`#666666`.

## 3. Typography

One typeface, used for literally everything — headings, body, buttons, forms,
labels:

```
font-family: 'Courier New', Courier, monospace;
```

This is intentional: a monospace, typewriter-like face gives the site its
catalogue/dossier feel. Do not substitute a grotesk or serif; do not add a
second display face.

**Email is the one deliberate exception.** There, Courier carries the
wordmark, labels, headlines, captions, numerals and buttons — the brand
furniture — while body copy is set in Helvetica/Arial at 16px/1.65.
Mono has thin, uniform strokes; at 11px with wide tracking the eye stops
grouping letters into words, and the email reads faint no matter how
much white space surrounds it. That was the central fault in the
pre-2026 templates. The rule below about small sizes and loose tracking
describes the **site**; do not apply it to email body copy.

**Type scale and treatment:**

- Weight is almost always `normal` (400). A single `font-weight: 200` shows
  up once for an oversized display heading — weight is not used as a lever
  otherwise.
- **Letter-spacing is the primary tool for hierarchy and tone**, not size.
  Labels, nav items, buttons, and eyebrows are tracked out heavily:
  - Micro-labels / eyebrows: `0.3em`–`0.4em`, uppercase, tiny (9–10px)
  - Nav, buttons, product labels: `0.2em` (the shared `--spacing` token), uppercase
  - Body copy / paragraphs: `0.05em`–`0.1em`, sentence case, `color: grey-mid`
  - Large display numerals (e.g. countdown): tight/negative tracking (`-0.02em`) since size alone carries weight there
- **Uppercase** is used for all interactive and structural labels (nav,
  buttons, section eyebrows, product names, form placeholders). Body
  sentences and descriptive copy stay in normal case.
- Font sizes are small and restrained: most UI text sits between **9px and
  14px**. Large type is reserved for hero headings and countdown numerals,
  and even then uses `clamp()` to stay responsive rather than jumping to a
  conventional "hero" size.
- Line-height on body copy is loose — `1.8`–`1.9` — to keep the small
  monospace type readable and give it that letterpress-notes rhythm.

## 4. Layout & Structure

- **Sharp edges everywhere.** `border-radius: 0` is the default on every
  button, input, card, and container. The only rounded elements are
  literally circular controls (a 50%-radius play button, a status dot) or
  the floating "pill" music widget (`border-radius: 24px`) — rounding is
  reserved for small, physical-feeling controls, never for cards or panels.
- **Hairline borders**, 1px, in black or `--grey-light`, used to separate
  sections (footer top border, nav bottom border) and to outline inputs/
  buttons rather than using shadows.
- **No box-shadows, no gradients.** Depth comes from flat color contrast
  (black-on-white sections) and borders, not elevation effects.
- Grids are simple and CSS-Grid based: a 3-column product grid on desktop
  collapsing to 2 columns on tablet and 1 on mobile, with generous `gap`
  (24–40px). The nav uses a 3-column `1fr auto 1fr` grid to keep the brand
  mark perfectly centered regardless of what's in the side slots.
- Fixed top nav, 56px tall, white background, hairline bottom border,
  hamburger-triggered slide-in drawer (not a horizontal menu) for navigation
  — this holds even on desktop, reinforcing the minimal/uncluttered header.
- Full-bleed, high-contrast media sections: hero and countdown sections go
  edge-to-edge in solid black with centered content, functioning as visual
  "chapter breaks" between white catalogue sections.

## 5. Components

- **Buttons** (`.btn-primary`, countdown email button, etc.): solid black
  fill, white text, no border, no radius, uppercase tracked label, and the
  *only* hover feedback is an opacity dip (`opacity: 0.75–0.8` on hover,
  `transition: opacity 0.15s`). No color shift, no scale, no shadow.
- **Inputs**: transparent or white background, 1px solid border (black, or
  white-on-black for dark sections), no radius, uppercase tracked
  placeholder text, no focus glow — `outline: none` with the border doing
  the work.
- **Cards** (product cards): image first (4:3, `object-fit: cover`), then a
  tight info stack — name (uppercase, tracked), size/edition (muted grey),
  price. No card border or shadow; whitespace alone separates cards in the
  grid.
- **Modals**: centered, white, thin border, generous internal padding
  (40/36/32px), uppercase tracked `<h2>`, muted grey body copy, full-width
  black CTA button at the bottom.
- **Drawer / mobile nav**: slides in from the left (`left: -260px → 0`,
  `transition: left 0.3s ease`), full-height, white with a right hairline
  border, links stacked with hairline dividers between them, uppercase
  tracked labels, nested submenus expand via `max-height` transition with a
  rotating caret.
- **Floating music widget**: a small circular play/pause button
  (bottom-right, fixed) that reveals a pill-shaped label on hover/active
  state via opacity + translateX — the one place the site allows a soft,
  playful micro-interaction (a pulsing ring animation while "playing").
  It's a good reference for how to add *one* small delightful detail without
  breaking the otherwise austere system.
- **Lightbox**: near-black scrim (`rgba(0,0,0,0.92)`), image only, minimal
  close affordance top-right — treats artwork viewing like a gallery
  blackout room.

## 6. Motion

Motion is subtle, fast, and functional — never decorative:

- Page-to-page transitions: opacity + 6px translateY fade-in (`fadeIn 0.25s ease`).
- Hover states: opacity changes only (`0.15s`), no scale/color animation on
  buttons.
- A dedicated page loader (gold propeller-spin icon, `#d4af37`) enforces a **minimum show
  time (~1.8s)** even on fast loads, and cross-fades (`~600ms`) between
  pages — this is a deliberate pacing choice, not a spinner-until-ready
  pattern.
- Drawer and modal transitions use simple property transitions
  (`left`, `max-height`, `opacity`) with easing, never spring/bounce curves.

## 7. Imagery

- Photography/artwork is presented full-bleed and uncropped-feeling
  (`object-fit: cover` for heroes/hero media, `object-fit: contain` in the
  lightbox so nothing is cropped when a piece is actually being studied).
- Media containers default to a **black background** while loading/empty,
  so missing or loading imagery never shows as a jarring white gap.
- No filters, duotones, or color treatments are applied — images are shown
  as-shot; the black/white restraint lives in the UI chrome around them, not
  in the imagery itself.

## 8. Voice & Content Conventions

- The brand name is always written **"Fola Adeleke®"** with the registered
  trademark symbol in nav/footer/brand contexts.
- Copy is short and declarative: eyebrow labels like "STAY IN THE LOOP",
  "ALMOST THERE.", "FOLA ADELEKE'S NOTES" — terse, uppercase, tracked.
  Supporting body lines are lowercase/sentence-case and brief (one short
  sentence or two, e.g. "First access to every drop. Studio updates. Direct
  from Fola.").
- Primary navigation is intentionally small: **Home, Products (Prints with Editions beneath,
  Living Room), Artist, Press, Contact** — resist adding more top-level items;
  nest anything new under an existing group where possible.
- Footer is minimal: social links (Instagram, TikTok) + a single copyright
  line, muted grey, tiny type.

## 9. Email system

`newsletter-template.html` at the repo root is the authoritative
template and carries the full spec in its own header comment. Copy it
to `newsletter-issue-0NN.html`, fill the `[PLACEHOLDERS]` (square
brackets, so they can never be confused with Beehiiv's
`{{merge_tags}}`), delete blocks marked OPTIONAL, repeat those marked
REPEATABLE. This section is the summary; the template wins on any
disagreement.

**Type**

| Role | Face | Size | Tracking |
|---|---|---|---|
| Wordmark | Courier | 13px | 0.26em |
| Section label | Courier | 11px | 0.30em |
| Headline | Courier | 34px (26px mobile) | 0.16em |
| Sub-headline | Courier | 20px | 0.14em |
| Caption / numerals | Courier | 10–12px | 0.10–0.18em |
| Button | Courier | 13px | 0.18em |
| **Body copy** | **Helvetica/Arial** | **16px / 1.65** | — |

**Structure**

Preheader (write it as a real sentence — it is the second thing read),
header with wordmark left and issue label right, full-bleed hero with a
caption bar, headline and intro, repeatable numbered items, at most
**one** inverted black band, optional 3-up tile row, `— Fola`, footer
on `#f2f0ed`.

**Rules**

- 560px card on a `#faf9f7` ground; 32px side padding, 24px mobile
- Spacing on an 8px rhythm — 32 and 40 between sections. White space is
  not the same as air: faint text in a large gap reads as emptiness,
  not elegance
- Multi-column rows use **percentage widths, never fixed px**. Fixed
  columns distribute unevenly across images of differing aspect and the
  row ends up ragged with misaligned captions
- All padding inline; responsive breakpoint at 620px
- MSO/Outlook VML fallback on every CTA button
- **No web fonts.** Helvetica, Arial, Courier New and Georgia ship with
  every mail client; a Google Font silently falls back in Outlook and
  the Gmail app and breaks the rhythm

**Images**

Hero 1120px wide; 2-up tiles 720x900; 3-up tiles 480x600 — one shared
aspect ratio per row or the captions will not line up. Export
full-bleed from the masters in `images/prints/`. Never letterbox
artwork on white, and never point an email or a web page at a print
master — they run to 50 MB and beyond.

Every image must be **deployed before the send**. Email clients have no
site to be relative to, so all `src` values are absolute URLs and an
undeployed file is a broken box in the inbox.

**Dark work at small sizes.** Most pieces in the catalogue are more
than 85% near-black. Before putting one in a 3-up row, check it still
reads at 92px — what that row gets on a phone. If it does not, give it
a larger slot or pick a more graphic piece.

**Campaign emails** must not leak the answer or the mechanic in an
asset path, filename or alt text. Serve crops from a neutral directory.
A time-boxed offer must state its **real** deadline: if the landing
page enforces a fixed end instant, saying "24 hours" tells a late
opener they have longer than they do.

**The certificate email.** `coa-email.html` is the delivery email for
a certificate of authenticity, built on the newsletter template and
rendered by `scripts/render-coa-email.mjs` from the certificate HTML
itself — never hand-filled, and never committed once rendered, because
it carries the buyer's name against their edition. The template's
header comment is the full spec; this is the shape:

- Header with a `Certificate` label, full-bleed hero of the work with
  a caption bar, headline and intro, a bordered **certificate panel**
  that repeats the printed COA's hierarchy (numeral, rule, label/value
  grid), the one inverted band carrying the verify button, two short
  notes, `— Fola`, footer.
- The button goes to `folaadeleke.com/verify/<token>/`, the same URL
  the QR code on the print encodes. The renderer finds the token by
  matching work and edition against `verify/`, so the button cannot
  point at another buyer's certificate.

**Several certificates, one email.** A buyer who takes two or three
prints gets one email, not one per print. Pass `--certificate` once
per certificate, in the order the works should appear. The renderer
refuses different buyers, a repeated edition, or a fourth certificate.
What changes in the layout:

| Element | One certificate | Two or three |
|---|---|---|
| Header label | `Certificate` | `Certificates` |
| Hero | Full-bleed work, caption bar | One row of 4:5 tiles (`images/newsletter/coa/tiles/`), every work cropped to the same frame, 4px between, a caption per tile (`2026 · 5/15`) |
| Panel | One | One per certificate, 36px above the first, 24px between |
| Inverted band | One button, `View certificate` | Still one band; a button per certificate, labelled with the work |
| Copy | Singular | Plural: intro, shipping note, sign-off, footer line |

The template stays one file for both shapes. Copy that has to read
differently sits in `<!-- ONE:START -->` / `<!-- MANY:START -->`
pairs, and the tile, panel and button are marked `TILE`, `PANEL` and
`BUTTON` blocks the renderer repeats. When editing, keep each pair
together so neither shape drifts, and check a dark work still reads
in the 3-up row — 109px on a phone. The one-inverted-band rule holds
in both shapes and the renderer asserts it.

## 10. The prints page — "The Hang"

`prints/index.html` was rebuilt in September 2026 as one long gallery
wall walked left to right, replacing the one-at-a-time slideshow. The
markup is static and hand-editable; the script reads everything it
needs from the DOM.

**Structure.** Five rooms, each a `<section class="room">` with wall
text (numeral, name, one italic line, work count). A print is an
`<a class="hang">` inside its room carrying `data-title`,
`data-edition`, `data-sizes`, `data-aspect`, `data-shop` (omit it and
the work reads as sold out), optional `data-pair` (the "hangs well
with" slug) and `data-new`. The caption sits in a hidden `<p>`. The
`id` is the slug and doubles as the deep link: `/prints#anniversary`
opens that print. Plate numbers (`data-n`) run in catalogue order and
are shown in the detail view as `No. 11`.

**Price and Buy.** Every tombstone is always shown (it used to appear on
hover only, and not at all on phones). For a work with `data-shop` the
script rewrites it to "<edition> · From £<lowest size>" (e.g. "Edition of 15 · From £200") and hangs a
black Buy button under it, linking straight to the Shopify product. The
button is the `.hang`'s next sibling (a link can't nest inside the
`.hang` link), absolutely placed and re-placed on resize; True scale
hides it. The static tombstone still carries the largest size's price (A0), which is what
`scripts/check-shop.mjs` compares, so leave that markup as it is.

**To add a print:** run `scripts/hang-print.mjs` — it exports the web
JPEG to `images/prints/web/<slug>.jpg` (1400px long edge, quality 74;
never the master), writes the `.hang` block at the Entrance, moves the
previous Entrance work into the room you name, renumbers, re-flags the
three newest, exports its home page thumbnail and rebuilds the home
wall (§11), and updates this line and the sitemap. `--dry-run` first.
Create the Shopify product in the same job (spec in `CLAUDE.md`, "New
print"), so the Buy button never points at a 404. By hand, the same steps:
copy a `.hang` block into the right room, set `data-n` to the next
number and add `data-new="1"` (remove it from the oldest of the three
flagged). The floor plan, counts and the detail view pick it up.

**Rooms** (order on the wall): Entrance · I Her · II Love · III Family ·
IV The Function · V Heritage. The Entrance holds one work, the newest
drop (No. 70, Native Covenant, at the time of writing). When the
next print arrives it takes the Entrance and the previous one moves
into the room its subject belongs to, not to the end of the wall. Keep
`data-new="1"` on the three latest drops only.

**Hang rhythm.** `.tall` / `.mid` / `.wide` set the frame height from
the work's aspect; `.up` / `.down` nudge every other frame off the
centre line so the wall reads as a salon hang, not a strip.

**True scale.** The floor-plan bar toggles every frame to its real
paper size (A0 841×1189, A1 594×841, A2 420×594, A3 297×420 mm) against a 2040 mm
door drawn in each room, hung on a 1450 mm centre line. The detail
view's *On the wall* mode draws the same elevation with an 850 mm sofa
and dimension lines, 1 SVG unit = 1 mm. Square works (aspect 1) are printed
square, the short side of the A size squared (A0 841×841, A1 594×594,
A2 420×420 mm), and `sheetFor` draws them so, with no white borders;
other works are fitted inside A-series paper. `js/room-view.js` and
`ar-worker/` carry the same rule.

**Grid view.** A Wall / Grid switch (in the floor-plan bar, and in the
grid's own bar) shows the same works as a catalogue: one section per
room under its wall text, every print uncropped on a 4:5 mat from its
`images/prints/thumbs/` thumbnail, tombstone and "From £" beneath, Buy
on hover. Room filter chips and L / M / S density (3 / 4 / 6 across;
2 across on phones). It is built by the script from the `.hang`
blocks, so `hang-print.mjs` needs nothing extra. A tile opens the same
detail view; `/prints?view=grid` opens the grid and combines with the
deep link (`/prints?view=grid#anniversary`). Switching keeps your
place in both directions. The wall stays the default.

**Share this print.** Under the trust line in the detail view, and under
"See it on the wall" in the home page quick view: a joined chip row
(WhatsApp / Facebook / Instagram / X) and a "Copy link" text link. Markup
and behaviour live in `js/share.js` (`FA_SHARE`); each page only styles the
`.share-*` classes.
Every share points at `https://folaadeleke.com/prints/<slug>/` (with
`utm_source=<network>`), a small noindex page carrying that work's own
og:/twitter: title, caption and web JPEG, which forwards visitors to
`/prints#<slug>`. `/prints#slug` alone would preview as the generic Works card,
since crawlers never see the hash. The pages are generated by
`scripts/build-share-pages.mjs` (run by `hang-print.mjs`, checked by
`check-site.mjs`) and stay out of the sitemap. Instagram has no web share link:
on phones the chip opens the native share sheet, elsewhere it copies the link.
Each click sends a GA4 `share` event (`method`, `item_id` = slug, `where` =
`detail` or `quick_view`).

**In your room (AR).** The detail view's third mode puts the work on the
visitor's own wall at true size, using the same size chips and frame chips
(No frame / Black frame / White frame) as *On the wall*. Both chip rows show
in every mode; picking a size or frame from *Print* moves to *On the wall*. `js/room-view.js`
builds the model in the browser from the web JPEG (sheet, or a 20 mm black or
white moulding + 40 mm white mat, as a shallow box), so nothing is
pre-generated and `hang-print.mjs` needs nothing extra.

**Frames are a preview, never sold.** Whenever a frame is shown, say so
everywhere the buyer looks: a hairline-boxed "Frame not included" note under
Acquire and beside the 3D view, a "FRAME NOT INCLUDED" line on the elevation,
"print only · frame not included" in the Quick Look banner, and "print,
unframed" on the Android Buy button. Keep both frames monochrome; a wood or
colour finish would break the palette.
iPhone/iPad: AR Quick Look opens a vertical-plane-anchored USDZ, scaling
locked, with a Buy banner to the Shopify product. That USDZ comes from the
`fa-print-ar` Worker (`ar-worker/`), not the browser: Quick Look ignores
the banner on a `blob:` URL. Both the banner and the upright wall hang
(`rot` -90) were confirmed on an iPhone in December 2026. Android:
`<model-viewer>` WebXR (`ar-placement="wall"`, fixed scale) with a Buy
button over the camera. Desktop: a 3D preview on the `--floor` grey and a
QR code to `/prints?room=A2-black#slug` (or `-white`; the old `-framed`
still means black), which opens this mode on the
phone. Both libraries are vendored in `js/vendor/` and load only when the
mode opens. Events: `ar_view`, `ar_launch`, `ar_buy`. If Quick Look shows
the print lying flat or upside down on a wall, the fix is the default `rot`
in `ar-worker/src/index.js`; try values on a device with `?ar-rot=-90|90|0`.

**Reference objects are hairline grey (`#8f8f8f`), the print is black.**
That is the only hierarchy in the elevation; do not add colour or tone.

## 11. The home page — "The Drift Wall"

`index.html` was rebuilt in October 2026 as a full-screen takeover that
sells: every print on the wall, in columns that never stop moving,
alternate columns running up and down. It replaced the hero, statement,
featured strip and email band. The brief was conversion, so the wall is
the shop, not a backdrop.

**Every card is a product.** Title and "From £200" under each print, the
New / Sold out flag on it, and a click opens a quick view — size picker
with prices, a Buy button straight to the Shopify product, "See it on the
wall" to `/prints#slug`. *In your room* swaps the black image pane for the
same 3D view as the prints page (§10, `js/room-view.js`). Under the sizes, a
No frame / Black frame / White frame row draws the frame round the print in
the image pane (an outline round the white mat; the pane turns `#f4f4f4`
for black so the frame shows) and adds the boxed "Frame not included" note;
Buy then reads "Buy A2 print, unframed". Under Buy, an outlined **View on
your wall** button: on iPhone/iPad it opens AR Quick Look straight away at
the picked size and frame (`FA_ROOM.launch`, no 3D step); on Android and
desktop the image pane becomes the 3D view (Place on your wall / QR code).
On phones Buy and View on your wall stay pinned to the foot of the sheet.
"See it on the wall →" carries the size and frame to `/prints?wall=A2-black#slug`.
Not offered on sold-out works or product cards. Cmd/Ctrl-click still opens the print page. The
dock along the foot is the till: the print under the cursor with its
price, the 15% offer (opens the newsletter card), Shop all prints, the
trust line, and a pause button (motion over five seconds must be
pausable).

**Motion rules.** Columns cruise at 22–36px/s; a scroll or swipe pushes
them and decays back. Hovering or focusing a print eases its column to a
stop and dims the rest; an open quick view or newsletter card stops the
whole wall. Never let a print move away from someone reading it — that
is the conversion rule the motion serves. Under `prefers-reduced-motion`
the wall drifts at a third of the speed and ignores scroll pushes. The
statement plays for ~4.5s after the curtain, then steps off the art.

**The cards are generated.** They sit between `WALL:START` / `WALL:END`
as static HTML (crawlable, and the page degrades to a scrolling grid
without script), built from `prints/index.html` by
`scripts/build-home-wall.mjs`: New works first, then newest first. Do
not edit them by hand — edit the prints page and run the script;
`scripts/check-site.mjs` fails the commit if the two disagree.
Thumbnails are `images/prints/thumbs/<slug>.jpg`, 640px long edge
(`scripts/export-print-thumb.py`), because the wall shows ~20 prints at
once.

**Products ride the wall too.** Mama Comfort, the Propeller
wallpapers and the greeting cards sit just after `WALL:END` as hand-written `.card--product`
cards (`data-product="1"`), outside the generated block, so the build
script and the check leave them alone. They go to the top of the middle
columns ahead of the New works, wear a white mat, a black flag
(Pre-order / Digital / Cards) and a white one-line spec, and link straight to
their product page instead of opening the quick view; hovering one puts
its `data-cta` in the dock. Their images are 512×640 crops in
`images/home/`. To feature another product, add a card there; to retire
one, delete it.

**The nav carries two shop links**, Shop Prints and Shop Greeting Cards,
beside Basket. At 1000px and under they shorten to "Prints" and "Cards"
so both fit beside the brand.
Other site pages carry Shop Greeting Cards beside their own top-right link
(Contact or Prints), shortened to "Cards" at 768px and under.

**The newsletter card** waits 8s after the curtain (20s after the
Entrance), or exit intent, on the home page, holds while a print is open (`html.fa-hold-popup`), and
can be opened on request via `window.faNewsletter.open()` — see
`js/newsletter-popup.js`. It leads with one print from the Hang, whole
(never cropped) on the white card with a hairline and its title beneath,
and moves to the next of eight (the `ART` list) each time it is shown.

**Still house rules:** white nav, hairlines, no radius, no shadows, no
gradients. The quick view mounts the print on a white mat on black, as
the prints page does. The music widget sits above the dock.

**The Entrance** (added December 2026). The first home page view of a
browser session opens on one landscape print, full-bleed on black, with
the brand at the top, the title and edition (a link) in a corner, and a
gold propeller (`#d4af37`) with ENTER in white at the bottom centre.
That gold is the site's one deliberate exception to "no accent
colours", chosen by the artist in December 2026 to echo the gold in the
prints. Keep it to the propeller (here and on the page loader): do not
spread it to other UI. There is
no backing behind the propeller and ENTER, so it lands on the art: on
the lighter prints (At Ease, Life of a Masquerade) contrast at the
button's worst point drops to ~2–4:1. The propeller turns slowly while it waits; going in spins it up, fades
the print (~0.6s) and the wall is already moving underneath.

- *Ways in:* tap or click anywhere, scroll or swipe up, or press
  Enter, Space, Escape or ↓. The propeller is the visible cue, not the
  only door. Tapping the title goes in and opens that print's quick view
  (sizes and Buy). `enter_site` records the print and the method.
- *Who sees it:* once per browser session (session cookie `fa_entered`,
  listed on /privacy). Never for arrivals from a search engine or with
  ad / campaign tags (`utm_*`, `gclid`, `fbclid` and the like): they came
  for the shop, and Google counts a full-screen gate on mobile search
  arrivals as an intrusive interstitial.
- *Accessibility:* the dialog itself takes focus (no ring) so screen
  readers announce it; Tab loops between the title and the propeller;
  everything behind is `inert` until you are in.
- *Which print:* landscape prints only (wider than 1.2:1), in wall
  order, a new one every 3 days at UK midnight, the same for everyone.
  Always `object-fit: cover`, so phones get a centre crop; that was
  accepted on purpose. The list sits between `ENTRANCE:START` /
  `ENTRANCE:END` in the head and is written by
  `scripts/build-home-wall.mjs`, so hanging a landscape print adds it
  to the run (and shifts the schedule). `?entrance=YYYY-MM-DD` previews
  a date.
- *Image size:* full-bleed needs more than the 1400px web JPEG on retina
  desktops and on every phone (a portrait screen shows the print's full
  height, so its width runs to ~3,500 device pixels). Where a master
  allows, export `images/prints/large/<slug>.jpg` with
  `scripts/export-print-web.py <master> <out> 2400 80` and rerun
  `scripts/build-home-wall.mjs`; the page then picks it when the screen
  needs more than ~1,500px. Never upscale: a print with no bigger master
  stays on its web file.
- *It is the curtain:* while it shows, the propeller page loader is
  skipped and the wall waits for the visitor to go in. The "Layered
  memory" statement is not played after it (one introduction is
  enough), and the newsletter card waits 20s instead of 8s, timed from
  going in (`fa:entered`); exit intent also starts then. It sits above
  the cookie banner and music widget, so those appear once you are in.
- No JavaScript, no entrance: crawlers and no-JS visitors get the wall.

## 12. The Living Room

`/living-room` (October 2026) is a photographed room you shop by looking
around it, so a visitor sees Fola's work as things that live in a home
rather than items in a grid. It is the "Living Room" entry in the drawer;
`/products` stays as the plain list ("All products").

It launched as "World" at `/world` and was renamed in October 2026.
`world/index.html` is now a forwarding page (GitHub Pages has no server
redirects): it sends visitors to `/living-room` with any `#hash` or
`?query` kept, and its canonical points there. Keep it, because `/world`
was in the menu, the sitemap and shared links. The images stayed in
`images/world/`, including the share image `og-living-room.jpg`.

**The room is one image, everything you buy is a layer.** The plate
(`images/world/room-b-table.jpg`, 2688 × 1152, an AI render: `room-b.jpg`
with a live-edge coffee table and the I Do greeting card composited in) is the backdrop.
On top of it sit the real print files, mapped into each frame with a
CSS `matrix3d` and multiplied by a light map cut from the render
(`room-b-light-*.jpg`), so a swapped print takes on the room's sunlight.
The figure, phone, card box and greeting card are alpha cut-outs of the render, used
for the hover lift. The leaning rack is a feathered patch from an edited
render (`room-b-rack-patch.webp`). All coordinates are plate pixels in
`window.ROOM` in `living-room/index.html`; the engine is
`living-room/living-room.js`.

**Hover is the only colour the UI adds, and it isn't colour.** Hovering
dims the room to 52% black and lifts the object with a white glow plus a
white tag in the house style (Courier, hairline border, no radius). The
glow is white on purpose: gold was considered and rejected so the UI
stays monochrome (§2), and the room photo is the only thing in colour.

**More prints than frames.** Each wall frame holds a curated set of five
portrait prints (‹ › on hover; one frame changes every ~5s when nobody is
touching it and leaves alone a frame the visitor just chose). The rack
holds the twelve that aren't on the wall, including every landscape
print, and opens a flip-through with sizes and Buy. Wall prints link to
`/prints#slug`; products open a quick view that links to the full page.

**Motion.** The 21:9 room is wider than the screen: it drifts toward
the cursor, wanders end to end when the cursor rests, and holds still
while something is lit. Sunlight sweeps the wall (CSS) and dust turns in
the window light (canvas). On touch the room pans by swipe, pulsing dots
mark what's for sale, the first tap shows the tag and the second opens
it. `prefers-reduced-motion` stops the drift, sweep, dust and rehanging.

**Keeping it true.** Prices and copy in `living-room/living-room.js` mirror
`/prints` and `/products` and are not generated, so change both. A new
room is a new plate, its light maps and cut-outs, and a new `ROOM`
block; the engine does not change. The concept work, including the
front-on option A, is in `mockups/world-living-room/`.

## 13. Applying This System

When designing something new for Fola Adeleke (a page, email, product
graphic, or social asset), check it against this list:

1. Is it black, white, or a grey-on-white/grey-on-black variant only?
2. Is the typeface Courier New/monospace, with hierarchy coming from
   letter-spacing and uppercase rather than new fonts or heavy weights?
   (Email is the exception — body copy there is Helvetica/Arial; see §9.)
3. Are corners sharp (0 radius) except for genuinely circular/pill controls?
4. Is depth expressed with hairline borders and flat contrast, not shadows
   or gradients?
5. Do hover/transition effects stay subtle (opacity, transform, ~0.15–0.3s)
   rather than flashy?
6. Does copy stay terse, uppercase for labels, sentence-case and short for
   body text?
7. Does every piece of text clear WCAG AA (4.5:1) against the background
   it actually sits on — not against white?

If a new element fails more than one of these, it's off-brand — simplify it
back toward the system rather than adding a one-off exception.
