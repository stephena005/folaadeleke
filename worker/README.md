# Subscriber discount worker

Issues a **single-use Shopify discount code, valid 24 hours**, to a newsletter
subscriber who taps *Claim Your Code* in the welcome email.

The code is minted **on the click**, not at signup, so there is no race with
beehiiv's automation and no beehiiv webhook tier required. Only subscribers who
actually engage generate a code, which keeps Shopify → Discounts clean.

```
welcome email  →  /claim/?e={{email}}&c=<secret>  →  this Worker
                                                       ├─ Shopify: discountCodeBasicCreate (startsAt/endsAt, usageLimit 1)
                                                       └─ KV: one code per email, ever
                        ← { code, expiresAt } → claim page shows code + countdown
                                              → shop.folaadeleke.com/discount/<CODE>
```

## Pieces

| Path | What it is |
|---|---|
| `worker/src/index.js` | The Worker: `POST /claim`, `GET /health`, nightly cleanup cron |
| `claim/index.html` | Static claim page on folaadeleke.com (code / expired / error states) |
| `welcome-email.html` | Carries the *Claim Your Code* button (secret placeholder, tracked) |
| `worker/configure.mjs` | Fills in deploy-time config; renders the email with the secret |

## Setup

**1. Shopify custom app** — Admin → Settings → Apps and sales channels → Develop
apps → Create an app. Under Admin API scopes, tick `write_discounts` (and
`read_discounts`, needed by the cleanup cron). Install it and copy the Admin API
access token.

**2. KV namespace**

```sh
cd worker
npm install
npx wrangler kv namespace create CLAIMS
```

**3. Fill in the config** — one command, rather than hand-editing three files:

```sh
npm run configure -- \
  --shop <name>.myshopify.com \
  --kv <id from step 2> \
  --worker-url https://<worker>.<subdomain>.workers.dev
```

That writes the KV id and `SHOPIFY_SHOP` into `wrangler.toml`, `WORKER_ENDPOINT`
into `claim/index.html`, and renders `welcome-email.rendered.html` at the repo
root with a freshly generated `CLAIM_SECRET`. It prints the secret — you need it
for step 4.

Live, the Worker answers at `https://claim.folaadeleke.com` (a custom domain
on the Cloudflare zone, declared in `wrangler.toml`); `workers_dev` stays on so
links already sent to the workers.dev address keep working.

Every flag is optional, so you can run it as the values arrive and it will report
what is still unset. This matters for `--worker-url`: the `workers.dev` origin
depends on your account subdomain, so if you do not know it yet, configure the
worker side first, deploy, then re-run with the URL the deploy printed.

```sh
npm run configure -- --kv <id>                       # now
npm run configure -- --worker-url https://...        # after the first deploy
```

The rendered email is only regenerated when you pass `--secret` or when no
rendered file exists — a partial re-run will not silently mint a new secret and
invalidate the one you have already deployed.

`--shop` must be the `*.myshopify.com` **admin** domain. The storefront domain
(`shop.folaadeleke.com`) is rejected — the Admin API does not answer on it.

> **This repository is public and GitHub Pages serves its root.** Anything
> committed here is readable at `folaadeleke.com/<path>`. That is why the secret
> only ever lands in `welcome-email.rendered.html`, which is gitignored — the
> tracked `welcome-email.html` keeps the `REPLACE_WITH_CLAIM_SECRET` placeholder.
> Commit `wrangler.toml` and `claim/index.html`; never the rendered email.

**4. Secrets**

```sh
npx wrangler secret put SHOPIFY_ADMIN_TOKEN      # shpat_... from step 1
npx wrangler secret put CLAIM_SECRET             # the value step 3 printed
npx wrangler secret put BEEHIIV_API_KEY          # optional
npx wrangler secret put BEEHIIV_PUBLICATION_ID   # optional, pub_...
```

`CLAIM_SECRET` is the `?c=` value in the welcome-email link. It stops drive-by
traffic on `/claim/`; it is **not** a per-subscriber proof — the one-code-per-email
KV guard and `usageLimit: 1` are what bound abuse (see *Trade-offs*).

The two beehiiv values are optional. Set both and the Worker will only mint for
addresses that are active subscribers; leave them unset and any well-formed
address that has the campaign secret gets one code.

**5. Deploy**

```sh
npx wrangler deploy
```

**6. Wire up the front end** — step 3 already set `WORKER_ENDPOINT` and rendered
the email. Paste `welcome-email.rendered.html` into beehiiv as the welcome email.

> **Verify before sending:** the email link uses `{{email}}` as beehiiv's merge
> tag. Confirm that syntax in your beehiiv account — send yourself a test and
> check the rendered link — because a tag that does not interpolate sends every
> subscriber to the same broken claim.

## Config (`wrangler.toml` `[vars]`)

| Var | Default | Notes |
|---|---|---|
| `DISCOUNT_PERCENTAGE` | `15` | Percent off, whole number. Must match the rate stated in welcome-email.html |
| `DISCOUNT_HOURS` | `24` | Length of the window |
| `CODE_PREFIX` | `FA-WELCOME-` | Also how the cleanup cron identifies its own codes |
| `SHOPIFY_API_VERSION` | `2026-07` | Supported until 2027-07-16. Bump deliberately; check the mutation shapes when you do |
| `ALLOWED_ORIGIN` | `https://folaadeleke.com` | CORS |

## Behaviour

- **First claim** → new code, 24h from now, `usageLimit: 1`.
- **Re-click inside the window** → the *same* code and the remaining countdown.
  Safe to reopen the email on another device.
- **Re-click after it lapses** → the expired state. No second code: the KV entry
  outlives the discount by 180 days.
- **Nightly at 02:15 UTC** → expired codes carrying `CODE_PREFIX` are deleted
  from Shopify. Hand-made admin codes are never touched.

## Trade-offs, stated plainly

- **The campaign secret is shareable.** Anyone who forwards the email link hands
  over a working claim URL. The damage is bounded — one code per email address
  ever, one use per code, 24h life — but a determined farmer with throwaway
  addresses can mint codes. Set `BEEHIIV_API_KEY`/`BEEHIIV_PUBLICATION_ID` to
  close that: then the address has to be an active subscriber first.
- **IP rate limiting is coarse** (8 attempts/hour/IP via KV). KV is eventually
  consistent, so treat it as friction, not a hard gate.
- **The 24h starts at click.** If you need it to start at signup, that is the
  webhook design instead, and it needs beehiiv webhook access plus a delay step
  in the automation to avoid the send race.

## Checks

The claim logic is covered by a dependency-free test that stubs KV and the
Shopify API — first claim, re-click inside the window, expiry, bad secret, rate
limit, and the cleanup filter:

```sh
npm test
```

Against a real deploy:

```sh
curl https://<worker>/health

curl -X POST https://<worker>/claim \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","c":"<CLAIM_SECRET>"}'
```

Then confirm in Shopify → Discounts that the code exists with the right end
date, and that `shop.folaadeleke.com/discount/<CODE>` applies at checkout.
Run `npx wrangler tail` while testing to see errors.

**API shapes to verify against current docs** — `discountCodeBasicCreate`,
`discountCodeDelete`, the `codeDiscountNodes(query: "status:expired")` filter,
and beehiiv's `/v2/publications/{id}/subscriptions/by_email/{email}`. These are
written from the documented shapes at time of writing; Shopify moves API
versions quarterly.

---

# Abandoned checkout offer (`src/comeback.js`)

Hourly, the Worker finds checkouts **left untouched for 24 hours** that hold at
least one print, and emails the customer a code for **10% off prints only**.

```
cron :07 hourly → Shopify abandonedCheckouts (updated 24–30h ago, not recovered)
                    ├─ skip: completed · ordered since · no marketing consent
                    │        no print in it · already offered this address (KV, 365d)
                    ├─ discountCodeBasicCreate  FA-BACK-XXXXXXXX
                    │     10%, Prints collection only, combinesWith nothing,
                    │     locked to that customer, usageLimit 1, 48h
                    └─ Resend → email with the code and a link that applies it
                                and reopens their saved checkout
```

The code **cannot be combined with any other discount**: order, product and
shipping combinations are all off. Shopify only stacks two discounts when both
allow it, so this one never stacks, welcome codes included.

## Setup

1. **Scopes.** Add `read_orders`, `read_customers` and `read_products` to the
   custom app that issued `SHOPIFY_ADMIN_TOKEN` (it already has
   `write_discounts`/`read_discounts`), then reinstall it. Abandoned checkouts
   sit under `read_orders`; email and consent are protected customer data, so
   Shopify may ask you to confirm the app's access to customer fields.
2. **Resend.** Add `send.folaadeleke.com` as a sending domain (EU region) and
   publish the SPF/DKIM records it gives you. Then:
   ```sh
   npx wrangler secret put RESEND_API_KEY
   ```
3. **Test against yourself first.** Set the allowlist as a secret (it holds
   email addresses, and this repo is public), then set
   `COMEBACK_ENABLED = "true"` in `wrangler.toml`:
   `npx wrangler secret put COMEBACK_ALLOWLIST` (enter your address).
   Deploy, abandon a checkout containing a print (opted in to marketing), and
   wait 24h. Or temporarily set `COMEBACK_DELAY_HOURS = "1"`.
   Confirm: the email arrives, the button lands in checkout with the code
   applied, the code refuses a second discount, and it is refused on a
   non-print item.
4. **Go live.** Set `COMEBACK_DELAY_HOURS` back to `"24"`, then
   `npx wrangler secret delete COMEBACK_ALLOWLIST`, and deploy.
5. **Shopify's own abandoned checkout email** (Marketing → Automations) is
   separate. Either turn it off, or leave it as an earlier, no-discount
   reminder; the two do not know about each other.

## Config (`wrangler.toml`)

| Var | Default | Notes |
|---|---|---|
| `COMEBACK_ENABLED` | `false` | Nothing runs until `"true"` |
| `COMEBACK_ALLOWLIST` | unset (secret) | Comma-separated; when set, only these addresses get the email. Unset = everyone |
| `COMEBACK_PERCENTAGE` | `10` | |
| `COMEBACK_DELAY_HOURS` | `24` | Measured from the checkout's last update |
| `COMEBACK_LOOKBACK_HOURS` | `6` | A missed or capped run catches up within this window |
| `COMEBACK_HOURS` | `48` | Code lifetime from send; the email states the exact UK time |
| `COMEBACK_MAX_PER_RUN` | `15` | Keeps a run inside the Worker subrequest limit |
| `COMEBACK_REQUIRE_CONSENT` | `true` | Only customers subscribed to email marketing |
| `PRINTS_COLLECTION_ID` | Prints | Which products the code applies to, and which checkouts qualify |
| `COMEBACK_FROM` / `COMEBACK_REPLY_TO` | `hello@send.` / `hello@` | From must be on the Resend-verified domain (`send.folaadeleke.com`); replies go to `hello@folaadeleke.com` |

`/health` reports `lastComeback` (counts sent, failed and skipped by reason).
The nightly sweep deletes expired `FA-BACK-` codes alongside `FA-WELCOME-`.

## Trade-offs

- **Consent gate cuts volume.** A discount email is marketing. Under PECR the
  safe basis is that the customer ticked marketing consent at checkout; soft
  opt-in for an unfinished sale is arguable. Most abandoned checkouts are not
  opted in, so expect a minority to qualify. `COMEBACK_REQUIRE_CONSENT=false`
  exists but is a legal call, not a technical one.
- **Checkouts only.** Shopify only knows the address once it is typed at
  checkout. Baskets abandoned before then get nothing.
- **Once per address, ever** (365-day KV memory), so nobody learns to abandon
  for 10%.
- **A failed send deletes its code** and the checkout is retried next hour
  while it is still in the lookback window.

# Welcome-code expiry reminder

`src/reminder.js`. One email, a few hours before a claimed welcome code lapses,
only if the code is still unused.

```
POST /claim  ──►  new code  ──►  KV  remind:<expiresAt>:<sha256(email)>  (TTL: expiry + 1h)

cron :37 hourly
  └─ codes expiring in ≤ REMINDER_LEAD_HOURS (12) and ≥ REMINDER_MIN_HOURS (1)
       ├─ opted out via /unsubscribe?        → drop
       ├─ Shopify asyncUsageCount > 0?       → drop (already used)
       ├─ beehiiv status not "active"?       → drop
       └─ Resend → one email, Idempotency-Key reminder-<code>
```

The queue entry is deleted once handled, so there's one reminder per code at most. A
Shopify/beehiiv outage or a Resend failure leaves it queued for the next hour,
until the 1-hour floor.

**Why beehiiv is required here.** `/claim` accepts whatever address is typed,
so without the subscriber check, anyone holding the (shareable) claim link could
make us email a stranger. The reminder refuses to run without
`BEEHIIV_API_KEY` + `BEEHIIV_PUBLICATION_ID`. Setting them also switches on the
active-subscriber check at claim time (see *Trade-offs* above).

**Unsubscribe.** Every reminder carries a signed `/unsubscribe?e=&t=` link plus
RFC 8058 one-click headers. GET shows a confirm button (link scanners can't
unsubscribe anyone); POST records a local opt-out in KV and unsubscribes the
address in beehiiv (`PATCH /v2/publications/{id}/subscriptions/by_email/{email}`
with `{ "unsubscribe": true }`; confirm that call against beehiiv's API reference
before enabling). Tokens are HMACs under `UNSUBSCRIBE_SECRET`, a separate secret,
because `CLAIM_SECRET` sits in every welcome email.

**Data.** The plain-text address is kept in KV only until the code expires (+1h).

## Turning it on

```sh
npx wrangler secret put BEEHIIV_API_KEY
npx wrangler secret put BEEHIIV_PUBLICATION_ID     # pub_...
openssl rand -hex 32 | npx wrangler secret put UNSUBSCRIBE_SECRET
```

Then in `wrangler.toml` set `REMINDER_ENABLED = "true"` with
`REMINDER_ALLOWLIST = "you@example.com"`, deploy, claim a code with that address and
wait for the :37 run once it has ≤12h left (or temporarily set
`REMINDER_LEAD_HOURS = "24"`). Check `GET /health` → `lastReminder`, then
empty the allowlist and deploy again. Only codes claimed while enabled are
queued: codes minted earlier never get a reminder.

---

# Instagram sign-up form → beehiiv

The sign-up form on the Instagram profile is a **Meta lead form**. Its signups
land in Meta's Leads Center and nowhere else, so they never reached beehiiv or
its welcome automation. `src/meta-leads.js` closes that gap.

```
cron :22 and :52 → Graph API  /{page}/leadgen_forms → /{form}/leads (created after `since`)
                     └─ each new lead, oldest first:
                          beehiiv POST /subscriptions  (reactivate_existing, no beehiiv welcome,
                                                        utm_source instagram|facebook, utm_medium lead_form)
                          beehiiv POST /subscriptions/{id}/tags  ["instagram"]
                            → the welcome automation's "tag added: instagram" trigger sends "You're In."
```

- **Polling, not Meta's webhook.** A leadgen webhook only delivers real leads to
  an app in Live mode (app review). Reading your own Page's leads with a Page
  token works with the app left in Development mode. Cost: up to 30 minutes'
  delay before the welcome.
- **The tag sends the welcome**, not beehiiv's signup trigger, so the welcome
  automation needs the `instagram` "tag added" trigger (added 16 Dec 2026).
  The automation is enter-once, so a lead who is already a subscriber and had
  the welcome doesn't get it again.
- **Nothing is lost on a failure.** `meta:leads-since` only advances past leads
  that were created and tagged; a beehiiv or Graph error leaves it put and the
  next run retries. `lead:<id>` (30 days) stops repeats. A lead with no usable
  email (Meta's test leads) is recorded and skipped.
- **First run** starts from `LEADS_SINCE` (just before the last manual import),
  so leads that arrived after that export are picked up. Leads already imported
  and tagged are harmless: re-adding a tag doesn't fire the trigger.

## Turning it on

1. **Meta app.** developers.facebook.com → Create app → type *Business*, owned
   by the Fola Adeleke business. Leave it in Development mode.
2. **Page token.** In Graph API Explorer pick that app, *Get Page Access Token*
   for the Page linked to the Instagram account, with `leads_retrieval`,
   `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata` and
   `pages_manage_ads` (Meta has changed the exact list before; if a call below
   says a permission is missing, add it). Exchange it for a long-lived token
   in the Access Token Debugger (*Extend Access Token*), then call
   `GET /me/accounts` with the long-lived user token: the Page token in that
   response does not expire.
3. **Leads access.** Business Settings → Integrations → Leads Access: the app
   (or the person who made the token) must be allowed.
4. **Check it reads.** In Graph API Explorer with the Page token:
   `GET /{page-id}/leadgen_forms` should list the Instagram form, and
   `GET /{form-id}/leads` its leads. If the Instagram form is not listed there,
   put its id in `META_FORM_IDS`.
5. **Worker.**
   ```sh
   npx wrangler secret put META_PAGE_TOKEN
   ```
   Set `META_PAGE_ID` and `LEADS_ENABLED = "true"` in `wrangler.toml`, deploy,
   and after the next :22 or :52 check `GET /health` → `lastLeads`
   (`forms`, `found`, `added`, `failed`, `error`).
6. **Test end to end.** Submit the Instagram form with an address you control.
   Within 30 minutes it should be a beehiiv subscriber tagged `instagram`, with
   the welcome sent.

The token stops working if the person who made it loses their Page role or
changes their Facebook password. `lastLeads.error` then shows a Graph 190
error: make a new token (step 2) and `wrangler secret put` it again.

---

# Newsletter sign-up form (`src/subscribe.js`)

`/newsletter.html` posts to `POST /subscribe`, which creates the beehiiv
subscriber with first name, surname and, optionally, phone and SMS consent.
It uses the `BEEHIIV_API_KEY` and `BEEHIIV_PUBLICATION_ID` secrets already set
above, and the beehiiv custom fields **First Name, Last Name, Phone, SMS
Consent** (beehiiv silently drops names it doesn't know).

- An **SMS Consent** value (timestamp and wording version) is the only record
  that someone agreed to texts. A phone number without it must not be texted.
- beehiiv does not send the texts. Whatever does must honour STOP.
- An existing subscriber only has empty fields filled.
- New subscribers are tagged `website`. If the welcome doesn't arrive on a test
  sign-up, add a "tag added: website" trigger to the welcome automation.

Deploy the Worker **before** the page reaches `main`, or sign-ups fail.

---

# Find your certificate (`src/certificates.js`)

`/verify/` posts an email address to `POST /certificates`. If certificates were
issued to it, Resend emails the `/verify/<token>/` links there. The page gets the
same answer either way. Limits: 8 requests per IP per hour; per address, one
email per 15 minutes and four a day. Needs the `RESEND_API_KEY` secret set
above; `CERT_FROM` and `CERT_REPLY_TO` override the sender.

The lookup is `cert:<sha256 of address>` in the `CLAIMS` KV namespace. Build it
from the repo root, on the machine that holds `back-office/`:

```sh
npm run cert-index -- --list <csv>            # check: shows certificates nobody can find
npm run cert-index -- --list <csv> --upload
```

The CSV needs `email` plus `tokens` (space separated) or `email_html`; a send-coa
list works as it is. Add `--prune` to remove addresses that are not in the lists
given, so pass every list with it. To go live: `npm run deploy`, upload the
index, then merge the page to `main`.
