# Print AR worker (`fa-print-ar`)

Builds the wall-anchored USDZ that AR Quick Look opens when someone on an
iPhone or iPad taps **Place on your wall** in the `/prints` detail view
("In your room", `js/room-view.js`).

```
GET /usdz/<slug>/<A0|A1|A2|A3>[-black|-white].usdz[?rot=-90|0|90|180]
GET /health
```

- **Why a Worker.** Quick Look only shows its Buy banner when the model is a
  real https URL with the banner in its `#fragment`. A model built in the
  page has a `blob:` URL, and Quick Look silently drops the banner. The
  page adds the fragment; this endpoint only builds the model.
- **Source.** `SITE/images/prints/web/<slug>.jpg`, so a print works once it
  is pushed. Its size is read from the JPEG; the A-series fit and the frame
  (20 mm black or white moulding standing 6 mm proud, 40 mm mat) match the
  *On the wall* elevation. `-framed` is the old name for `-black` and still
  answers, for QR codes already out there. Frames are a preview only: the
  page puts "frame not included" in the Buy banner.
- **Domain.** Served at `ar.folaadeleke.com` (a Worker custom domain on the
  Cloudflare zone), because Quick Look shows the model's host to the buyer.
  The workers.dev address still answers but the site doesn't use it.
- **Cache.** Each model is cached at the edge for a day (path + `rot`).
- **Orientation.** `rot` (default -90) turns the print so it hangs upright
  on the wall in Quick Look (confirmed on an iPhone, December 2026). If a
  future iOS changes that, change the default here.

Android and the desktop 3D preview don't use this: they build a GLB in the
browser, which `<model-viewer>` loads from a blob URL without trouble.

```bash
cd ar-worker
npm test          # no dependencies
npx wrangler deploy
```
