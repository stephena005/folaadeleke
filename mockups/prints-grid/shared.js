// Reads the real prints straight off /prints so the mockups never drift
// from the live wall: rooms, order, titles, prices, New flags.
window.loadPrints = function () {
  return fetch('/prints/').then(function (r) { return r.text(); }).then(function (html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    return Array.prototype.map.call(doc.querySelectorAll('section.room'), function (s) {
      var blurb = s.querySelector('.wall-text p');
      return {
        key: s.dataset.room,
        numeral: s.dataset.numeral ? 'Room ' + s.dataset.numeral : 'Entrance',
        name: s.dataset.name,
        blurb: blurb ? blurb.textContent.trim() : '',
        prints: Array.prototype.map.call(s.querySelectorAll('a.hang'), function (a) {
          var sizes = a.dataset.sizes.split(' / ');
          var prices = sizes.map(function (x) { var m = x.match(/£(\d+)/); return m ? +m[1] : Infinity; });
          var cap = a.querySelector('.caption');
          return {
            slug: a.id,
            n: +a.dataset.n,
            title: a.dataset.title,
            edition: a.dataset.edition,
            sizes: sizes,
            from: Math.min.apply(null, prices),
            aspect: +a.dataset.aspect || 0.75,
            shop: a.dataset.shop,
            isNew: !!a.dataset.new,
            sold: a.classList.contains('sold-out'),
            img: a.querySelector('img').getAttribute('src'),
            caption: cap ? cap.textContent.trim() : '',
            room: s.dataset.name
          };
        })
      };
    });
  });
};

window.pad = function (n) { return (n < 10 ? '0' : '') + n; };

// Room filter chips: "All" plus one per room. onPick(key|null)
window.roomChips = function (el, rooms, onPick) {
  var all = [{ key: null, name: 'All' }].concat(rooms);
  el.innerHTML = all.map(function (r, i) {
    return '<button class="chip" data-key="' + (r.key || '') + '" aria-pressed="' + (i === 0) + '">' + r.name + '</button>';
  }).join('');
  el.addEventListener('click', function (e) {
    var b = e.target.closest('.chip'); if (!b) return;
    el.querySelectorAll('.chip').forEach(function (c) { c.setAttribute('aria-pressed', c === b); });
    onPick(b.dataset.key || null);
  });
};

// Every tile hands off to the wall's own detail view: /prints#slug opens it.
window.wallLink = function (slug) { return '/prints/#' + slug; };
