'use strict';

/*
 * Genre / mood page shown inside the phone search page when a "Browse all" tile is tapped,
 * plus the artwork on those tiles. Data comes from /api/genre and /api/genre-art (server.js).
 */
(function () {
  if (window.RiffGenre) return;

  const ART_KEY = 'riff_genre_art2';
  const ART_MAX_AGE = 7 * 24 * 3600 * 1000;
  const tr = (s) => (typeof window.t === 'function' ? window.t(s) : s);
  const api = (path) => fetch(`http://127.0.0.1:${(window.state && window.state.serverPort) || 0}${path}`).then((r) => r.json());
  const isHttps = (u) => typeof u === 'string' && /^https:\/\//.test(u);

  let root = null;
  let current = null;       // genre being shown
  let resume = null;        // genre to come back to after leaving through one of its links
  let loadToken = 0;
  let artRequest = null;
  const cache = new Map();  // genre label -> { data, ts }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function img(cls, url) {
    const n = el('img', cls);
    n.alt = '';
    n.decoding = 'async';
    n.loading = 'lazy';
    if (isHttps(url)) n.src = url;
    return n;
  }

  function setBg(node, url) {
    if (!isHttps(url)) return;
    try { node.style.backgroundImage = `url("${new URL(url).href}")`; } catch (_) {}
  }

  /* ---------- tile artwork ---------- */

  function readArt() {
    try {
      const v = JSON.parse(localStorage.getItem(ART_KEY) || 'null');
      return v && v.art ? v : null;
    } catch (_) { return null; }
  }

  function paintTiles(grid, art) {
    grid.querySelectorAll('.msx-tile').forEach((tile) => {
      const url = art[tile.dataset.key];
      if (!url) return;
      const holder = tile.querySelector('.msx-tile-art');
      const probe = new Image();
      probe.onload = () => { setBg(holder, url); holder.classList.add('on'); };
      probe.src = url;
    });
  }

  function decorate(grid) {
    const saved = readArt();
    if (saved) paintTiles(grid, saved.art);
    const complete = saved && grid.querySelectorAll('.msx-tile').length <= Object.keys(saved.art).length;
    if ((complete && Date.now() - saved.ts < ART_MAX_AGE) || artRequest) return;
    artRequest = api('/api/genre-art')
      .then((res) => {
        const art = res && res.art;
        if (!art || !Object.keys(art).length) return;
        const merged = { ...((saved && saved.art) || {}), ...art };
        try { localStorage.setItem(ART_KEY, JSON.stringify({ ts: Date.now(), art: merged })); } catch (_) {}
        const now = document.querySelector('#m-search-page .msx-tiles');
        if (now) paintTiles(now, merged);
      })
      .catch(() => {})
      .finally(() => { artRequest = null; });
  }

  /* ---------- playback and links ---------- */

  function play(tracks, index, shuffle) {
    if (typeof window.playTrack !== 'function' || !tracks.length) return;
    let list = tracks.map((t) => ({ ...t }));
    if (shuffle) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    const st = window.state || {};
    st.queueHistory = [];
    if (shuffle !== undefined && !!st.isShuffle !== shuffle) {
      st.isShuffle = shuffle;
      try { localStorage.setItem('riff_shuffle', shuffle ? '1' : '0'); } catch (_) {}
      const btn = document.getElementById('btn-shuffle');
      if (btn) btn.classList.toggle('active', shuffle);
    }
    window.playTrack(list[index], list, index, 'playlist');
  }

  function leaveFor(action) {
    resume = { genre: current, from: (window.state && window.state.currentView) || 'home', scroll: root.scrollTop, left: false };
    action();
  }

  async function openCollection(item, type, button) {
    if (button.disabled) return;
    button.disabled = true;
    button.style.opacity = '0.5';
    try {
      const res = await api(`/api/playlist-import?url=${encodeURIComponent(item.url)}`);
      if (!res || !res.success || !res.tracks || !res.tracks.length) throw new Error('empty');
      if (!current || !button.isConnected || typeof window.openAlbum !== 'function') return;
      const cover = item.cover || res.cover || '';
      leaveFor(() => window.openAlbum({
        id: (type === 'Album' ? 'dzal_' : 'dzpl_') + item.id,
        title: item.title,
        artist: item.artist || item.author || '',
        cover,
        trackCount: res.tracks.length,
        tracks: res.tracks.map((t) => (t.thumbnail ? t : { ...t, thumbnail: cover })),
        type
      }));
    } catch (_) {
      if (typeof window.showToast === 'function') window.showToast(tr('Could not load that right now'));
    } finally {
      button.disabled = false;
      button.style.opacity = '';
    }
  }

  /* ---------- the listener's taste ---------- */

  const songKey = (t) => `${String(t.title || '').replace(/\s*[([].*$/, '')}|${String(t.artist || '').split(/,| & | feat/i)[0]}`.toLowerCase().trim();

  // Artists from recent history and liked songs, most listened first, and every song already known.
  function taste() {
    const st = window.state || {};
    const known = new Set();
    const score = new Map();
    const add = (list, weight) => (Array.isArray(list) ? list : []).forEach((t, i) => {
      if (!t || !t.title) return;
      known.add(songKey(t));
      const name = String(t.artist || '').trim();
      if (!name || /^unknown/i.test(name) || name.includes('|')) return;
      score.set(name, (score.get(name) || 0) + weight(i));
    });
    add(st.history, (i) => 1 + Math.max(0, 1 - i / 100));
    add(st.favorites, () => 2);
    const artists = [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map((e) => e[0]);
    return { artists, known };
  }

  /* ---------- page ---------- */

  function ensureRoot() {
    if (root) return true;
    const page = document.getElementById('m-search-page');
    if (!page) return false;
    root = el('div', 'msg');
    root.hidden = true;
    page.appendChild(root);
    return true;
  }

  function section(title) {
    const sec = el('section', 'msg-sec');
    sec.appendChild(el('h2', '', tr(title)));
    return sec;
  }

  function songRow(tracks, i) {
    const t = tracks[i];
    const row = el('button', 'msg-row');
    row.type = 'button';
    const info = el('span', 'msg-info');
    info.append(el('span', 'msg-name', t.title), el('span', 'msg-sub', t.artist));
    row.append(img('msg-thumb', t.thumbnail), info);
    row.addEventListener('click', () => play(tracks, i));
    return row;
  }

  function strip(title, items, make) {
    const sec = section(title);
    const line = el('div', 'msg-strip');
    items.forEach((item) => line.appendChild(make(item)));
    sec.appendChild(line);
    return sec;
  }

  function card(cls, picture, name, sub, onClick) {
    const c = el('button', 'msg-card' + cls);
    c.type = 'button';
    c.append(img('msg-thumb', picture), el('span', 'msg-name', name));
    if (sub) c.appendChild(el('span', 'msg-sub', sub));
    c.addEventListener('click', () => onClick(c));
    return c;
  }

  function showAll(sec, tracks, from) {
    const more = el('button', 'msg-more', tr('Show all'));
    more.type = 'button';
    more.addEventListener('click', () => {
      more.remove();
      for (let i = from; i < tracks.length; i++) sec.appendChild(songRow(tracks, i));
    });
    return more;
  }

  function fill(body, data) {
    body.textContent = '';
    const tracks = data.tracks || [];
    if (tracks.length) {
      const actions = el('div', 'msg-actions');
      const playBtn = el('button', 'msg-btn primary', tr('Play'));
      const mixBtn = el('button', 'msg-btn', tr('Shuffle'));
      playBtn.type = mixBtn.type = 'button';
      playBtn.addEventListener('click', () => play(tracks, 0, false));
      mixBtn.addEventListener('click', () => play(tracks, 0, true));
      actions.append(playBtn, mixBtn);
      body.appendChild(actions);

      const basedOn = data.basedOn || [];
      const songs = section(basedOn.length ? 'Songs for you' : 'Top songs');
      if (basedOn.length) songs.appendChild(el('p', 'msg-why', `${tr('Based on')} ${basedOn.join(', ')}`));
      for (let i = 0; i < Math.min(8, tracks.length); i++) songs.appendChild(songRow(tracks, i));
      if (tracks.length > 8) songs.appendChild(showAll(songs, tracks, 8));
      body.appendChild(songs);
    }
    if (data.artists && data.artists.length) {
      body.appendChild(strip('Artists', data.artists, (a) => card(' artist', a.picture, a.name, '', () => {
        if (typeof window.openArtistProfile === 'function') leaveFor(() => window.openArtistProfile(a.name));
      })));
    }
    if (data.albums && data.albums.length) {
      body.appendChild(strip('Albums', data.albums, (a) => card('', a.cover, a.title, a.artist, (c) => openCollection(a, 'Album', c))));
    }
    if (data.playlists && data.playlists.length) {
      body.appendChild(strip('Playlists', data.playlists, (p) => card('', p.cover, p.title, p.author, (c) => openCollection(p, 'Playlist', c))));
    }
  }

  function note(body, text, retry) {
    body.textContent = '';
    const n = el('div', 'msg-note', text);
    if (retry) {
      const b = el('button', 'msg-btn', tr('Try again'));
      b.type = 'button';
      b.addEventListener('click', retry);
      n.append(document.createElement('br'), b);
    }
    body.appendChild(n);
  }

  function render(genre, scroll) {
    const token = ++loadToken;
    root.textContent = '';
    root.style.setProperty('--tile-a', genre.color);

    const back = el('button', 'msg-back');
    back.type = 'button';
    back.setAttribute('aria-label', 'Back');
    back.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
    back.addEventListener('click', backToTiles);
    const hero = el('div', 'msg-hero');
    const art = el('div', 'msg-hero-art');
    const saved = readArt();
    const picture = saved && saved.art[genre.key];
    setBg(art, picture);
    hero.append(art, el('h1', 'msg-title', genre.label));
    const body = el('div', 'msg-body');
    root.append(back, hero, body);

    const mine = taste();
    const cacheKey = genre.key + '|' + mine.artists.join('|');
    const show = (data) => {
      // Lead with songs you have not played or liked yet, when there are enough of them.
      const fresh = (data.tracks || []).filter((t) => !mine.known.has(songKey(t)));
      if (fresh.length >= 15) data = { ...data, tracks: fresh.slice(0, 40) };
      else data = { ...data, tracks: (data.tracks || []).slice(0, 40) };
      if (!picture) setBg(art, (data.artists[0] && data.artists[0].picture) || (data.tracks[0] && data.tracks[0].thumbnail));
      fill(body, data);
      root.scrollTop = scroll || 0;
    };

    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.ts < 30 * 60 * 1000) { show(hit.data); return; }

    note(body, tr('Loading…'));
    api(`/api/genre?k=${encodeURIComponent(genre.key)}&a=${encodeURIComponent(mine.artists.join('|'))}`)
      .then((data) => {
        if (token !== loadToken) return;
        if (!data || !data.success) throw new Error('empty');
        cache.set(cacheKey, { data, ts: Date.now() });
        show(data);
      })
      .catch(() => {
        if (token !== loadToken) return;
        note(body, tr('Couldn’t load this page. Check your connection.'), () => render(genre));
      });
  }

  function open(genre, scroll) {
    if (!ensureRoot()) return;
    current = genre;
    resume = null;
    root.hidden = false;
    document.body.classList.add('msx-genre-open');
    root.scrollTop = 0;
    render(genre, scroll);
  }

  function hide() {
    loadToken++;
    current = null;
    document.body.classList.remove('msx-genre-open');
    if (root) { root.hidden = true; root.textContent = ''; }
  }

  function backToTiles() {
    hide();
  }

  // Called after every view change (see hookSwitchView in search-page.js).
  function onViewChange(view) {
    if (!resume) return;
    if (!resume.left) {
      if (view === 'album' || view === 'artist') resume.left = true;
      return;
    }
    if (view === 'album' || view === 'artist') return;
    const back = resume;
    resume = null;
    if (view !== back.from) return;
    setTimeout(() => {
      if (window.RiffSearchPage && window.RiffSearchPage.open({ noFocus: true })) open(back.genre, back.scroll);
    }, 0);
  }

  // Tapping the navigation bar is a deliberate move elsewhere, not "back".
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('#mobile-bottom-nav')) resume = null;
  }, true);

  window.RiffGenre = { open, hide, back: backToTiles, isOpen: () => !!current, decorate, onViewChange };
})();
