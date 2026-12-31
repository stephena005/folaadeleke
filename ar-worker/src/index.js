// fa-print-ar — wall-anchored USDZ models for AR Quick Look (iPhone, iPad).
//
//   GET /usdz/<slug>/<A0|A1|A2|A3>[-black|-white].usdz[?rot=-90|0|90|180]
//   GET /health
//
// -framed is the old name for -black and still answers (printed QR codes).
//
// Why a Worker: AR Quick Look only reads its Buy banner (the #checkoutTitle=…
// fragment) from a real https URL, not from a blob: URL built in the page,
// and folaadeleke.com is static. The page (js/room-view.js) links here and
// adds the banner fragment itself; this endpoint only builds the model.
//
// The model is built from the print's web JPEG on the live site, so a print
// hung with scripts/hang-print.mjs works once it is pushed. Sizes match the
// On the wall elevation in prints/index.html: A-series sheets, the image
// fitted inside, and with a frame a 20 mm black or white moulding, standing
// a few millimetres proud, round a 40 mm mat. Prints ship unframed; the
// frame is only a preview, and the page and Buy banner say so.
// Geometry is layered half a millimetre apart rather than drawn into one
// texture, because a Worker has no canvas; the JPEG goes in untouched.

const SHEETS = { A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420] };
// Sides of a square print (mm): 30, 24 and 20 inch squares; A3 is no longer sold
const SQUARE_SIDES = { A0: 762, A1: 610, A2: 508, A3: 297 };
const MAT = 40, MOULDING = 20, DEPTH_FRAMED = 30, DEPTH_BARE = 2, LIP = 6, LAYER = 0.5; // mm
// Near-square works printed square (data-square on prints/index.html): slug → share of the spare
// height trimmed off the top
export const SQUARE = { 'husband-and-wife': 0.5, 'throne': 0.6, 'bound': 0.78, 'on-point': 0.83, 'spotlight': 0.5, 'drowned-in-native': 0.5, 'funke-plays-the-harp': 0.5, 'right-of-way': 0.5, 'spray-life': 0.5, 'loud-celebration': 0.5, 'boy-dad': 0.5 };
const ROTATIONS = new Set([-90, 0, 90, 180]);
const ROUTE = /^\/usdz\/([a-z0-9][a-z0-9-]{0,79})\/(A[0123])(?:-(framed|black|white))?\.usdz$/;
// Moulding finishes: [linear diffuse rgb, roughness]
export const FRAMES = { black: [[0.012, 0.012, 0.012], 0.6], white: [[0.8, 0.8, 0.8], 0.7] };

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/health') return new Response('ok');
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const m = ROUTE.exec(url.pathname);
    if (!m) return new Response('Not found', { status: 404 });
    const rot = url.searchParams.has('rot') ? +url.searchParams.get('rot') : -90;
    if (!ROTATIONS.has(rot)) return new Response('Bad rot', { status: 400 });

    // The fragment never reaches us, so the cache key is just path + rot
    const key = new Request(url.origin + url.pathname + '?rot=' + rot);
    const cache = caches.default;
    const hit = await cache.match(key);
    if (hit) return hit;

    const [, slug, size, finish] = m;
    const frame = finish === 'framed' ? 'black' : finish || '';
    const img = await fetch(`${env.SITE || 'https://folaadeleke.com'}/images/prints/web/${slug}.jpg`, { cf: { cacheTtl: 3600 } });
    if (!img.ok) return new Response('No such print', { status: 404 });
    const jpeg = new Uint8Array(await img.arrayBuffer());
    const dims = jpegSize(jpeg);
    if (!dims) return new Response('Unreadable image', { status: 502 });

    const usdz = buildUSDZ({ jpeg, aspect: dims.width / dims.height, square: SQUARE[slug], size, frame, rot, title: titleFromSlug(slug) });
    const res = new Response(usdz, {
      headers: {
        'content-type': 'model/vnd.usdz+zip',
        'cache-control': 'public, max-age=86400',
        'x-robots-tag': 'noindex',
      },
    });
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  },
};

export function titleFromSlug(slug) {
  return slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// Width and height from a JPEG's SOF marker
export function jpegSize(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    }
    i += 2 + len;
  }
  return null;
}

// Same fit as WALL.sheetFor in prints/index.html
export function sheetFor(aspect, size, square) {
  const s = SHEETS[size] || SHEETS.A1, portrait = aspect < 1, q = SQUARE_SIDES[size] || SQUARE_SIDES.A1;
  // A square work is printed square, at SQUARE_SIDES
  if (square != null) {
    // texture coordinates of the part that shows; v = 0 is the bottom of the image
    const uv = aspect < 1
      ? { u0: 0, u1: 1, v0: 1 - (1 - aspect) * square - aspect, v1: 1 - (1 - aspect) * square }
      : { u0: (1 - 1 / aspect) / 2, u1: (1 + 1 / aspect) / 2, v0: 0, v1: 1 };
    return { w: q, h: q, iw: q, ih: q, uv };
  }
  if (Math.abs(aspect - 1) < 0.005) return { w: q, h: q, iw: q, ih: q };
  const w = portrait ? s[0] : s[1], h = portrait ? s[1] : s[0];
  let iw, ih;
  if (aspect < w / h) { ih = h; iw = h * aspect; } else { iw = w; ih = w / aspect; }
  return { w, h, iw, ih };
}

// ── Geometry (metres). The print faces +Z, upright on +Y, back on the wall at z = 0.
function rect(w, h, z, withUV, crop = { u0: 0, u1: 1, v0: 0, v1: 1 }) {
  const x = w / 2000, y = h / 2000, zz = z / 1000;
  // counter-clockwise seen from the front; USD UVs have v = 0 at the bottom
  return {
    points: [[-x, -y, zz], [x, -y, zz], [x, y, zz], [-x, y, zz]],
    normals: Array(4).fill([0, 0, 1]),
    uvs: withUV ? [[crop.u0, crop.v0], [crop.u1, crop.v0], [crop.u1, crop.v1], [crop.u0, crop.v1]] : null,
  };
}
// A box w × h (mm) centred on (cx, cy), from z0 to z1
function box(w, h, z1, cx = 0, cy = 0, z0 = 0) {
  const l = (cx - w / 2) / 1000, r = (cx + w / 2) / 1000, b = (cy - h / 2) / 1000, t = (cy + h / 2) / 1000;
  const z = z1 / 1000, o = z0 / 1000;
  const q = (pts, n) => ({ points: pts, normals: Array(4).fill(n), uvs: null });
  return [
    q([[l, b, z], [r, b, z], [r, t, z], [l, t, z]], [0, 0, 1]),
    q([[l, t, o], [l, t, z], [r, t, z], [r, t, o]], [0, 1, 0]),
    q([[l, b, o], [r, b, o], [r, b, z], [l, b, z]], [0, -1, 0]),
    q([[r, b, o], [r, t, o], [r, t, z], [r, b, z]], [1, 0, 0]),
    q([[l, b, o], [l, b, z], [l, t, z], [l, t, o]], [-1, 0, 0]),
    q([[l, b, o], [l, t, o], [r, t, o], [r, b, o]], [0, 0, -1]),
  ];
}
// The moulding's raised lip: four strips round the mat, standing LIP proud
function lip(W, H, z0) {
  const z1 = z0 + LIP, m = MOULDING;
  return [
    ...box(W, m, z1, 0, (H - m) / 2, z0), ...box(W, m, z1, 0, -(H - m) / 2, z0),
    ...box(m, H - 2 * m, z1, -(W - m) / 2, 0, z0), ...box(m, H - 2 * m, z1, (W - m) / 2, 0, z0),
  ];
}

const f6 = (n) => +n.toFixed(6);
const tup = (a) => '(' + a.map(f6).join(', ') + ')';
function mesh(name, quads, material) {
  const P = [], N = [], T = [], counts = [], idx = [];
  quads.forEach((q, k) => {
    q.points.forEach((p, i) => { P.push(tup(p)); N.push(tup(q.normals[i])); if (q.uvs) T.push(tup(q.uvs[i])); });
    counts.push(4); idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 3);
  });
  return `        def Mesh "${name}" (
            prepend apiSchemas = ["MaterialBindingAPI"]
        )
        {
            int[] faceVertexCounts = [${counts.join(', ')}]
            int[] faceVertexIndices = [${idx.join(', ')}]
            point3f[] points = [${P.join(', ')}]
            normal3f[] normals = [${N.join(', ')}] (
                interpolation = "vertex"
            )
${T.length ? `            texCoord2f[] primvars:st = [${T.join(', ')}] (
                interpolation = "vertex"
            )
` : ''}            uniform token subdivisionScheme = "none"
            rel material:binding = </Root/Materials/${material}>
        }
`;
}
function flat(name, rgb, roughness) {
  return `        def Material "${name}"
        {
            token outputs:surface.connect = </Root/Materials/${name}/Surface.outputs:surface>

            def Shader "Surface"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = ${tup(rgb)}
                float inputs:metallic = 0
                float inputs:roughness = ${roughness}
                token outputs:surface
            }
        }
`;
}

export function buildUSDA({ aspect, square, size, frame, framed, rot, title }) {
  const sh = sheetFor(aspect, size, square);
  const white = [0.92, 0.92, 0.92];
  if (framed && !frame) frame = 'black';
  if (frame && !FRAMES[frame]) frame = '';
  let parts = '', depth;
  if (frame) {
    const W = sh.w + 2 * (MAT + MOULDING), H = sh.h + 2 * (MAT + MOULDING);
    depth = DEPTH_FRAMED;
    parts += mesh('Moulding', [...box(W, H, depth), ...lip(W, H, depth)], 'Frame');
    parts += mesh('Mat', [rect(sh.w + 2 * MAT, sh.h + 2 * MAT, depth + LAYER)], 'White');
    parts += mesh('Sheet', [rect(sh.w, sh.h, depth + 2 * LAYER)], 'White');
    depth += 2 * LAYER;
  } else {
    depth = DEPTH_BARE;
    parts += mesh('Sheet', box(sh.w, sh.h, depth), 'White');
  }
  parts += mesh('Image', [rect(sh.iw, sh.ih, depth + LAYER, true, sh.uv)], 'Image');

  return `#usda 1.0
(
    customLayerData = {
        string creator = "folaadeleke.com fa-print-ar"
    }
    defaultPrim = "Root"
    metersPerUnit = 1
    upAxis = "Y"
)

def Xform "Root" (
    assetInfo = {
        string name = "${title.replace(/["\\]/g, '')}"
    }
    kind = "component"
)
{
    token preliminary:anchoring:type = "plane"
    token preliminary:planeAnchoring:alignment = "vertical"

    def Xform "Print"
    {
        float xformOp:rotateX = ${rot}
        uniform token[] xformOpOrder = ["xformOp:rotateX"]

${parts}    }

    def Scope "Materials"
    {
        def Material "Image"
        {
            token outputs:surface.connect = </Root/Materials/Image/Surface.outputs:surface>

            def Shader "Surface"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor.connect = </Root/Materials/Image/Texture.outputs:rgb>
                float inputs:metallic = 0
                float inputs:roughness = 0.9
                token outputs:surface
            }

            def Shader "UV"
            {
                uniform token info:id = "UsdPrimvarReader_float2"
                float2 inputs:fallback = (0, 0)
                string inputs:varname = "st"
                float2 outputs:result
            }

            def Shader "Texture"
            {
                uniform token info:id = "UsdUVTexture"
                asset inputs:file = @textures/print.jpg@
                float2 inputs:st.connect = </Root/Materials/Image/UV.outputs:result>
                token inputs:sourceColorSpace = "sRGB"
                token inputs:wrapS = "clamp"
                token inputs:wrapT = "clamp"
                float3 outputs:rgb
            }
        }

${flat('White', white, 0.9)}
${frame ? flat('Frame', FRAMES[frame][0], FRAMES[frame][1]) : ''}    }
}
`;
}

export function buildUSDZ(opts) {
  return zipStored([
    { name: 'model.usda', data: new TextEncoder().encode(buildUSDA(opts)) },
    { name: 'textures/print.jpg', data: opts.jpeg },
  ]);
}

// ── An uncompressed zip whose file data start on 64-byte boundaries (USDZ) ──
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zipStored(files) {
  const parts = [], central = [], enc = new TextEncoder();
  let offset = 0;
  for (const { name: n, data } of files) {
    const name = enc.encode(n), crc = crc32(data);
    let extra = (64 - ((offset + 30 + name.length) % 64)) % 64;
    if (extra && extra < 4) extra += 64; // an extra field needs its 4-byte header
    const h = new Uint8Array(30 + name.length + extra), dv = new DataView(h.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true);
    dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true);
    dv.setUint16(26, name.length, true); dv.setUint16(28, extra, true); h.set(name, 30);
    if (extra) { dv.setUint16(30 + name.length, 0xfa00, true); dv.setUint16(32 + name.length, extra - 4, true); }
    const cd = new Uint8Array(46 + name.length), cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true); cd.set(name, 46);
    parts.push(h, data); central.push(cd); offset += h.length + data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + cdSize + 22);
  let p = 0;
  for (const a of [...parts, ...central, end]) { out.set(a, p); p += a.length; }
  return out;
}
