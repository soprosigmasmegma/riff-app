/* Suggestions: swipe up on the player for songs like the current one, plus
   "Fans also like" and a spinning record on the artist page. */
(function () {
  'use strict';
  var cache = {}, sheet = null, shownFor = '';

  function port() { return (typeof state !== 'undefined' && state.serverPort) || 38472; }
  function current() { return (typeof state !== 'undefined' && state.currentTrack) || null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function art(t) { return (typeof window.getTrackThumbUrl === 'function' && window.getTrackThumbUrl(t)) || t.thumbnail || t.cover || ''; }
  function key(t) { return (String(t.artist || '') + '|' + String(t.title || '')).toLowerCase().replace(/\s*[\(\[].*?[\)\]]/g, ''); }

  function post(path, body) {
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 12000);
    return fetch('http://127.0.0.1:' + port() + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal })
      .then(function (r) { return r.json(); })
      .then(function (d) { return (d && Array.isArray(d.tracks)) ? d.tracks : []; })
      .catch(function () { return []; })
      .finally(function () { clearTimeout(timer); });
  }

  // YouTube's radio for one song. Works for local files too (matched by name).
  function radio(t) {
    var k = key(t);
    if (!cache[k]) {
      var local = t.platform === 'local' || t.isLocal || t.filePath || t.path;
      cache[k] = post('/api/track-radio', { id: local ? '' : (t.videoId || t.id || ''), artist: t.artist || '', title: t.title || '', limit: 25 })
        .then(function (list) { if (!list.length) delete cache[k]; return list; });
    }
    return cache[k];
  }

  function taste() {
    if (typeof computeTasteProfile !== 'function') return Promise.resolve([]);
    return Promise.resolve(computeTasteProfile()).then(function (p) {
      if (!p || !p.seeds || !p.seeds.length) return [];
      return post('/api/vibe', { platform: 'youtube', limit: 14, clientProfile: p, seeds: p.seeds });
    }).catch(function () { return []; });
  }

  function el(tag, cls, html) { var n = document.createElement(tag); n.className = cls || ''; n.innerHTML = html || ''; return n; }
  function img(src) { return src ? '<img loading="lazy" referrerpolicy="no-referrer" alt="" src="' + esc(src) + '">' : '<i></i>'; }
  function main(a) { return String(a || '').split(/\s*(?:,|&| feat\.? )\s*/i)[0].trim(); }

  function play(list, i) { close(); window.playTrack(list[i], list.slice(), i, 'radio'); }

  // songs not already shown elsewhere on the sheet
  function fresh(list, seen, max) {
    var out = [];
    list.forEach(function (t) {
      var k = key(t);
      if (out.length < max && t.title && !seen[k]) { seen[k] = true; out.push(t); }
    });
    return out;
  }

  function cards(box, title, list) {
    if (!list.length) return;
    box.appendChild(el('h4', '', esc(title)));
    var row = box.appendChild(el('div', 'rs-cards'));
    list.forEach(function (t, i) {
      var c = row.appendChild(el('button', '', img(art(t)) + '<b>' + esc(t.title) + '</b><small>' + esc(t.artist) + '</small>'));
      c.type = 'button';
      c.addEventListener('click', function () { play(list, i); });
    });
  }

  function rows(box, title, list) {
    if (!list.length) return;
    box.appendChild(el('h4', '', esc(title)));
    var group = box.appendChild(el('div', 'rs-group'));
    list.forEach(function (t, i) {
      var row = group.appendChild(el('div', 'rs-item'));
      var b = row.appendChild(el('button', 'rs-row', img(art(t)) + '<span><b>' + esc(t.title) + '</b><small>' + esc(t.artist) + '</small></span>'));
      b.type = 'button';
      b.addEventListener('click', function () { play(list, i); });
      var add = row.appendChild(el('button', 'rs-add', '+'));
      add.type = 'button'; add.setAttribute('aria-label', 'Add to queue');
      add.addEventListener('click', function () {
        if (add.disabled || !window.addTrackToQueue) return;
        window.addTrackToQueue(t);
        add.textContent = '\u2713'; add.disabled = true;
      });
    });
  }

  function artists(box, list, skip) {
    var seen = {}, out = [];
    seen[skip.toLowerCase()] = true;
    list.forEach(function (t) {
      var a = main(t.artist);
      if (a && !seen[a.toLowerCase()] && out.length < 10) { seen[a.toLowerCase()] = true; out.push({ name: a, art: art(t) }); }
    });
    if (!out.length) return;
    box.appendChild(el('h4', '', 'Artists in this vibe'));
    var row = box.appendChild(el('div', 'rf-row'));
    out.forEach(function (o) {
      var b = row.appendChild(el('button', '', '<i></i><span>' + esc(o.name) + '</span>'));
      b.type = 'button';
      if (o.art) b.firstChild.style.backgroundImage = 'url("' + o.art.replace(/"/g, '%22') + '")';
      b.addEventListener('click', function () {
        close();
        if (window.closeTvKaraoke) window.closeTvKaraoke();
        window.renderArtistView(o.name);
      });
    });
  }

  function artistSongs(name) {
    return fetch('http://127.0.0.1:' + port() + '/api/artist?name=' + encodeURIComponent(name))
      .then(function (r) { return r.json(); })
      .then(function (d) { return (d && d.artist && d.artist.tracks) || []; })
      .catch(function () { return []; });
  }

  function close() { if (sheet) sheet.classList.remove('open'); }
  function open() {
    var t = current();
    if (!t) return;
    if (!sheet) {
      sheet = el('div', '', '<button type="button" class="rs-close" aria-label="Close">&#10005;</button><div class="rs-body"></div>');
      sheet.id = 'riff-similar';
      document.body.appendChild(sheet);
      sheet.querySelector('.rs-close').addEventListener('click', close);
      var body = sheet.querySelector('.rs-body'), y = null;
      body.addEventListener('scroll', function () { sheet.classList.toggle('scrolled', body.scrollTop > 120); }, { passive: true });
      // pull down from the top to close
      sheet.addEventListener('touchstart', function (e) { y = body.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
      sheet.addEventListener('touchend', function (e) { if (y !== null && e.changedTouches[0].clientY - y > 110) close(); }, { passive: true });
    }
    sheet.classList.add('open');
    if (shownFor === key(t)) return;
    shownFor = key(t);
    var mine = shownFor, seen = {}, who = main(t.artist);
    seen[key(t)] = true;
    var playing = document.getElementById('tvk-art-img');
    var cover = art(t) || (playing && playing.getAttribute('src')) || '';
    var box = sheet.querySelector('.rs-body');
    box.scrollTop = 0; sheet.classList.remove('scrolled');
    box.innerHTML = '<div class="rs-hero">' + (cover ? '<img class="rs-glow" alt="" src="' + esc(cover) + '">' : '') +
      '<div class="rs-now">' + img(cover) + '<div><h3>More like this</h3><p>' + esc(t.title) + '</p><p>' + esc(t.artist) + '</p></div></div>' +
      '<button type="button" class="rs-all" hidden>&#9654;&#xFE0E;&ensp;Play all</button></div>' +
      '<p class="rs-note">Looking\u2026</p><div></div><div></div><div></div>';
    var note = box.querySelector('.rs-note'), slots = box.querySelectorAll(':scope > div:not(.rs-hero)'), all = box.querySelector('.rs-all');
    radio(t).then(function (list) {
      if (mine !== shownFor) return;
      var similar = fresh(list, seen, 26);
      note.hidden = similar.length > 0;
      note.textContent = 'Nothing found. Check your internet.';
      if (!similar.length) { shownFor = ''; return; }
      all.hidden = false;
      all.onclick = function () { play(similar, 0); };
      cards(slots[0], 'Top picks', similar.slice(0, 8));
      artists(slots[0], similar, who);
      rows(slots[0], 'Similar songs', similar.slice(8));
      // the other two arrive one after the other, so no song is listed twice
      artistSongs(who).then(function (own) {
        if (mine !== shownFor) return;
        rows(slots[1], 'More from ' + who, fresh(own, seen, 5));
        taste().then(function (yours) { if (mine === shownFor) rows(slots[2], 'Based on your listening', fresh(yours, seen, 10)); });
      });
    });
  }

  function player() {
    var tv = document.getElementById('tv-karaoke');
    if (!tv) return;
    var hint = document.createElement('div');
    hint.className = 'riff-similar-hint';
    tv.appendChild(hint);
    var x = 0, y = null;
    tv.addEventListener('touchstart', function (e) {
      var hit = e.target.closest('input, .tvk-progress, [class*="lyric"], [class*="menu"], [class*="sheet"], [class*="drawer"], [class*="panel"]'), skip = hit && hit !== tv && tv.contains(hit);
      y = (e.touches.length === 1 && !skip) ? e.touches[0].clientY : null;
      x = e.touches[0].clientX;
    }, { passive: true, capture: true });
    tv.addEventListener('touchend', function (e) {
      if (y === null) return;
      var dy = e.changedTouches[0].clientY - y, dx = e.changedTouches[0].clientX - x;
      if (dy < -90 && -dy > Math.abs(dx) * 1.6) open();
    }, { passive: true, capture: true });
    new MutationObserver(function () { if (tv.classList.contains('hidden')) close(); }).observe(tv, { attributes: true, attributeFilter: ['class'] });
  }

  /* Artist page */
  function artistPage() {
    var view = document.getElementById('view-artist'), name = document.getElementById('artist-profile-name'),
      main = document.getElementById('artist-main-content');
    if (!view || !name || !main) return;
    var fans = document.createElement('div');
    fans.id = 'riff-fans'; fans.className = 'artist-section'; fans.hidden = true;
    main.appendChild(fans);
    var token = 0, loaded = '';

    function spin() {
      var wrap = document.getElementById('artist-avatar-wrap'), t = current(), n = name.textContent.trim().toLowerCase();
      var audio = window.audioEngine && window.audioEngine._attachedElement || document.querySelector('audio');
      var on = !!(t && audio && !audio.paused && n && String(t.artist || '').toLowerCase().indexOf(n) !== -1);
      if (wrap) wrap.classList.toggle('riff-spin', on);
      window.riffSpinUp(document.getElementById('artist-hero-img'), on, t && t.title);
    }

    function fill() {
      var who = name.textContent.trim();
      if (!view.classList.contains('active') || !who || who === 'Artist' || who === loaded) return;
      loaded = who;
      var mine = ++token;
      fans.hidden = true;
      // a moment for the page to load its own songs first
      setTimeout(function () {
        if (mine !== token) return;
        var tracks = (typeof state !== 'undefined' && state.currentArtistData && state.currentArtistData.tracks) || [];
        var seed = tracks[0] || { artist: who, title: '' };
        radio(seed).then(function (list) {
          if (mine !== token) return;
          var seen = {}, others = [];
          seen[who.toLowerCase()] = true;
          list.forEach(function (t) {
            var a = String(t.artist || '').split(/\s*(?:,|&| feat\.? )\s*/i)[0].trim();
            if (!a || seen[a.toLowerCase()] || others.length >= 10) return;
            seen[a.toLowerCase()] = true;
            others.push({ name: a, art: art(t) });
          });
          if (!others.length) { loaded = ''; return; }
          fans.innerHTML = '<h2>Fans also like</h2><div class="rf-row"></div>';
          others.forEach(function (o) {
            var b = document.createElement('button');
            b.type = 'button';
            b.innerHTML = '<i></i><span>' + esc(o.name) + '</span>';
            if (o.art) b.firstChild.style.backgroundImage = 'url("' + o.art.replace(/"/g, '%22') + '")';
            b.addEventListener('click', function () { window.renderArtistView(o.name); });
            fans.querySelector('.rf-row').appendChild(b);
          });
          fans.hidden = false;
        });
      }, 1500);
    }

    new MutationObserver(function () { fill(); spin(); }).observe(name, { childList: true, characterData: true, subtree: true });
    new MutationObserver(function () { fill(); spin(); }).observe(view, { attributes: true, attributeFilter: ['class'] });
    setInterval(function () { if (view.classList.contains('active')) spin(); }, 1000);
  }

  function init() { player(); artistPage(); window.RiffSimilar = { open: open, close: close }; }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
