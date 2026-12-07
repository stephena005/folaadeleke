/* In your room — a print at its real size on the visitor's own wall.
 *
 * Used by the detail view on /prints (the "In your room" mode). Nothing is
 * pre-generated: the model is built here, in the browser, from the print's
 * web JPEG, the sheet size and the Framed toggle, so a print hung with
 * scripts/hang-print.mjs works the moment it is on the wall.
 *
 *   - One front texture (sheet, or moulding + mat + sheet) drawn on a canvas.
 *   - A GLB (a shallow box, front face textured) for the 3D preview in
 *     <model-viewer> and for AR on Android (WebXR, ar-placement="wall").
 *   - A USDZ with vertical plane anchoring for AR Quick Look on iPhone/iPad.
 *     model-viewer's own USDZ export drops anchoring for wall placement, so
 *     we write our own.
 *   - Desktop: a QR code that opens the same print, size and frame on a phone.
 *
 * Sizes are millimetres throughout and metres in the models (1 unit = 1 m),
 * so AR shows the true size; scaling is switched off in both viewers.
 *
 * Public API (window.FA_ROOM):
 *   show(container, spec)   spec = { slug, title, img, edition, shop, sold,
 *                                    sheet: {w,h,iw,ih,label}, size, price, framed }
 *   hide()
 */
(function () {
  'use strict';

  var MV_SRC = '/js/vendor/model-viewer.min.js';
  var QR_SRC = '/js/vendor/qrcode.js';
  var MAT = 40, MOULDING = 20;              // mm — same as WALL in prints/index.html
  var DEPTH_FRAMED = 30, DEPTH_BARE = 2;    // mm
  var MAX_TEX = 2048;                       // px, long edge of the front texture

  // AR Quick Look's vertical plane anchor puts +Y out of the wall, so the
  // print (modelled facing +Z, upright on +Y) is turned -90° about X.
  // Override with ?ar-rot=<deg> when checking on a device.
  var WALL_ROT_X = (function () {
    var v = new URLSearchParams(location.search).get('ar-rot');
    return v !== null && isFinite(+v) ? +v : -90;
  })();

  var anchorTest = document.createElement('a');
  var QUICK_LOOK = !!(anchorTest.relList && anchorTest.relList.supports && anchorTest.relList.supports('ar')) &&
                   !/\bGSA\//.test(navigator.userAgent);
  var TOUCH = window.matchMedia('(pointer: coarse)').matches;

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
      var native = img.naturalWidth / sh.iw;                   // px per mm the JPEG actually has
      var k = Math.min(MAX_TEX / Math.max(W, H), Math.max(native, 1));
      var c = document.createElement('canvas');
      c.width = Math.round(W * k); c.height = Math.round(H * k);
      var g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      if (spec.framed) {
        g.fillStyle = '#111'; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#fff'; g.fillRect(MOULDING * k, MOULDING * k, (W - 2 * MOULDING) * k, (H - 2 * MOULDING) * k);
        // the mat's bevelled window, a hairline round the sheet
        g.strokeStyle = '#dcdcdc'; g.lineWidth = Math.max(1, 1.5 * k);
        g.strokeRect(pad * k, pad * k, sh.w * k, sh.h * k);
      } else {
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      }
      var ix = pad + (sh.w - sh.iw) / 2, iy = pad + (sh.h - sh.ih) / 2;
      g.drawImage(img, ix * k, iy * k, sh.iw * k, sh.ih * k);
      return new Promise(function (res) { c.toBlob(res, 'image/jpeg', 0.9); })
        .then(function (b) { return b.arrayBuffer(); })
        .then(function (buf) {
          return { W: W, H: H, D: spec.framed ? DEPTH_FRAMED : DEPTH_BARE, jpeg: new Uint8Array(buf), framed: spec.framed };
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
  function edgeColour(f) { return f.framed ? [0.012, 0.012, 0.012] : [0.92, 0.92, 0.92]; }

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

  // ── USDZ ───────────────────────────────────────────────────
  function n6(x) { return +x.toFixed(6); }
  function tuple(a) { return '(' + a.map(n6).join(', ') + ')'; }
  function usdMesh(name, quads, material, withUV) {
    var P = [], N = [], T = [], counts = [], idx = [];
    quads.forEach(function (qd, k) {
      qd.pts.forEach(function (pt, i) { P.push(tuple(pt)); N.push(tuple(qd.n)); if (withUV) T.push(tuple([qd.uv[i][0], 1 - qd.uv[i][1]])); });
      counts.push(4); idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 3);
    });
    return '        def Mesh "' + name + '" (\n            prepend apiSchemas = ["MaterialBindingAPI"]\n        )\n        {\n' +
      '            int[] faceVertexCounts = [' + counts.join(', ') + ']\n' +
      '            int[] faceVertexIndices = [' + idx.join(', ') + ']\n' +
      '            point3f[] points = [' + P.join(', ') + ']\n' +
      '            normal3f[] normals = [' + N.join(', ') + '] (\n                interpolation = "vertex"\n            )\n' +
      (withUV ? '            texCoord2f[] primvars:st = [' + T.join(', ') + '] (\n                interpolation = "vertex"\n            )\n' : '') +
      '            uniform token subdivisionScheme = "none"\n' +
      '            rel material:binding = </Root/Materials/' + material + '>\n        }\n';
  }
  function usda(f, title) {
    var q = boxQuads(f), c = edgeColour(f);
    return '#usda 1.0\n(\n    customLayerData = {\n        string creator = "folaadeleke.com room-view"\n    }\n' +
      '    defaultPrim = "Root"\n    metersPerUnit = 1\n    upAxis = "Y"\n)\n\n' +
      'def Xform "Root" (\n    assetInfo = {\n        string name = "' + title.replace(/["\\]/g, '') + '"\n    }\n    kind = "component"\n)\n{\n' +
      '    token preliminary:anchoring:type = "plane"\n' +
      '    token preliminary:planeAnchoring:alignment = "vertical"\n\n' +
      '    def Xform "Print"\n    {\n' +
      '        float xformOp:rotateX = ' + WALL_ROT_X + '\n        uniform token[] xformOpOrder = ["xformOp:rotateX"]\n\n' +
      usdMesh('Front', [q.front], 'Front', true) + '\n' + usdMesh('Edge', q.edges, 'Edge', false) +
      '    }\n\n    def Scope "Materials"\n    {\n' +
      '        def Material "Front"\n        {\n' +
      '            token outputs:surface.connect = </Root/Materials/Front/Surface.outputs:surface>\n\n' +
      '            def Shader "Surface"\n            {\n                uniform token info:id = "UsdPreviewSurface"\n' +
      '                color3f inputs:diffuseColor.connect = </Root/Materials/Front/Texture.outputs:rgb>\n' +
      '                float inputs:metallic = 0\n                float inputs:roughness = 0.9\n                token outputs:surface\n            }\n\n' +
      '            def Shader "UV"\n            {\n                uniform token info:id = "UsdPrimvarReader_float2"\n' +
      '                float2 inputs:fallback = (0, 0)\n                string inputs:varname = "st"\n                float2 outputs:result\n            }\n\n' +
      '            def Shader "Texture"\n            {\n                uniform token info:id = "UsdUVTexture"\n' +
      '                asset inputs:file = @textures/front.jpg@\n' +
      '                float2 inputs:st.connect = </Root/Materials/Front/UV.outputs:result>\n' +
      '                token inputs:sourceColorSpace = "sRGB"\n                token inputs:wrapS = "clamp"\n                token inputs:wrapT = "clamp"\n' +
      '                float3 outputs:rgb\n            }\n        }\n\n' +
      '        def Material "Edge"\n        {\n' +
      '            token outputs:surface.connect = </Root/Materials/Edge/Surface.outputs:surface>\n\n' +
      '            def Shader "Surface"\n            {\n                uniform token info:id = "UsdPreviewSurface"\n' +
      '                color3f inputs:diffuseColor = ' + tuple(c) + '\n' +
      '                float inputs:metallic = 0\n                float inputs:roughness = 0.8\n                token outputs:surface\n            }\n        }\n    }\n}\n';
  }

  // A USDZ is an uncompressed zip whose first file is the stage and whose
  // file data all start on 64-byte boundaries.
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zipStored(files) {
    var parts = [], central = [], offset = 0, enc = new TextEncoder();
    files.forEach(function (file) {
      var name = enc.encode(file.name), data = file.data, crc = crc32(data);
      var base = offset + 30 + name.length, extra = 0;
      if (base % 64) extra = 64 - (base % 64);
      if (extra && extra < 4) extra += 64;                     // an extra field needs a 4-byte header
      var h = new Uint8Array(30 + name.length + extra), dv = new DataView(h.buffer);
      dv.setUint32(0, 0x04034B50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0, true); dv.setUint16(8, 0, true);
      dv.setUint32(10, 0, true); dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true);
      dv.setUint16(26, name.length, true); dv.setUint16(28, extra, true); h.set(name, 30);
      if (extra) { dv.setUint16(30 + name.length, 0xFA00, true); dv.setUint16(32 + name.length, extra - 4, true); }
      var cd = new Uint8Array(46 + name.length), cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014B50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true); cd.set(name, 46);
      parts.push(h, data); central.push(cd); offset += h.length + data.length;
    });
    var cdSize = central.reduce(function (s, c) { return s + c.length; }, 0);
    var end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054B50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [end]), { type: 'model/vnd.usdz+zip' });
  }
  function toUSDZ(f, title) {
    return zipStored([
      { name: 'model.usda', data: new TextEncoder().encode(usda(f, title)) },
      { name: 'textures/front.jpg', data: f.jpeg }
    ]);
  }

  // ── UI ─────────────────────────────────────────────────────
  var root = null, mv = null, cta = null, note = null, qrBox = null, iosAnchor = null;
  var current = null, glbURL = null, usdzURL = null, token = 0;

  function mount(container) {
    if (root && root.parentNode === container) return;
    root = document.createElement('div');
    root.className = 'ar-view';
    root.innerHTML =
      '<div class="ar-model" data-ar-model><p class="ar-loading">Building the model…</p></div>' +
      '<div class="ar-side">' +
        '<button class="ar-cta" type="button" data-ar-cta hidden>Place on your wall</button>' +
        '<p class="ar-note" data-ar-note></p>' +
        '<div class="ar-qr" data-ar-qr hidden></div>' +
      '</div>';
    container.appendChild(root);
    cta = root.querySelector('[data-ar-cta]'); note = root.querySelector('[data-ar-note]'); qrBox = root.querySelector('[data-ar-qr]');
    cta.addEventListener('click', launch);
    iosAnchor = document.createElement('a');
    iosAnchor.setAttribute('rel', 'ar'); iosAnchor.hidden = true; iosAnchor.appendChild(document.createElement('img'));
    // Tapping "Buy" in the Quick Look banner arrives as a message on the anchor
    iosAnchor.addEventListener('message', function (e) {
      if (e.data === '_apple_ar_quicklook_button_tapped' && current && current.shop) {
        track('ar_buy', { print: current.slug, size: current.size, framed: current.framed });
        location.href = current.shop;
      }
    }, false);
    root.appendChild(iosAnchor);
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

  function arParams(via) { return { print: current.slug, size: current.size, framed: current.framed, via: via }; }
  function setNote(t) { note.textContent = t || ''; }

  function show(container, spec) {
    mount(container);
    var my = ++token;
    current = spec;
    cta.hidden = true; setNote(''); qrBox.hidden = true;
    var holder = root.querySelector('[data-ar-model]');
    if (!mv) holder.innerHTML = '<p class="ar-loading">Building the model…</p>';
    track('ar_view', { print: spec.slug, size: spec.size, framed: spec.framed });

    var front = buildFront(spec);
    Promise.all([front, loadModelViewer()]).then(function (r) {
      if (my !== token) return;
      var f = r[0];
      if (!mv) { mv = createViewer(); holder.innerHTML = ''; holder.appendChild(mv); }
      mv.setAttribute('alt', spec.title + ' at ' + spec.sheet.label + (spec.framed ? ', framed' : '') + ' — 3D view');
      var buy = mv.querySelector('[data-ar-overlay]');
      buy.hidden = !spec.shop || spec.sold;
      if (spec.shop) { buy.href = spec.shop; buy.textContent = 'Buy ' + spec.size + (spec.price ? ' — ' + spec.price : ''); }
      if (glbURL) URL.revokeObjectURL(glbURL);
      glbURL = URL.createObjectURL(toGLB(f));
      mv.src = glbURL;
      if (QUICK_LOOK) {
        if (usdzURL) URL.revokeObjectURL(usdzURL);
        usdzURL = URL.createObjectURL(toUSDZ(f, spec.title));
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
    setNote('Actual size · ' + current.size + (current.framed ? ' framed' : '') + ' · ' + Math.round(f.W) + ' × ' + Math.round(f.H) +
            ' mm. Point your camera at a clear wall, then tap it.');
  }

  function fallback() {
    if (TOUCH) {
      setNote('This browser can’t place prints on your wall. Open this page in Safari on iPhone or iPad, or Chrome on Android.');
      return;
    }
    var s = current, url = location.origin + '/prints?room=' + s.size + (s.framed ? '-framed' : '') + '#' + s.slug;
    loadQR().then(function () {
      if (s !== current) return;
      var qr = window.qrcode(0, 'M'); qr.addData(url); qr.make();
      qrBox.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }).replace('<svg ', '<svg role="img" aria-label="QR code that opens this print in your room on a phone" ') +
        '<p><b>See it on your wall</b>Scan with your phone’s camera. Opens ' + esc(s.title) + ' at ' + s.size + (s.framed ? ', framed' : '') + ', ready to place at actual size.</p>';
      qrBox.hidden = false;
      setNote('Drag to turn it. Your phone puts it on your own wall, at actual size.');
    }).catch(function () { setNote('Open this page on your phone to place it on your wall.'); });
  }

  function launch() {
    if (!current) return;
    if (QUICK_LOOK && usdzURL) {
      var s = current, hash = ['allowsContentScaling=0'];
      if (s.shop && !s.sold) {
        hash.push('checkoutTitle=' + encodeURIComponent(s.title),
                  'checkoutSubtitle=' + encodeURIComponent(s.size + (s.edition ? ' · ' + s.edition : '')),
                  'callToAction=' + encodeURIComponent('Buy' + (s.price ? ' ' + s.price : '')));
      }
      iosAnchor.setAttribute('href', usdzURL + '#' + hash.join('&'));
      iosAnchor.setAttribute('download', s.slug + '.usdz');
      iosAnchor.click();
      track('ar_launch', arParams('quick-look'));
    } else if (mv && mv.canActivateAR) {
      mv.activateAR();
    }
  }

  function hide() { token++; }

  window.FA_ROOM = { show: show, hide: hide, supported: { quickLook: QUICK_LOOK, touch: TOUCH },
                     _test: { toGLB: toGLB, toUSDZ: toUSDZ, usda: usda, buildFront: buildFront } };
})();
