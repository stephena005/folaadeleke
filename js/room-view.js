/* In your room — a print at its real size on the visitor's own wall.
 *
 * Used by the detail view on /prints (the "In your room" mode). Nothing is
 * pre-generated: the model is built here, in the browser, from the print's
 * web JPEG, the sheet size and the frame choice, so a print hung with
 * scripts/hang-print.mjs works the moment it is on the wall.
 *
 *   - One front texture (sheet, or moulding + mat + sheet) drawn on a canvas.
 *     Two frames: black or white moulding. Prints never ship framed, so
 *     whenever a frame is shown the panel, the Buy button and the Quick Look
 *     banner all say the frame is not included.
 *   - A GLB (a shallow box, front face textured) for the 3D preview in
 *     <model-viewer> and for AR on Android (WebXR, ar-placement="wall").
 *   - iPhone/iPad: a link to the fa-print-ar Worker (ar-worker/), which
 *     builds a wall-anchored USDZ for AR Quick Look. It has to be a real
 *     https URL: Quick Look ignores the Buy banner on a blob: URL.
 *   - Desktop: a QR code that opens the same print, size and frame on a phone.
 *
 * Sizes are millimetres throughout and metres in the models (1 unit = 1 m),
 * so AR shows the true size; scaling is switched off in both viewers.
 *
 * Used by /prints (detail view) and the home page quick view. Base styles
 * are injected here, first in <head>, so each page can lay them out its own way.
 *
 * Public API (window.FA_ROOM):
 *   launch(spec)            iPhone/iPad only: open Quick Look straight away (no 3D
 *                           step), from a tap. Returns false where it can't, so
 *                           the caller falls back to show().
 *   show(container, spec)   spec = { slug, title, img, edition, shop, sold, size,
 *                                    price, frame ('' | 'black' | 'white'; framed: true
 *                                    means black), and sheet {w,h,iw,ih,label} or aspect }
 *   hide()
 *   sheetFor(aspect, size)  the A-series fit, as WALL.sheetFor on /prints
 */
(function () {
  'use strict';

  var MV_SRC = '/js/vendor/model-viewer.min.js';
  var QR_SRC = '/js/vendor/qrcode.js';
  var USDZ_ENDPOINT = 'https://ar.folaadeleke.com/usdz/';
  var MAT = 40, MOULDING = 20;              // mm — same as WALL in prints/index.html
  var DEPTH_FRAMED = 30, DEPTH_BARE = 2;    // mm
  var MAX_TEX = 2048;                       // px, long edge of the front texture
  // Moulding on the canvas (sRGB) and on the box edges (linear), per frame
  var FRAMES = {
    black: { face: '#111', line: null, edge: [0.012, 0.012, 0.012] },
    white: { face: '#e4e4e4', line: '#b8b8b8', edge: [0.8, 0.8, 0.8] }
  };
  var NOT_INCLUDED = 'Frame not included. Prints ship unframed; the frame is a preview.';

  // ?ar-rot=<-90|0|90|180> passes through to the Worker, for checking the
  // Quick Look wall orientation on a device (the Worker defaults to -90).
  var AR_ROT = new URLSearchParams(location.search).get('ar-rot');

  var anchorTest = document.createElement('a');
  var QUICK_LOOK = !!(anchorTest.relList && anchorTest.relList.supports && anchorTest.relList.supports('ar')) &&
                   !/\bGSA\//.test(navigator.userAgent);
  var TOUCH = window.matchMedia('(pointer: coarse)').matches;

  var SHEETS = { A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420] };
  // Sides of a square print (mm): 30, 24 and 20 inch squares; A3 is no longer sold
  var SQUARE_SIDES = { A0: 762, A1: 610, A2: 508, A3: 297 };
  // square: null, or for a near-square work printed square the share of spare height trimmed off the top
  function sheetFor(aspect, size, square) {
    var s = SHEETS[size] || SHEETS.A1, portrait = aspect < 1;
    // A square work is printed square, at SQUARE_SIDES
    if (square != null || Math.abs(aspect - 1) < 0.005) {
      var crop = square == null ? null : aspect < 1 ? { x: 0, y: (1 - aspect) * square, w: 1, h: aspect } : { x: (1 - 1 / aspect) / 2, y: 0, w: 1 / aspect, h: 1 };
      var q = SQUARE_SIDES[size] || SQUARE_SIDES.A1;
      return { w: q, h: q, iw: q, ih: q, crop: crop, label: size + ' square · ' + q + ' × ' + q + ' mm' };
    }
    var w = portrait ? s[0] : s[1], h = portrait ? s[1] : s[0], iw, ih;
    if (aspect < w / h) { ih = h; iw = h * aspect; } else { iw = w; ih = w / aspect; }
    return { w: w, h: h, iw: iw, ih: ih, label: size + ' · ' + w + ' × ' + h + ' mm' };
  }

  // Base styles: monochrome, hairlines, Courier inherited from the page
  var css = document.createElement('style');
  css.textContent =
    '.ar-view{display:flex;flex-direction:column;gap:16px;height:100%;min-height:0}' +
    '.ar-model{position:relative;flex:1;min-height:0;background:#f4f4f4;border:1px solid #eee;display:flex;align-items:center;justify-content:center}' +
    '.ar-model model-viewer{width:100%;height:100%;background:#f4f4f4;--poster-color:transparent;--progress-bar-color:#000;--progress-bar-height:1px}' +
    '.ar-loading{font-size:9px;letter-spacing:.25em;text-transform:uppercase;color:#6f6f6f}' +
    '.ar-side{display:flex;flex-direction:column;gap:16px}' +
    '.ar-cta{font-family:inherit;background:#000;color:#fff;border:1px solid #000;border-radius:0;padding:13px;font-size:10px;letter-spacing:.2em;text-transform:uppercase;cursor:pointer;transition:opacity .15s}' +
    '.ar-cta:hover{opacity:.75}' +
    '.ar-cta[hidden],.ar-qr[hidden]{display:none}' +
    '.ar-note{font-size:9px;letter-spacing:.12em;line-height:1.9;color:#6f6f6f}' +
    '.ar-note:empty{display:none}' +
    '.ar-disclaimer{font-size:9px;letter-spacing:.12em;line-height:1.8;color:#000;border:1px solid #000;padding:8px 10px}' +
    '.ar-disclaimer[hidden]{display:none}' +
    '.ar-qr svg{display:block;width:148px;height:148px;padding:12px;border:1px solid #000;background:#fff;box-sizing:content-box}' +
    '.ar-qr p{margin-top:14px;font-size:9px;letter-spacing:.08em;line-height:1.8;color:#6f6f6f}' +
    '.ar-qr b{display:block;font-weight:normal;color:#000;letter-spacing:.25em;text-transform:uppercase;margin-bottom:6px}' +
    '.ar-overlay-buy{display:none;position:absolute;left:50%;bottom:32px;transform:translateX(-50%);background:#000;color:#fff;padding:13px 22px;font-family:\'Courier New\',Courier,monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;text-decoration:none;white-space:nowrap}' +
    'model-viewer[ar-status="session-started"] .ar-overlay-buy:not([hidden]){display:block}' +
    '@media (max-width:900px){.ar-view,.ar-side{gap:8px}.ar-qr svg{width:96px;height:96px}}';
  document.head.insertBefore(css, document.head.firstChild);

  function sizeURL(shop, s) { return shop + (shop.indexOf('?') < 0 ? '?' : '&') + 'size=' + encodeURIComponent(s); }
  function track(name, params) { if (typeof window.gtag === 'function') window.gtag('event', name, params); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }

  // ── Loading ────────────────────────────────────────────────
  var mvReady = null, qrReady = null;
  function loadModelViewer() {
    if (!mvReady) mvReady = import(MV_SRC).then(function () { return customElements.whenDefined('model-viewer'); });
    return mvReady;
  }
  function loadQR() {
    if (!qrReady) qrReady = new Promise(function (res, rej) {
      if (window.qrcode) return res();
      var s = document.createElement('script'); s.src = QR_SRC; s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
    return qrReady;
  }
  var images = {};
  function loadImage(src) {
    if (!images[src]) images[src] = new Promise(function (res, rej) {
      var i = new Image(); i.decoding = 'async'; i.onload = function () { res(i); }; i.onerror = rej; i.src = src;
    });
    return images[src];
  }

  // ── Front texture ──────────────────────────────────────────
  // Returns { W, H, D } in mm and the JPEG bytes.
  function buildFront(spec) {
    return loadImage(spec.img).then(function (img) {
      var sh = spec.sheet, pad = spec.framed ? MAT + MOULDING : 0;
      var W = sh.w + 2 * pad, H = sh.h + 2 * pad;
      var c0 = sh.crop || { x: 0, y: 0, w: 1, h: 1 };
      var native = img.naturalWidth * c0.w / sh.iw;                   // px per mm the JPEG actually has
      var k = Math.min(MAX_TEX / Math.max(W, H), Math.max(native, 1));
      var c = document.createElement('canvas');
      c.width = Math.round(W * k); c.height = Math.round(H * k);
      var g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      if (spec.framed) {
        var fr = FRAMES[spec.frame];
        g.fillStyle = fr.face; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#fff'; g.fillRect(MOULDING * k, MOULDING * k, (W - 2 * MOULDING) * k, (H - 2 * MOULDING) * k);
        if (fr.line) {   // a pale moulding needs its edges drawn to read against the mat
          g.strokeStyle = fr.line; g.lineWidth = Math.max(1, 2 * k);
          g.strokeRect(k, k, (W - 2) * k, (H - 2) * k);
          g.strokeRect(MOULDING * k, MOULDING * k, (W - 2 * MOULDING) * k, (H - 2 * MOULDING) * k);
        }
        // the mat's bevelled window, a hairline round the sheet
        g.strokeStyle = '#dcdcdc'; g.lineWidth = Math.max(1, 1.5 * k);
        g.strokeRect(pad * k, pad * k, sh.w * k, sh.h * k);
      } else {
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      }
      var ix = pad + (sh.w - sh.iw) / 2, iy = pad + (sh.h - sh.ih) / 2;
      g.drawImage(img, c0.x * img.naturalWidth, c0.y * img.naturalHeight, c0.w * img.naturalWidth, c0.h * img.naturalHeight,
                  ix * k, iy * k, sh.iw * k, sh.ih * k);
      return new Promise(function (res) { c.toBlob(res, 'image/jpeg', 0.9); })
        .then(function (b) { return b.arrayBuffer(); })
        .then(function (buf) {
          return { W: W, H: H, D: spec.framed ? DEPTH_FRAMED : DEPTH_BARE, jpeg: new Uint8Array(buf), framed: spec.framed, frame: spec.frame };
        });
    });
  }

  // ── Geometry: a shallow box, back on the wall (z = 0), front at z = depth ──
  // Every face is a quad wound counter-clockwise seen from outside, which is
  // the front-face convention of both glTF and USD.
  function boxQuads(f) {
    var w = f.W / 2000, h = f.H / 2000, d = f.D / 1000;
    function v(x, y, z) { return [x, y, z]; }
    function quad(a, b, c, e, n, uv) {
      var ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      var cr = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
      var pts = [a, b, c, e], uvs = uv ? uv.slice() : null;
      if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) { pts.reverse(); if (uvs) uvs.reverse(); }
      return { pts: pts, n: n, uv: uvs };
    }
    // UVs here are glTF's (origin top left)
    var front = quad(v(-w, h, d), v(-w, -h, d), v(w, -h, d), v(w, h, d), [0, 0, 1], [[0, 0], [0, 1], [1, 1], [1, 0]]);
    var edges = [
      quad(v(-w, h, 0), v(w, h, 0), v(w, h, d), v(-w, h, d), [0, 1, 0]),
      quad(v(-w, -h, 0), v(-w, -h, d), v(w, -h, d), v(w, -h, 0), [0, -1, 0]),
      quad(v(w, -h, 0), v(w, -h, d), v(w, h, d), v(w, h, 0), [1, 0, 0]),
      quad(v(-w, -h, 0), v(-w, h, 0), v(-w, h, d), v(-w, -h, d), [-1, 0, 0]),
      quad(v(-w, -h, 0), v(w, -h, 0), v(w, h, 0), v(-w, h, 0), [0, 0, -1])
    ];
    return { front: front, edges: edges };
  }
  function edgeColour(f) { return f.framed ? FRAMES[f.frame].edge : [0.92, 0.92, 0.92]; }

  // ── GLB ────────────────────────────────────────────────────
  function toGLB(f) {
    var q = boxQuads(f), chunks = [], views = [], accessors = [], offset = 0;
    function push(typed, target) {
      var bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
      var view = { buffer: 0, byteOffset: offset, byteLength: bytes.length };
      if (target) view.target = target;
      chunks.push(bytes); offset += bytes.length;
      var padTo = (4 - (offset % 4)) % 4;
      if (padTo) { chunks.push(new Uint8Array(padTo)); offset += padTo; }
      views.push(view); return views.length - 1;
    }
    function accessor(typed, type, comps, target, minmax) {
      var a = { bufferView: push(typed, target), componentType: typed instanceof Uint16Array ? 5123 : 5126,
                count: typed.length / comps, type: type };
      if (minmax) {
        a.min = [Infinity, Infinity, Infinity]; a.max = [-Infinity, -Infinity, -Infinity];
        for (var i = 0; i < typed.length; i++) { var j = i % 3; a.min[j] = Math.min(a.min[j], typed[i]); a.max[j] = Math.max(a.max[j], typed[i]); }
      }
      accessors.push(a); return accessors.length - 1;
    }
    function primitive(quads, material, withUV) {
      var P = [], N = [], T = [], I = [];
      quads.forEach(function (qd, k) {
        qd.pts.forEach(function (p, i) { P.push.apply(P, p); N.push.apply(N, qd.n); if (withUV) T.push.apply(T, qd.uv[i]); });
        var b = k * 4; I.push(b, b + 1, b + 2, b, b + 2, b + 3);
      });
      var attrs = { POSITION: accessor(new Float32Array(P), 'VEC3', 3, 34962, true), NORMAL: accessor(new Float32Array(N), 'VEC3', 3, 34962) };
      if (withUV) attrs.TEXCOORD_0 = accessor(new Float32Array(T), 'VEC2', 2, 34962);
      return { attributes: attrs, indices: accessor(new Uint16Array(I), 'SCALAR', 1, 34963), material: material };
    }
    var prims = [primitive([q.front], 0, true), primitive(q.edges, 1, false)];
    var imageView = push(f.jpeg);
    var c = edgeColour(f);
    var json = {
      asset: { version: '2.0', generator: 'folaadeleke.com room-view' },
      scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'Print' }],
      meshes: [{ primitives: prims }],
      materials: [
        { name: 'Front', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.9 } },
        { name: 'Edge', pbrMetallicRoughness: { baseColorFactor: [c[0], c[1], c[2], 1], metallicFactor: 0, roughnessFactor: 0.8 } }
      ],
      textures: [{ source: 0, sampler: 0 }],
      samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
      images: [{ bufferView: imageView, mimeType: 'image/jpeg' }],
      buffers: [{ byteLength: offset }], bufferViews: views, accessors: accessors
    };
    var jsonBytes = new TextEncoder().encode(JSON.stringify(json));
    var jsonLen = Math.ceil(jsonBytes.length / 4) * 4;
    var total = 12 + 8 + jsonLen + 8 + offset;
    var out = new Uint8Array(total), dv = new DataView(out.buffer), p = 0;
    dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true); p = 12;
    dv.setUint32(p, jsonLen, true); dv.setUint32(p + 4, 0x4E4F534A, true); p += 8;
    out.set(jsonBytes, p); for (var s = jsonBytes.length; s < jsonLen; s++) out[p + s] = 0x20; p += jsonLen;
    dv.setUint32(p, offset, true); dv.setUint32(p + 4, 0x004E4942, true); p += 8;
    chunks.forEach(function (ch) { out.set(ch, p); p += ch.length; });
    return new Blob([out], { type: 'model/gltf-binary' });
  }

  // ── UI ─────────────────────────────────────────────────────
  var root = null, mv = null, cta = null, note = null, disclaimer = null, qrBox = null, iosAnchor = null;
  var current = null, glbURL = null, token = 0;

  function mount(container) {
    if (root && root.parentNode === container) return;
    if (root && root.parentNode) root.parentNode.removeChild(root);
    mv = null;
    root = document.createElement('div');
    root.className = 'ar-view';
    root.innerHTML =
      '<div class="ar-model" data-ar-model><p class="ar-loading">Building the model…</p></div>' +
      '<div class="ar-side">' +
        '<button class="ar-cta" type="button" data-ar-cta hidden>Place on your wall</button>' +
        '<p class="ar-disclaimer" data-ar-disclaimer hidden>' + NOT_INCLUDED + '</p>' +
        '<p class="ar-note" data-ar-note></p>' +
        '<div class="ar-qr" data-ar-qr hidden></div>' +
      '</div>';
    container.appendChild(root);
    cta = root.querySelector('[data-ar-cta]'); note = root.querySelector('[data-ar-note]'); qrBox = root.querySelector('[data-ar-qr]');
    disclaimer = root.querySelector('[data-ar-disclaimer]');
    cta.addEventListener('click', launch);
  }

  // One hidden rel="ar" anchor for the whole page; Quick Look needs an <img> child
  function anchor() {
    if (iosAnchor) return iosAnchor;
    iosAnchor = document.createElement('a');
    iosAnchor.setAttribute('rel', 'ar'); iosAnchor.hidden = true; iosAnchor.appendChild(document.createElement('img'));
    // Tapping "Buy" in the Quick Look banner arrives as a message on the anchor
    iosAnchor.addEventListener('message', function (e) {
      if (e.data === '_apple_ar_quicklook_button_tapped' && current && current.shop) {
        track('ar_buy', { print: current.slug, size: current.size, frame: current.frame || 'none' });
        location.href = sizeURL(current.shop, current.size);
      }
    }, false);
    document.body.appendChild(iosAnchor);
    return iosAnchor;
  }

  function createViewer() {
    var el = document.createElement('model-viewer');
    var attrs = {
      'ar': '', 'ar-modes': 'webxr', 'ar-placement': 'wall', 'ar-scale': 'fixed',
      'camera-controls': '', 'disable-pan': '', 'touch-action': 'pan-y', 'interaction-prompt': 'none',
      'shadow-intensity': '0', 'tone-mapping': 'neutral', 'exposure': '1',
      'camera-orbit': '0deg 90deg auto', 'min-camera-orbit': '-50deg 45deg auto', 'max-camera-orbit': '50deg 135deg auto',
      'field-of-view': '28deg'
    };
    Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    // Our own button drives AR; this empties model-viewer's default one
    el.innerHTML = '<span slot="ar-button" hidden></span><div slot="progress-bar"></div>' +
      '<a class="ar-overlay-buy" data-ar-overlay target="_self"></a>';
    el.addEventListener('ar-status', function (e) {
      if (e.detail.status === 'session-started') track('ar_launch', arParams('webxr'));
      if (e.detail.status === 'failed') setNote('Couldn’t start AR on this phone. Try again, or open the page in Chrome.');
    });
    return el;
  }

  function arParams(via) { return { print: current.slug, size: current.size, frame: current.frame || 'none', via: via }; }
  function frameWords(s) { return s.framed ? ', ' + s.frame + ' frame' : ''; }
  function roomParam(s) { return s.size + (s.framed ? '-' + s.frame : ''); }
  function setNote(t) { note.textContent = t || ''; }

  function normalise(spec) {
    if (!spec.sheet) spec.sheet = sheetFor(spec.aspect || 1, spec.size, spec.square);
    if (spec.framed && !spec.frame) spec.frame = 'black';
    if (!FRAMES[spec.frame]) spec.frame = '';
    spec.framed = !!spec.frame;
    return spec;
  }

  function show(container, spec) {
    normalise(spec);
    mount(container);
    var my = ++token;
    current = spec;
    cta.hidden = true; setNote(''); qrBox.hidden = true; disclaimer.hidden = !spec.framed;
    var holder = root.querySelector('[data-ar-model]');
    if (!mv) holder.innerHTML = '<p class="ar-loading">Building the model…</p>';
    track('ar_view', { print: spec.slug, size: spec.size, frame: spec.frame || 'none' });

    var front = buildFront(spec);
    Promise.all([front, loadModelViewer()]).then(function (r) {
      if (my !== token) return;
      var f = r[0];
      if (!mv) { mv = createViewer(); holder.innerHTML = ''; holder.appendChild(mv); }
      mv.setAttribute('alt', spec.title + ' at ' + spec.sheet.label + frameWords(spec) + (spec.framed ? ' (frame not included)' : '') + ' — 3D view');
      var buy = mv.querySelector('[data-ar-overlay]');
      buy.hidden = !spec.shop || spec.sold;
      if (spec.shop) { buy.href = sizeURL(spec.shop, spec.size); buy.textContent = 'Buy ' + spec.size + (spec.framed ? ' print, unframed' : '') + (spec.price ? ' — ' + spec.price : ''); }
      if (glbURL) URL.revokeObjectURL(glbURL);
      glbURL = URL.createObjectURL(toGLB(f));
      mv.src = glbURL;
      if (QUICK_LOOK) {
        ready(f);
      } else {
        mv.addEventListener('load', function onload() {
          mv.removeEventListener('load', onload);
          if (my !== token) return;
          if (mv.canActivateAR) ready(f); else fallback();
        });
      }
    }).catch(function () {
      if (my !== token) return;
      holder.innerHTML = '<p class="ar-loading">The 3D view couldn’t load here.</p>';
      fallback();
    });
  }

  function ready(f) {
    cta.hidden = false;
    setNote('Actual size · ' + current.size + (current.framed ? ' in a ' + current.frame + ' frame' : '') + ' · ' + Math.round(f.W) + ' × ' + Math.round(f.H) +
            ' mm. Point your camera at a clear wall, then tap it.');
  }

  function fallback() {
    if (TOUCH) {
      setNote('This browser can’t place prints on your wall. Open this page in Safari on iPhone or iPad, or Chrome on Android.');
      return;
    }
    var s = current, url = location.origin + '/prints?room=' + roomParam(s) + '#' + s.slug;
    loadQR().then(function () {
      if (s !== current) return;
      var qr = window.qrcode(0, 'M'); qr.addData(url); qr.make();
      qrBox.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }).replace('<svg ', '<svg role="img" aria-label="QR code that opens this print in your room on a phone" ') +
        '<p><b>See it on your wall</b>Scan with your phone’s camera. Opens ' + esc(s.title) + ' at ' + s.size + frameWords(s) + ', ready to place at actual size.</p>';
      qrBox.hidden = false;
      setNote('Drag to turn it. Your phone puts it on your own wall, at actual size.');
    }).catch(function () { setNote('Open this page on your phone to place it on your wall.'); });
  }

  function launch(spec) {
    if (spec && spec.slug) {               // direct: FA_ROOM.launch(spec) from a tap
      if (!QUICK_LOOK) return false;
      token++; current = normalise(spec);
      quickLook(current, 'quick-look-direct');
      return true;
    }
    if (!current) return false;
    if (QUICK_LOOK) quickLook(current, 'quick-look');
    else if (mv && mv.canActivateAR) mv.activateAR();
    return true;
  }

  function quickLook(s, via) {
    var hash = ['allowsContentScaling=0'];
    var href = USDZ_ENDPOINT + encodeURIComponent(s.slug) + '/' + roomParam(s) + '.usdz' +
               (AR_ROT !== null ? '?rot=' + encodeURIComponent(AR_ROT) : '');
    if (s.shop && !s.sold) {
      hash.push('checkoutTitle=' + encodeURIComponent(s.title),
                'checkoutSubtitle=' + encodeURIComponent(s.size + (s.framed ? ' print only · frame not included' : '') + (s.edition ? ' · ' + s.edition : '')),
                'callToAction=' + encodeURIComponent('Buy' + (s.price ? ' ' + s.price : '')));
    }
    var a = anchor();
    a.setAttribute('href', href + '#' + hash.join('&'));
    a.click();
    track('ar_launch', arParams(via));
  }

  function hide() { token++; }

  window.FA_ROOM = { show: show, hide: hide, launch: launch, frames: ['black', 'white'], notIncluded: NOT_INCLUDED, sheetFor: sheetFor, supported: { quickLook: QUICK_LOOK, touch: TOUCH },
                     _test: { toGLB: toGLB, buildFront: buildFront } };
})();
