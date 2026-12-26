'use strict';

/*
 * Phone search page.
 *
 * On phone-sized screens, tapping Search opens a full-screen page instead of the old drop-down
 * popup under the search bar. The page has two states:
 *   - start:   recent searches + "Browse all" tiles (shown while the input is empty)
 *   - results: the regular search results (top result, songs, artists, albums, playlists, filter
 *              chips). The existing #search-results-container is moved into the page while it
 *              is open, so all existing renderers keep working.
 *
 * The top bar (.search-box-wrapper) is the existing one; it is only restyled by search-page.css.
 * Back gesture: handleMobileBack() in mobile-ui.js already calls window.closeMobileSearch().
 */
(function () {
  if (window.RiffSearchPage) return;

  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 768px)') : null;
  const isPhoneLayout = () => (mq ? mq.matches : window.innerWidth <= 768);
  const tr = (s) => (typeof window.t === 'function' ? window.t(s) : s);

  // [label, colour, key of its artist list in server.js]
  const BROWSE = [
    ['Pop', '#c2185b', 'pop'], ['Hip-Hop', '#b35c00', 'hiphop'], ['Rock', '#5b3fd6', 'rock'], ['Electronic', '#0b63c4', 'electronic'],
    ['Indie', '#1f7a3d', 'indie'], ['R&B', '#7b4b9e', 'rb'], ['Latin', '#b8326f', 'latin'], ['Metal', '#4a4f57', 'metal'],
    ['Jazz', '#0f6b5c', 'jazz'], ['Chill', '#2f6f8f', 'chill'], ['Workout', '#b8430f', 'workout'], ['Focus', '#5a3d6e', 'focus'],
    ['Party', '#a81578', 'party'], ['Sleep', '#2a3f7a', 'sleep'], ['Classical', '#7d2035', 'classical'], ['K-Pop', '#8e2580', 'kpop']
  ];

  let page = null;
  let scroller = null;
  let startEl = null;
  let resultsEl = null;
  let wrapper = null;
  let box = null;
  let input = null;
  let clearBtn = null;
  let backBtn = null;
  let resultsRoot = null;
  let placeholderNode = null;
  let origPlaceholder = '';
  let docked = false;
  let opened = false;
  let debounceTimer = 0;
  let switchHooked = false;
  let domReady = false;

  const S = () => window.state || {};

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function ensureDom() {
    if (domReady) return true;
    wrapper = document.querySelector('.search-box-wrapper');
    box = document.querySelector('.search-box');
    input = document.getElementById('search-input');
    clearBtn = document.getElementById('search-clear-btn');
    resultsRoot = document.getElementById('search-results-container');
    if (!wrapper || !box || !input || !resultsRoot || !document.body) return false;

    page = el('div');
    page.id = 'm-search-page';
    page.setAttribute('aria-hidden', 'true');
    page.innerHTML = '<div class="msx-scroll" id="msx-scroll"><div class="msx-start" id="msx-start"></div><div class="msx-results" id="msx-results"></div></div>';
    document.body.appendChild(page);
    scroller = page.querySelector('#msx-scroll');
    startEl = page.querySelector('#msx-start');
    resultsEl = page.querySelector('#msx-results');

    backBtn = el('button', 'msx-back');
    backBtn.id = 'msx-back';
    backBtn.type = 'button';
    backBtn.setAttribute('aria-label', 'Back');
    backBtn.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
    box.insertBefore(backBtn, box.firstChild);
    backBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      close();
    });

    input.setAttribute('enterkeyhint', 'search');
    origPlaceholder = input.getAttribute('placeholder') || '';

    // Chips: keep the type chips in one horizontally scrolling row; the platform switch goes below it.
    const chipsBar = document.getElementById('search-filter-chips');
    if (chipsBar && !chipsBar.querySelector('.msx-chip-scroll')) {
      const scrollRow = el('div', 'msx-chip-scroll');
      chipsBar.querySelectorAll(':scope > .search-chip').forEach((c) => scrollRow.appendChild(c));
      chipsBar.insertBefore(scrollRow, chipsBar.firstChild);
    }

    input.addEventListener('input', onInput);
    // Capture phase: take Enter before the desktop handlers (they would switch to the Home view).
    input.addEventListener('keydown', onKeydown, true);
    if (clearBtn) clearBtn.addEventListener('click', onClear);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    if (typeof window.bindCoverScrollSettle === 'function') window.bindCoverScrollSettle(scroller);
    startEl.addEventListener('click', onStartClick);

    if (mq && typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', () => { if (!isPhoneLayout()) { close(); undock(); } });
    }
    domReady = true;
    return true;
  }

  // The results container lives in the Discover view; on phones it is moved into the page while open.
  function dock() {
    if (docked || !resultsRoot) return;
    placeholderNode = document.createComment('search-results-home');
    resultsRoot.parentNode.insertBefore(placeholderNode, resultsRoot);
    resultsEl.appendChild(resultsRoot);
    docked = true;
  }

  function undock() {
    if (!docked || !resultsRoot) return;
    if (placeholderNode && placeholderNode.parentNode) {
      placeholderNode.parentNode.insertBefore(resultsRoot, placeholderNode);
      placeholderNode.remove();
    }
    placeholderNode = null;
    docked = false;
  }

  function hideResultsRoot() {
    if (!resultsRoot) return;
    resultsRoot.classList.add('hidden', 'view-hidden');
    resultsRoot.style.display = 'none';
  }

  function showResultsRoot() {
    if (!resultsRoot) return;
    resultsRoot.classList.remove('hidden', 'view-hidden');
    resultsRoot.style.display = '';
  }

  function clearResultsContent() {
    ['search-artist-card-container', 'search-albums-container', 'search-playlists-container', 'search-top-result-col', 'search-top-songs-list', 'search-tracks-list']
      .forEach((id) => { const n = document.getElementById(id); if (n) n.innerHTML = ''; });
  }

  /* ---------- start state ---------- */

  function getHistory() {
    try { return typeof window.getSearchHistory === 'function' ? (window.getSearchHistory() || []) : []; } catch (_) { return []; }
  }

  function historyThumb(entry) {
    try {
      if (entry.thumb) return entry.thumb;
      if (entry.track && typeof window.getTrackThumbUrl === 'function') return window.getTrackThumbUrl(entry.track) || '';
    } catch (_) {}
    return '';
  }

  function renderStart() {
    startEl.textContent = '';
    const frag = document.createDocumentFragment();

    const list = getHistory().slice(0, 8);
    if (list.length) {
      const sec = el('section', 'msx-sec msx-recents');
      const head = el('div', 'msx-sec-head');
      head.appendChild(el('h2', 'msx-sec-title', tr('Recent searches')));
      const clr = el('button', 'msx-link', tr('Clear'));
      clr.type = 'button';
      clr.dataset.act = 'clear-history';
      head.appendChild(clr);
      sec.appendChild(head);
      list.forEach((entry) => {
        const row = el('div', 'msx-recent');
        row.dataset.act = 'recent';
        row.dataset.key = entry.key || '';
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        const th = el('div', 'msx-recent-thumb' + (entry.kind === 'artist' ? ' round' : '') + (entry.kind === 'query' ? ' is-query' : ''));
        const src = entry.kind === 'query' ? '' : historyThumb(entry);
        if (src) {
          const img = document.createElement('img');
          img.alt = '';
          img.decoding = 'async';
          img.loading = 'lazy';
          img.addEventListener('error', () => img.remove());
          img.src = src;
          th.appendChild(img);
        } else {
          th.innerHTML = entry.kind === 'artist'
            ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>'
            : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/></svg>';
        }
        const info = el('div', 'msx-recent-info');
        info.appendChild(el('div', 'msx-recent-title', entry.title || ''));
        const sub = String(entry.subtitle || '').replace(/^(?:song|video|track|песня|видео|трек)\s*[·•]\s*/i, '').trim();
        const subText = entry.kind === 'track' ? sub : (sub || (entry.kind === 'artist' ? tr('Artist') : tr('Search')));
        if (subText) info.appendChild(el('div', 'msx-recent-sub', subText));
        const rm = el('button', 'msx-recent-x');
        rm.type = 'button';
        rm.dataset.act = 'remove';
        rm.setAttribute('aria-label', 'Remove');
        rm.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
        row.append(th, info, rm);
        sec.appendChild(row);
      });
      frag.appendChild(sec);
    }

    const browse = el('section', 'msx-sec msx-browse');
    browse.appendChild(el('h2', 'msx-sec-title', tr('Browse all')));
    const grid = el('div', 'msx-tiles');
    BROWSE.forEach(([label, color, key]) => {
      const tile = el('button', 'msx-tile');
      tile.type = 'button';
      tile.dataset.act = 'tile';
      tile.dataset.label = label;
      tile.dataset.key = key;
      tile.style.setProperty('--tile-a', color);
      tile.appendChild(el('span', 'msx-tile-art'));
      tile.appendChild(el('span', 'msx-tile-label', tr(label)));
      grid.appendChild(tile);
    });
    if (window.RiffGenre) window.RiffGenre.decorate(grid);
    browse.appendChild(grid);
    frag.appendChild(browse);
    startEl.appendChild(frag);
  }

  function onStartClick(e) {
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.dataset.act;
    if (act === 'tile') {
      const d = actEl.dataset;
      try { input.blur(); } catch (_) {}
      if (window.RiffGenre) window.RiffGenre.open({ label: tr(d.label), key: d.key, color: actEl.style.getPropertyValue('--tile-a') });
    } else if (act === 'clear-history') {
      if (typeof window.saveSearchHistory === 'function') window.saveSearchHistory([]);
      renderStart();
    } else if (act === 'remove') {
      e.stopPropagation();
      const row = actEl.closest('.msx-recent');
      const key = row && row.dataset.key;
      if (key && typeof window.saveSearchHistory === 'function') {
        window.saveSearchHistory(getHistory().filter((h) => h.key !== key));
        renderStart();
      }
    } else if (act === 'recent') {
      const key = actEl.dataset.key;
      const entry = getHistory().find((h) => h.key === key);
      if (entry) openHistoryEntry(entry);
    }
  }

  function openHistoryEntry(entry) {
    if (entry.kind === 'track' && entry.track) {
      if (typeof window.playTrack === 'function') window.playTrack(entry.track, [entry.track], 0, 'search');
      if (typeof window.recordSearchTrack === 'function') window.recordSearchTrack(entry.track);
      renderStart();
    } else if (entry.kind === 'artist') {
      if (typeof window.recordSearchArtist === 'function') window.recordSearchArtist(entry.title, entry.thumb, entry.verified);
      if (typeof window.openArtistProfile === 'function') window.openArtistProfile(entry.title);
    } else {
      runQuery(entry.query || entry.title || '', { record: true, fill: true });
    }
  }

  /* ---------- state switching ---------- */

  function showStart() {
    S().searchToken = (S().searchToken || 0) + 1;
    S().searchQuery = '';
    S().searchHasMore = false;
    hideResultsRoot();
    clearResultsContent();
    renderStart();
    startEl.hidden = false;
    page.classList.remove('has-results');
    scroller.scrollTop = 0;
  }

  function showResults() {
    startEl.hidden = true;
    page.classList.add('has-results');
    showResultsRoot();
  }

  function runQuery(q, opts) {
    q = String(q || '').trim();
    if (!q) { showStart(); return; }
    opts = opts || {};
    if (opts.fill) {
      input.value = q;
      if (clearBtn) clearBtn.classList.remove('hidden');
      input.blur();
    }
    showResults();
    scroller.scrollTop = 0;
    if (typeof window.performSearch === 'function') {
      window.performSearch(q, { inPage: true, record: opts.record !== false });
    }
  }

  /* ---------- input handlers ---------- */

  function onInput() {
    if (!opened) return;
    clearTimeout(debounceTimer);
    const q = input.value.trim();
    if (!q) { showStart(); return; }
    debounceTimer = setTimeout(() => runQuery(q, { record: false }), 380);
  }

  function onKeydown(e) {
    if (!opened) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      clearTimeout(debounceTimer);
      const q = input.value.trim();
      if (q) { input.blur(); runQuery(q, { record: true }); }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      close();
    }
  }

  function onClear() {
    if (!opened) return;
    clearTimeout(debounceTimer);
    showStart();
    try { input.focus(); } catch (_) {}
  }

  function onScroll() {
    if (!opened) return;
    if (document.activeElement === input && scroller.scrollTop > 12) input.blur();
    if (page.classList.contains('has-results') && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 320) {
      if (typeof window.loadMoreSearchResults === 'function') window.loadMoreSearchResults();
    }
  }

  /* ---------- open / close ---------- */

  function syncNav() {
    if (typeof window.updateBottomNavActiveState === 'function') {
      try { window.updateBottomNavActiveState(S().currentView); } catch (_) {}
    }
  }

  // Any navigation (Home, Library, an artist/album/playlist opened from the results) closes the page.
  function hookSwitchView() {
    if (switchHooked || typeof window.switchView !== 'function') return;
    switchHooked = true;
    const original = window.switchView;
    window.switchView = function (view) {
      if (opened) close();
      const out = original.apply(this, arguments);
      // Coming back from something opened on a genre page returns to that page.
      if (window.RiffGenre) window.RiffGenre.onViewChange(view);
      return out;
    };
  }

  function open(opts) {
    if (!isPhoneLayout() || !ensureDom()) return false;
    if (opened) {
      try { input.focus(); } catch (_) {}
      return true;
    }
    dock();
    hookSwitchView();
    opened = true;
    input.value = '';
    if (clearBtn) clearBtn.classList.add('hidden');
    input.setAttribute('placeholder', tr('What do you want to play?'));
    document.body.classList.add('mobile-search-active');
    wrapper.classList.add('mobile-search-open');
    page.classList.add('open');
    page.setAttribute('aria-hidden', 'false');
    showStart();
    syncNav();
    if (opts && opts.noFocus) return true;
    setTimeout(() => { if (opened) { try { input.focus(); } catch (_) {} } }, 60);
    return true;
  }

  function close() {
    if (!opened) return false;
    opened = false;
    if (window.RiffGenre) window.RiffGenre.hide();
    clearTimeout(debounceTimer);
    S().searchToken = (S().searchToken || 0) + 1;
    S().searchQuery = '';
    S().searchHasMore = false;
    try { input.blur(); } catch (_) {}
    input.value = '';
    input.setAttribute('placeholder', origPlaceholder);
    if (clearBtn) clearBtn.classList.add('hidden');
    document.body.classList.remove('mobile-search-active');
    wrapper.classList.remove('mobile-search-open');
    page.classList.remove('open', 'has-results');
    page.setAttribute('aria-hidden', 'true');
    // Leave the legacy "search results visible" flags in the hidden state.
    hideResultsRoot();
    clearResultsContent();
    syncNav();
    return true;
  }

  window.RiffSearchPage = { open, close, isOpen: () => opened, isPhoneLayout };
  // Replaces the old drop-down popup (see initMobileSearch in mobile-ui.js).
  window.openMobileSearch = function () { return window.RiffSearchPage.open(); };
  // The Android back button lands here: a genre page goes back to the tiles first.
  window.closeMobileSearch = function () {
    if (opened && window.RiffGenre && window.RiffGenre.isOpen()) { window.RiffGenre.back(); return true; }
    return window.RiffSearchPage.close();
  };
})();
