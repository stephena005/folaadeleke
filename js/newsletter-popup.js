/* ──────────────────────────────────────────────────────────────
   Newsletter pop-up — "Drift"

   Homepage:    a centred card rises 120px from below the fold
                behind a dim overlay. Blocking, dismissable. It waits
                until the visitor has had a proper look at the wall
                (HOME_DELAY) or moves to leave the page, whichever is
                first, and never opens over a print they have open
                (the page sets html.fa-hold-popup while it is).
   Every other: a full-width strip descends from under the nav.
                Blocks nothing, locks no scroll, retracts itself.

   Both travel on the same expo-out curve over 900ms, which is
   what reads as slow without feeling like it has stalled.

   Shown at most once per fortnight, never to someone who has
   already subscribed, never before the cookie banner has been
   answered, and never on the campaign or transactional routes.
   ────────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var CARD_SEEN  = 'fa_popup_seen';    // ISO date the card last ran
  var STRIP_SEEN = 'fa_strip_seen';    // ISO date the strip last ran
  var SUBBED     = 'fa_subscribed';    // '1' once they have joined
  var VIEWS      = 'fa_popup_views';   // page views this session
  var CLOCK_INIT = 'fa_strip_clock';   // the strip's clock has been initialised
  var DISMISSED  = 'fa_prompt_closed'; // actively closed — quiet for this visit
  var CONSENT    = 'fa_consent';       // set by js/consent.js
  var ART_LAST   = 'fa_popup_art';     // index of the print the card last showed

  // The prompts currently run on every navigation, by request: the card on
  // every homepage view, the strip on every other page view. The capping
  // machinery is intact, just switched off — give either cooldown a duration
  // (e.g. 14 days for the card, 3 days for the strip) to reinstate it, or raise
  // MIN_VIEWS to hold the strip back to a later page view of the session.
  var CARD_COOLDOWN  = 0;
  var STRIP_COOLDOWN = 0;
  var MIN_VIEWS      = 1;
  var HOME_DELAY   = 8000;   // measured from when the loading curtain clears — the
                            // home page is a shop wall; let them look before asking
  var STRIP_DELAY  = 600;
  var ENTRANCE_EXTRA = 12000; // home, after the Entrance: 8s + 12s = 20s before the card
  var CURTAIN_MAX  = 6000;   // safety net if the curtain never lifts
  var STRIP_LIFE   = 12000;  // then it retracts on its own
  var RISE         = 900;
  var DIM          = 420;
  var EASE         = 'cubic-bezier(.16, 1, .3, 1)';
  var BEEHIIV      = 'https://subscribe-forms.beehiiv.com/b64503cb-8e19-4aec-9d50-a7a707588ca5';

  // The card shows one print from the Hang, the next one each time it is shown,
  // so a returning visitor works through the set instead of seeing the same one.
  // Slugs are /prints ids; images are the Hang's 640px thumbnails. To change the
  // set, edit this list (every slug needs images/prints/thumbs/<slug>.jpg).
  var ART = [
    { slug: 'naija-chairwoman',      title: 'Naija Chairwoman' },
    { slug: 'city-girls',            title: 'City Girls' },
    { slug: 'black-excellence',      title: 'Black Excellence' },
    { slug: 'mother-of-a-nation',    title: 'Mother of a Nation' },
    { slug: 'saturday-function',     title: 'Saturday Function' },
    { slug: 'the-crown-she-carries', title: 'The Crown She Carries' },
    { slug: 'throne',                title: 'Throne' },
    { slug: 'loud-ancestors',        title: 'Loud Ancestors' }
  ];

  // Campaign landings and transactional pages own their own call to action.
  // /studio is the private archive tool: it loads neither this script nor the
  // consent banner today, so it is listed to keep it exempt if a future edit
  // copies another page's head into it.
  var BLOCKED = [
    /^\/claim/, /^\/verify/, /^\/guess/, /^\/rearrange/, /^\/find/, /^\/match/, /^\/studio/,
    /unsubscribe/, /newsletter/, /feedback/, /404/
  ];

  var overlay, card, strip, emailInput, msg, formWrap, okWrap, lastFocus, stripTimer;

  // ── storage (private mode throws) ───────────────────────────
  function get(k, store) {
    try { return (store || localStorage).getItem(k); } catch (e) { return null; }
  }
  function set(k, v, store) {
    try { (store || localStorage).setItem(k, v); } catch (e) { /* choice applies to this view only */ }
  }

  function isHome() {
    return /^\/(index\.html)?$/.test(location.pathname);
  }

  // ?popup=1 forces the prompt past every display rule except the route
  // blocklist, so a prompt can be checked on demand without clearing storage.
  function forced() {
    return /[?&]popup=1(&|$)/.test(location.search);
  }

  function blocked() {
    var path = location.pathname;
    for (var i = 0; i < BLOCKED.length; i++) if (BLOCKED[i].test(path)) return true;
    return false;
  }

  function bumpViews() {
    var n = parseInt(get(VIEWS, sessionStorage) || '0', 10) + 1;
    set(VIEWS, String(n), sessionStorage);
    return n;
  }

  function within(stamp, cooldown) {
    return !!stamp && (Date.now() - new Date(stamp).getTime()) < cooldown;
  }

  // Visitors from before the strip had its own clock only carry the card's
  // timestamp. Seed from it ONCE so the split does not hand them a strip
  // immediately. This has to be a one-off: as a standing fallback it would let
  // every card view reset the strip's clock, which is the opposite of giving
  // the strip a cooldown of its own.
  function initStripClock() {
    if (get(CLOCK_INIT) === '1') return;
    set(CLOCK_INIT, '1');
    var card = get(CARD_SEEN);
    if (card && !get(STRIP_SEEN)) set(STRIP_SEEN, card);
  }

  // A shop-wide offer is running: the 15% first-order prompt pauses so the
  // two offers are never shown together. Keep in step with OFFER_START /
  // OFFER_END in index.html. The prompt returns by itself after the end.
  var OFFER_PAUSE = [Date.parse('2026-11-27T00:00:00Z'), Date.parse('2026-12-04T23:59:00Z')]; // The Collector's Trio (extended)

  function offerPaused() {
    var now = Date.now();
    return now >= OFFER_PAUSE[0] && now < OFFER_PAUSE[1];
  }

  function shouldRun(views) {
    if (blocked()) return false;                  // the blocklist always wins
    if (forced()) return true;
    if (offerPaused()) return false;

    if (get(SUBBED) === '1') return false;
    if (get(DISMISSED, sessionStorage)) return false;   // they said no this visit
    if (!get(CONSENT)) return false;              // never stack two interruptions

    if (isHome()) return !within(get(CARD_SEEN), CARD_COOLDOWN);

    if (views < MIN_VIEWS) return false;
    return !within(get(STRIP_SEEN), STRIP_COOLDOWN);
  }

  // gtag is defined inline in each page's <head>; consent mode applies.
  function track(name, params) {
    if (typeof window.gtag === 'function') window.gtag('event', name, params);
  }

  function markCardSeen() { set(CARD_SEEN, new Date().toISOString()); }

  // The print for this page view: the one after the last shown. Chosen once per
  // view; the rotation only advances when the card is actually seen, so a visit
  // that never opens it does not skip a print.
  var artIndex = null;
  function art() {
    if (artIndex === null) {
      var last = parseInt(get(ART_LAST), 10);
      artIndex = isNaN(last) ? Math.floor(Math.random() * ART.length) : (last + 1) % ART.length;
    }
    return ART[artIndex];
  }
  function artSrc(a) { return '/images/prints/thumbs/' + a.slug + '.jpg'; }
  function markArtSeen() { if (artIndex !== null) set(ART_LAST, String(artIndex)); }

  // Fetch the print while the card waits, so it is there when the card rises.
  function preloadArt() { var i = new Image(); i.src = artSrc(art()); }

  function markStripSeen() { set(STRIP_SEEN, new Date().toISOString()); }

  // Closing a prompt is an answer. Prompts run on every navigation, so without
  // this the close button would mean nothing — dismiss it, click through, and
  // it is back. Retracting on its own is not a dismissal; nor is taking the
  // strip's call to action, which opens the card.
  function markDismissed() { set(DISMISSED, '1', sessionStorage); }

  function navHeight() {
    var nav = document.querySelector('nav');
    if (nav) {
      var h = Math.round(nav.getBoundingClientRect().height);
      if (h > 0) return h;
    }
    var v = parseInt(getComputedStyle(document.documentElement)
              .getPropertyValue('--nav-height'), 10);
    return v > 0 ? v : 56;
  }

  // ── styles ──────────────────────────────────────────────────
  function injectStyles() {
    if (document.getElementById('fa-np-styles')) return;
    var mono = "'Courier New',Courier,monospace";
    var css = [
      /* The overlay must never use display:none — a display swap cannot be
         transitioned, which is why the old pop-up snapped into place. */
      '.fa-np-overlay{position:fixed;inset:0;z-index:9000;display:flex;',
      'align-items:center;justify-content:center;padding:20px;',
      'background:rgba(0,0,0,0);visibility:hidden;',
      'transition:background ' + DIM + 'ms linear,visibility 0s linear ' + RISE + 'ms}',
      '.fa-np-overlay.fa-open{background:rgba(0,0,0,.45);visibility:visible;',
      'transition:background ' + DIM + 'ms linear,visibility 0s}',

      '.fa-np-card{position:relative;background:#fff;border:1px solid #eee;',
      'padding:40px 36px 32px;max-width:420px;width:100%;text-align:center;',
      'font-family:' + mono + ';transform:translateY(120px);opacity:0;',
      'max-height:calc(100vh - 40px);overflow-y:auto;',
      'transition:transform ' + RISE + 'ms ' + EASE + ',opacity ' + RISE + 'ms linear}',
      '.fa-np-overlay.fa-open .fa-np-card{transform:translateY(0);opacity:1}',

      /* The print sits whole on the white card, never cropped: the box holds
         the space so nothing jumps, the hairline sits on the image itself. */
      '.fa-np-art{margin:0 0 26px}',
      '.fa-np-art-box{height:220px;display:flex;align-items:center;justify-content:center}',
      '.fa-np-art img{display:block;max-width:100%;max-height:100%;width:auto;height:auto;',
      'border:1px solid #eee}',
      '.fa-np-art figcaption{font-size:8px;letter-spacing:.3em;text-transform:uppercase;',
      'color:#6f6f6f;margin-top:10px}',
      '.fa-np-close{position:absolute;top:14px;right:16px;background:none;border:none;',
      'cursor:pointer;font-size:18px;color:#6f6f6f;line-height:1;font-family:' + mono + '}',
      '.fa-np-kicker{font-size:9px;letter-spacing:.35em;text-transform:uppercase;',
      'color:#6f6f6f;margin:0 0 14px}',
      '.fa-np-card h2{font-size:14px;font-weight:normal;letter-spacing:.3em;',
      'text-transform:uppercase;margin:0 0 10px;color:#000}',
      '.fa-np-sub{font-size:10px;letter-spacing:.08em;line-height:1.9;color:#6f6f6f;margin:0 0 28px}',
      '.fa-np-hp{display:none}',
      '.fa-np-field{display:flex;width:100%;margin-bottom:10px;border:1px solid #000}',
      '.fa-np-field input{flex:1;min-width:0;border:none;padding:13px 14px;',
      'font-family:' + mono + ';font-size:10px;letter-spacing:.2em;text-transform:uppercase;',
      'outline:none;background:#fff;color:#000;border-radius:0;-webkit-appearance:none;margin:0}',
      '.fa-np-field input::placeholder{color:#6f6f6f}',
      '.fa-np-field button{background:#000;color:#fff;border:none;border-left:1px solid #000;',
      'padding:13px 18px;font-family:' + mono + ';font-size:10px;letter-spacing:.2em;',
      'text-transform:uppercase;cursor:pointer;white-space:nowrap;border-radius:0;',
      'flex-shrink:0;margin:0;transition:opacity .15s}',
      '.fa-np-field button:hover{opacity:.75}',
      '.fa-np-msg{font-size:9px;letter-spacing:.1em;color:#6f6f6f;min-height:14px;margin:0 0 12px}',
      '.fa-np-legal{font-size:8px;letter-spacing:.06em;color:#6f6f6f;line-height:1.9;margin:0}',
      '.fa-np-legal a{color:#6f6f6f;text-decoration:underline}',
      '.fa-np-ok p{margin:0 0 12px;font-family:' + mono + '}',

      /* Strip sits BELOW the nav in the stack, so it slides out from under it
         rather than across it, and parks out of sight while closed. */
      '.fa-np-strip{position:fixed;left:0;right:0;z-index:90;background:#fff;',
      'border-bottom:1px solid #000;font-family:' + mono + ';',
      'display:flex;align-items:center;justify-content:center;gap:18px;',
      'padding:13px 44px 13px 20px;font-size:10px;letter-spacing:.22em;',
      'text-transform:uppercase;color:#000;transform:translateY(-100%);',
      'visibility:hidden;transition:transform ' + RISE + 'ms ' + EASE + ',',
      'visibility 0s linear ' + RISE + 'ms}',
      '.fa-np-strip.fa-open{transform:translateY(0);visibility:visible;',
      'transition:transform ' + RISE + 'ms ' + EASE + ',visibility 0s}',
      '.fa-np-strip button.fa-np-cta{background:none;border:none;border-bottom:1px solid #000;',
      'font-family:inherit;font-size:inherit;letter-spacing:inherit;text-transform:inherit;',
      'color:#000;cursor:pointer;padding:0 0 2px}',
      '.fa-np-strip .fa-np-close{top:50%;right:16px;transform:translateY(-50%);font-size:14px}',
      '@media(max-width:600px){.fa-np-strip{gap:10px;font-size:9px;letter-spacing:.14em;',
      'padding:11px 40px 11px 14px}.fa-np-card{padding:40px 24px 32px}',
      '.fa-np-art-box{height:160px}.fa-np-art{margin-bottom:20px}}',
      '@media(max-height:640px){.fa-np-art-box{height:120px}}',

      /* Respect the OS setting: fade, do not travel. */
      '@media(prefers-reduced-motion:reduce){',
      '.fa-np-card{transform:none;transition:opacity .2s linear}',
      '.fa-np-strip{transform:none;opacity:0;transition:opacity .2s linear,visibility 0s linear .2s}',
      '.fa-np-strip.fa-open{opacity:1;transition:opacity .2s linear,visibility 0s}}'
    ].join('');
    var style = document.createElement('style');
    style.id = 'fa-np-styles';
    style.textContent = css;
    document.head.appendChild(style);
  }

  // ── markup ──────────────────────────────────────────────────
  function buildCard() {
    var a = art();
    overlay = document.createElement('div');
    overlay.className = 'fa-np-overlay';
    overlay.innerHTML =
      '<div class="fa-np-card" role="dialog" aria-modal="true" aria-labelledby="fa-np-title">' +
        '<button type="button" class="fa-np-close" aria-label="Close">✕</button>' +
        '<figure class="fa-np-art">' +
          '<div class="fa-np-art-box"><img src="' + artSrc(a) + '" alt="' + a.title +
            ' — fine art print by Fola Adeleke" decoding="async"></div>' +
          '<figcaption>' + a.title + '</figcaption>' +
        '</figure>' +
        '<div class="fa-np-body">' +
          '<p class="fa-np-kicker">Fola Adeleke’s Notes — Newsletter</p>' +
          '<h2 id="fa-np-title">15% off your first order</h2>' +
          '<p class="fa-np-sub">Subscribe and get 15% off your first order.<br>' +
            'Plus first access to every drop, direct from Fola.</p>' +
          '<input type="text" class="fa-np-hp" tabindex="-1" autocomplete="off" aria-hidden="true">' +
          '<div class="fa-np-field">' +
            '<input type="email" id="fa-np-email" placeholder="YOUR EMAIL" autocomplete="email" aria-label="Your email">' +
            '<button type="button" class="fa-np-join">Subscribe</button>' +
          '</div>' +
          '<p class="fa-np-msg" role="status"></p>' +
          '<p class="fa-np-legal">By subscribing you agree to receive emails from Fola Adeleke. ' +
            '<a href="/unsubscribe.html">Unsubscribe</a> any time.</p>' +
        '</div>' +
        '<div class="fa-np-ok" hidden>' +
          '<p class="fa-np-kicker">Fola Adeleke’s Notes</p>' +
          '<p style="font-size:14px;letter-spacing:.3em;text-transform:uppercase">Almost there.</p>' +
          '<p style="font-size:10px;letter-spacing:.08em;line-height:1.9;color:#6f6f6f">' +
            'Check the new tab to confirm your<br>subscription and unlock your 15% off.</p>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);

    card       = overlay.querySelector('.fa-np-card');
    emailInput = overlay.querySelector('#fa-np-email');
    msg        = overlay.querySelector('.fa-np-msg');
    formWrap   = overlay.querySelector('.fa-np-body');
    okWrap     = overlay.querySelector('.fa-np-ok');

    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeCard(true); });
    overlay.querySelector('.fa-np-close').addEventListener('click', function () { closeCard(true); });
    overlay.querySelector('.fa-np-join').addEventListener('click', join);
    emailInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') join(); });
  }

  function buildStrip() {
    strip = document.createElement('div');
    strip.className = 'fa-np-strip';
    strip.setAttribute('role', 'region');
    strip.setAttribute('aria-label', 'Newsletter offer');
    strip.style.top = navHeight() + 'px';
    strip.innerHTML =
      '<span>15% off your first order</span>' +
      '<button type="button" class="fa-np-cta">Join the Notes</button>' +
      '<button type="button" class="fa-np-close" aria-label="Dismiss">✕</button>';
    document.body.appendChild(strip);

    strip.querySelector('.fa-np-cta').addEventListener('click', function () {
      closeStrip(false);          // taking the offer is not a dismissal
      openCard();
    });
    strip.querySelector('.fa-np-close').addEventListener('click', function () { closeStrip(true); });
    window.addEventListener('resize', function () { strip.style.top = navHeight() + 'px'; });
  }

  // ── open / close ────────────────────────────────────────────
  // A freshly appended element has no painted start state, so adding the open
  // class in the same frame skips the transition entirely. Force the start
  // style to be computed first, then open on the next frame.
  function reveal(el, after) {
    void getComputedStyle(el).transform;
    requestAnimationFrame(function () { el.classList.add('fa-open'); if (after) after(); });
  }

  function openCard() {
    if (!overlay) buildCard();
    lastFocus = document.activeElement;
    reveal(card.parentNode);
    document.body.style.overflow = 'hidden';
    markCardSeen();
    markArtSeen();
    track('newsletter_prompt_view', { format: 'card', print: art().slug });
    setTimeout(function () { emailInput.focus(); }, RISE);
  }

  function closeCard(byUser) {
    if (!overlay) return;
    var wasOpen = overlay.classList.contains('fa-open');
    overlay.classList.remove('fa-open');
    document.body.style.overflow = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
    if (byUser && wasOpen) markDismissed();
  }

  function openStrip() {
    if (!strip) buildStrip();
    strip.style.top = navHeight() + 'px';
    reveal(strip);
    markStripSeen();
    track('newsletter_prompt_view', { format: 'strip' });
    stripTimer = setTimeout(closeStrip, STRIP_LIFE);
  }

  function closeStrip(byUser) {
    clearTimeout(stripTimer);
    if (!strip) return;
    var wasOpen = strip.classList.contains('fa-open');
    strip.classList.remove('fa-open');
    if (byUser && wasOpen) markDismissed();
  }

  // Keep Tab inside the card while it is open — it is a blocking dialog.
  function onKeydown(e) {
    if (e.key === 'Escape') { closeCard(true); closeStrip(true); return; }
    if (e.key !== 'Tab' || !overlay || !overlay.classList.contains('fa-open')) return;
    var items = card.querySelectorAll('button, input[type="email"], a[href]');
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // ── subscribe ───────────────────────────────────────────────
  function join() {
    var email = emailInput.value.trim();
    if (card.querySelector('.fa-np-hp').value) { closeCard(); return; }   // honeypot

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      msg.style.color = '#c00';
      msg.textContent = 'Please enter a valid email address.';
      emailInput.focus();
      return;
    }

    // Beehiiv's hosted form, email pre-filled — the only guaranteed-working path.
    window.open(BEEHIIV + '?email=' + encodeURIComponent(email), '_blank');
    set(SUBBED, '1');
    // Counts the hand-off to Beehiiv, not the confirmed subscription —
    // Beehiiv's own dashboard has the confirmed number.
    track('sign_up', { method: 'newsletter_popup' });
    formWrap.hidden = true;
    okWrap.hidden = false;
  }

  // The home card can be asked for twice (timer, exit intent): run it once,
  // and hold it while the page has something open on top of the wall.
  var opened = false;
  function openOnce() {
    if (opened) return;
    if (document.documentElement.classList.contains('fa-hold-popup')) { setTimeout(openOnce, 1000); return; }
    opened = true;
    openCard();
  }

  // Pages can open the card on request — the home page's "15% off" buttons.
  // A visitor asking for it skips every display rule; subscribed() lets the
  // page tell someone who has already joined instead.
  var keysBound = false;
  window.faNewsletter = {
    open: function () {
      opened = true;
      injectStyles();
      if (!keysBound) { keysBound = true; document.addEventListener('keydown', onKeydown); }
      openCard();
    },
    subscribed: function () { return get(SUBBED) === '1'; }
  };

  // ── run ─────────────────────────────────────────────────────
  // Most pages open behind a loading curtain that holds for at least 1.8s and
  // then fades. Opening into that means the pop-up rises over a loading screen,
  // so wait for the curtain to clear and time the delay from there. On the
  // first home page view of a session the Entrance takes the curtain's place.
  function afterCurtain(fn) {
    // On the home page the full-screen Entrance can stand in for the curtain:
    // nothing starts until the visitor has gone in.
    if (document.documentElement.classList.contains('fa-entrance')) {
      document.addEventListener('fa:entered', function () { afterCurtain(fn); }, { once: true });
      return;
    }
    var loader = document.getElementById('page-loader');
    if (!loader || loader.classList.contains('hidden')) { fn(); return; }

    var done = false;
    function go() { if (done) return; done = true; observer.disconnect(); fn(); }
    var observer = new MutationObserver(function () {
      if (loader.classList.contains('hidden')) go();
    });
    observer.observe(loader, { attributes: true, attributeFilter: ['class'] });
    setTimeout(go, CURTAIN_MAX);
  }

  function start() {
    initStripClock();
    var views = bumpViews();
    if (!shouldRun(views)) return;
    injectStyles();
    keysBound = true;
    document.addEventListener('keydown', onKeydown);

    if (isHome()) afterCurtain(preloadArt);
    var open  = isHome() ? openOnce : openStrip;
    var delay = isHome() ? HOME_DELAY : STRIP_DELAY;
    function begin() {
      afterCurtain(function () {
        // After the Entrance, give the wall longer before asking.
        setTimeout(open, delay + (isHome() && window.faEntrance ? ENTRANCE_EXTRA : 0));
        // Exit intent (desktop): the pointer leaves through the top of the window.
        if (isHome()) document.addEventListener('mouseout', function (e) {
          if (!e.relatedTarget && e.clientY <= 0) openOnce();
        });
      });
    }
    if (document.readyState === 'complete') begin();
    else window.addEventListener('load', begin);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
