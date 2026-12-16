/* ──────────────────────────────────────────────────────────────
   Share this print — the row in the print detail (/prints) and the
   home page quick view (index.html). Each page styles the row with
   its own .share-* rules; the markup and behaviour live here.

     FA_SHARE.markup()            the row's HTML
     FA_SHARE.bind(root, get, where)
                                  one delegated click listener on root
                                  (which outlives re-renders); get()
                                  returns the print shown, { slug, title }
     FA_SHARE.update(root, p)     point the links at print p

   Every link is the live site's prints/<slug>/ page (a branch preview
   would share a dead link). That page carries the print's own 1200x630
   card for the link preview and sends people on to /prints#<slug>
   (scripts/build-share-pages.mjs). Instagram has no web share link:
   phones get the native share sheet (Instagram is in it when
   installed); elsewhere the link is copied to paste into a story or DM.

   Each click sends a GA4 `share` event: method, content_type 'print',
   item_id (slug), where ('detail' / 'quick_view').
   ────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  function url(p, src) {
    return 'https://folaadeleke.com/prints/' + p.slug + '/' + (src ? '?utm_source=' + src + '&utm_medium=social&utm_campaign=share' : '');
  }
  function text(p) { return p.title + ' by Fola Adeleke'; }

  function markup() {
    return '<div class="share" role="group" aria-label="Share this print">' +
      '<span class="share-label" aria-hidden="true">Share this print</span>' +
      '<div class="share-row">' +
        '<a class="share-chip" data-share-to="whatsapp" target="_blank" rel="noopener">WhatsApp</a>' +
        '<a class="share-chip" data-share-to="facebook" target="_blank" rel="noopener">Facebook</a>' +
        '<button class="share-chip" type="button" data-share-to="instagram">Instagram</button>' +
        '<a class="share-chip" data-share-to="x" target="_blank" rel="noopener" aria-label="X (Twitter)">X</a>' +
      '</div>' +
      '<button class="share-copy" type="button" data-share-to="copy">Copy link</button>' +
      '<p class="share-note" data-share-note aria-live="polite"></p>' +
    '</div>';
  }

  function update(root, p) {
    var e = encodeURIComponent, t = text(p);
    function set(to, href) { var a = root.querySelector('[data-share-to="' + to + '"]'); if (a) a.href = href; }
    set('whatsapp', 'https://wa.me/?text=' + e(t + ' ' + url(p, 'whatsapp')));
    set('facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + e(url(p, 'facebook')));
    set('x', 'https://twitter.com/intent/tweet?text=' + e(t) + '&url=' + e(url(p, 'x')));
    var note = root.querySelector('[data-share-note]'); if (note) note.textContent = '';
  }

  function copy(s) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(s);
    return new Promise(function (ok, fail) {
      var ta = document.createElement('textarea'); ta.value = s; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? ok() : fail(); } catch (err) { fail(err); }
      document.body.removeChild(ta);
    });
  }

  function bind(root, get, where) {
    root.addEventListener('click', function (e) {
      var t = e.target.closest('[data-share-to]'); if (!t || !root.contains(t)) return;
      var p = get(); if (!p) return;
      var to = t.dataset.shareTo, note = root.querySelector('[data-share-note]');
      if (typeof window.gtag === 'function') window.gtag('event', 'share', { method: to, content_type: 'print', item_id: p.slug, where: where });
      if (to !== 'instagram' && to !== 'copy') return;   // the network links open in a new tab
      if (to === 'instagram' && navigator.share) {
        navigator.share({ title: p.title + ' — Fola Adeleke®', text: text(p), url: url(p, 'instagram') }).catch(function () {});
        return;
      }
      copy(url(p, to === 'instagram' ? 'instagram' : '')).then(function () {
        if (note) note.textContent = to === 'instagram' ? 'Link copied. Paste it into an Instagram story or message.' : 'Link copied.';
      }, function () { if (note) note.textContent = url(p, ''); });
    });
  }

  window.FA_SHARE = { markup: markup, bind: bind, update: update, url: url };
})();
