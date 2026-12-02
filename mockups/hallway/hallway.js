/* Hallway mockup engine. Everything is in millimetres: x from the left end
   of the wall, y from the floor. The wall is 2700 mm high; a 600 mm floor
   band sits under it in perspective. The scene scales to the viewport
   height and scrolls sideways, like walking the corridor. */
(function () {
  var WALL = 2700, FLOOR = 560, TOTAL = WALL + FLOOR;
  var IMG = '../../images/prints/web/';

  function el(tag, cls, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  /* Boards run along the corridor; rows widen as they come toward you. */
  function floorSvg(cfg) {
    var f = cfg.floor, L = cfg.length, out = [], seed = 7;
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    out.push('<svg viewBox="0 0 ' + L + ' ' + FLOOR + '" preserveAspectRatio="none" width="100%" height="100%">');
    out.push('<rect width="' + L + '" height="' + FLOOR + '" fill="' + f.base + '"/>');
    var rows = 9, prev = 0;
    for (var i = 1; i <= rows; i++) {
      var y = FLOOR * Math.pow(i / rows, 1.55);
      var tone = f.tones[i % f.tones.length];
      out.push('<rect y="' + prev + '" width="' + L + '" height="' + (y - prev) + '" fill="' + tone + '"/>');
      var len = f.board * (0.5 + i / rows), off = rnd() * len;
      for (var x = off; x < L; x += len * (0.7 + rnd() * 0.6)) out.push('<rect x="' + x + '" y="' + prev + '" width="3" height="' + (y - prev) + '" fill="' + f.line + '"/>');
      out.push('<rect y="' + (y - 2) + '" width="' + L + '" height="2.5" fill="' + f.line + '"/>');
      prev = y;
    }
    if (f.rug) {
      var r = f.rug, a = FLOOR * r.from, b = FLOOR * r.to;
      out.push('<rect y="' + a + '" width="' + L + '" height="' + (b - a) + '" fill="' + r.fill + '"/>');
      out.push('<rect y="' + (a + (b - a) * .08) + '" width="' + L + '" height="' + (b - a) * .05 + '" fill="' + r.border + '"/>');
      out.push('<rect y="' + (b - (b - a) * .13) + '" width="' + L + '" height="' + (b - a) * .05 + '" fill="' + r.border + '"/>');
      if (r.stripe) out.push('<rect y="' + (a + (b - a) * .45) + '" width="' + L + '" height="' + (b - a) * .1 + '" fill="' + r.border + '"/>');
      out.push('<rect y="' + (b - 6) + '" width="' + L + '" height="10" fill="rgba(0,0,0,.35)"/>');
    }
    out.push('</svg>');
    return out.join('');
  }

  window.Hallway = function (cfg) {
    var root = document.getElementById('scene');
    root.style.setProperty('--len', cfg.length);
    var wall = el('div', 'wall', root);
    var floor = el('div', 'floor', root);
    floor.innerHTML = floorSvg(cfg);
    var front = el('div', 'front', root); // furniture in front of the wall

    function u() { return root.clientHeight / TOTAL; }

    function place(node, x, bottom, w, h, layer) {
      node.dataset.x = x; node.dataset.b = bottom; node.dataset.w = w; node.dataset.h = h;
      (layer || wall).appendChild(node);
      return node;
    }

    /* Framed print: print width in mm, centre height in mm */
    (cfg.frames || []).forEach(function (f) {
      var probe = new Image();
      var node = el('a', 'framed');
      node.href = '/prints#' + f.slug;
      node.title = f.title || '';
      var mat = el('div', 'mat', node);
      var img = el('img', '', mat);
      img.alt = f.title || '';
      img.src = IMG + f.slug + '.jpg';
      el('i', 'glass', node);
      var m = f.mat != null ? f.mat : cfg.mat, mo = cfg.moulding;
      function size(aspect) {
        var iw = f.w, ih = f.w / aspect;
        var W = iw + 2 * (m + mo), H = ih + 2 * (m + mo);
        node.dataset.m = m; node.dataset.mo = mo;
        place(node, f.x - W / 2, f.y - H / 2, W, H);
        if (cfg.light) addLight(f.x, f.y + H / 2, W, H);
        if (cfg.cord) addCord(f.x, f.y + H / 2, W);
        layout();
      }
      probe.onload = function () { size(probe.naturalWidth / probe.naturalHeight); };
      probe.src = img.src;
    });

    function addLight(cx, top, W, H) {
      var bar = el('div', 'plight');
      place(bar, cx - Math.min(W * 0.55, 380) / 2, top + 70, Math.min(W * 0.55, 380), 34);
      var arm = el('div', 'plight-arm');
      place(arm, cx - 6, top + 20, 12, 80);
      var pool = el('div', 'pool');
      place(pool, cx - W * 0.85, top - H * 1.15, W * 1.7, H * 1.15 + 160);
    }
    function addCord(cx, top, W) {
      var rail = cfg.cord;
      var a = el('div', 'cord'); var b = el('div', 'cord');
      var spread = W * 0.32;
      [[a, -1], [b, 1]].forEach(function (p) {
        p[0].dataset.ang = p[1];
        place(p[0], cx, top - 30, 3, rail - top + 30);
        p[0].dataset.cx = cx; p[0].dataset.sp = spread * p[1];
      });
      var hook = el('div', 'hook');
      place(hook, cx - 9, rail - 40, 18, 40);
    }

    (cfg.wallBits || []).forEach(function (b) {
      var n = el('div', b.cls);
      if (b.html) n.innerHTML = b.html;
      place(n, b.x, b.y, b.w, b.h, b.front ? front : wall);
    });

    (cfg.furniture || []).forEach(function (f) {
      var n = el('div', 'furn ' + (f.cls || ''));
      n.innerHTML = f.svg;
      var sh = el('div', 'contact');
      place(sh, f.x - 40, f.y - 30, f.w + 80, 60, front);
      place(n, f.x, f.y, f.w, f.h, front);
    });

    function layout() {
      var k = u();
      root.style.width = cfg.length * k + 'px';
      root.style.setProperty('--u', k + 'px');
      root.querySelectorAll('[data-x]').forEach(function (n) {
        n.style.left = n.dataset.x * k + 'px';
        n.style.bottom = (+n.dataset.b + FLOOR) * k + 'px';
        n.style.width = n.dataset.w * k + 'px';
        n.style.height = n.dataset.h * k + 'px';
        if (n.dataset.m) {
          n.style.padding = n.dataset.mo * k + 'px';
          n.firstChild.style.padding = n.dataset.m * k + 'px';
        }
        if (n.dataset.sp) {
          var h = n.dataset.h * k, dx = n.dataset.sp * k;
          var len = Math.sqrt(h * h + dx * dx);
          n.style.height = len + 'px';
          n.style.transformOrigin = '0 0';
          n.style.bottom = '';
          n.style.top = (TOTAL - FLOOR - (+n.dataset.b + +n.dataset.h)) * k + 'px';
          n.style.left = n.dataset.cx * k + 'px';
          n.style.transform = 'rotate(' + (-Math.atan2(dx, h) * 180 / Math.PI) + 'deg)';
        }
      });
    }
    window.addEventListener('resize', layout);
    layout();

    // Wheel scrolls sideways: walk the hallway.
    var vp = document.getElementById('viewport');
    vp.addEventListener('wheel', function (e) {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { vp.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });
  };
})();
