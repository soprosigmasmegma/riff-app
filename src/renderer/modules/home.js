// A record picks up speed when a song starts, like a turntable. Call it on every update;
// it only acts when playback starts or the song changes. The CSS class does the play/pause.
window.riffSpinUp = (el, playing, song) => {
  if (!el) return;
  const key = playing ? song : '';
  if (el.riffSong === key) return;
  el.riffSong = key;
  cancelAnimationFrame(el.riffRamp);
  if (!playing) return;
  const began = performance.now();
  const step = now => {
    const x = Math.min(1, Math.max(0, (now - began) / 2500));
    el.getAnimations().forEach(a => { a.playbackRate = 0.02 + 0.98 * x * x; });
    if (x < 1) el.riffRamp = requestAnimationFrame(step);
  };
  step(began);
};

// Home header: greet by time of day instead of the word "Home" (English UI only,
// so translated installs keep their own heading).
(() => {
  const update = () => {
    const h2 = document.querySelector('#sp-quick-sec h2');
    const label = h2 && h2.querySelector('span');
    if (!label) return;
    const hour = new Date().getHours();
    const word = hour >= 5 && hour < 12 ? 'Good morning'
      : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening';
    if (label.textContent.trim() === 'Home') h2.dataset.greeting = word;
    else delete h2.dataset.greeting;
  };
  const start = () => {
    update();
    const h2 = document.querySelector('#sp-quick-sec h2');
    // The translator rewrites the label after a language change.
    if (h2) new MutationObserver(update).observe(h2, { childList: true, subtree: true, characterData: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

// Phone home header: a record of what you were last playing, spinning while it plays.
(() => {
  if (!matchMedia('(max-width: 768px)').matches) return;
  let card, shown = '';
  const last = () => {
    if (window.state && state.currentTrack) return state.currentTrack;
    try { return (JSON.parse(localStorage.getItem('devsize_history')) || [])[0] || null; } catch (_) { return null; }
  };
  const esc = url => String(url || '').replace(/["\\\n]/g, c => encodeURIComponent(c));
  const update = () => {
    if (document.hidden) return;
    const home = document.getElementById('sp-home');
    if (!home) return;
    if (!card) {
      card = document.createElement('div');
      card.id = 'riff-now';
      card.innerHTML = '<div class="rn-wash"></div><div class="rn-disc"><i></i></div><div class="rn-text"><small></small><b></b><span></span></div><button type="button" aria-label="Play or pause"></button>';
      card.addEventListener('click', e => {
        const t = last();
        if (!t) return;
        const current = window.state && state.currentTrack;
        if (e.target.closest('button')) {
          if (current) document.getElementById('btn-play-pause')?.click();
          else window.playTrack?.(t);
        } else if (current) window.openTvKaraoke?.();
        else window.playTrack?.(t);
        setTimeout(update, 250);
      });
      home.insertBefore(card, document.getElementById('sp-quick-sec'));
    }
    const t = last();
    card.hidden = !t;
    if (!t) return;
    const audio = (window.audioEngine && window.audioEngine._attachedElement) || document.querySelector('audio');
    const playing = !!(window.state && state.currentTrack && audio && !audio.paused);
    card.classList.toggle('playing', playing);
    window.riffSpinUp(card.querySelector('.rn-disc'), playing, t.title + '|' + t.artist);
    const art = t.cover || t.thumbnail || t.artwork || '';
    const key = [t.title, t.artist, art, playing].join('|');
    if (key === shown) return;
    shown = key;
    card.querySelector('small').textContent = playing ? 'Now spinning' : 'Pick up where you left off';
    card.querySelector('b').textContent = t.title || '';
    card.querySelector('span').textContent = t.artist || '';
    const image = art ? `url("${esc(art)}")` : 'none';
    card.querySelector('.rn-wash').style.backgroundImage = image;
    card.querySelector('.rn-disc i').style.backgroundImage = image;
  };
  const start = () => {
    update();
    setInterval(update, 1000);
    // react at once to play and pause, not up to a second later
    document.addEventListener('play', update, true);
    document.addEventListener('pause', update, true);
    document.addEventListener('visibilitychange', update);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

// Two Home shelves that don't look like the others: mood tiles and an artist spotlight.
(() => {
  if (!matchMedia('(max-width: 768px)').matches) return;
  const MOODS = [
    ['Chill', 'chill vibes songs', '#2dd4bf', '#0f766e'], ['Energy', 'high energy hits', '#fb7185', '#be123c'],
    ['Night drive', 'night drive synthwave', '#8b5cf6', '#3730a3'], ['Focus', 'focus instrumental beats', '#38bdf8', '#1d4ed8'],
    ['Sad hours', 'sad songs', '#64748b', '#1e293b'], ['Party', 'party anthems', '#f59e0b', '#c2410c']
  ];
  const port = () => (window.state && state.serverPort) || (typeof state !== 'undefined' && state.serverPort) || 38472;
  const getJson = path => fetch('http://127.0.0.1:' + port() + path).then(r => r.json()).catch(() => null);

  async function playMood(button, query) {
    if (button.classList.contains('busy')) return;
    button.classList.add('busy');
    const data = await getJson('/api/search?platform=ytmusic&limit=25&q=' + encodeURIComponent(query));
    button.classList.remove('busy');
    const list = ((data && (data.tracks || data.results)) || []).filter(t => t && t.title);
    if (!list.length) { window.showToast?.('Could not load this mood. Check your internet.', 'warn'); return; }
    list.sort(() => Math.random() - 0.5);
    window.playTrack(list[0], list, 0, 'radio');
  }

  // The artist you play and like the most; a different one of the top three each day.
  function favourite() {
    const count = new Map();
    for (const key of ['devsize_history', 'devsize_favorites']) {
      let list = [];
      try { list = JSON.parse(localStorage.getItem(key)) || []; } catch (_) {}
      for (const t of list) {
        const name = String((t && t.artist) || '').split(/\s*(?:,|&| feat\.? )\s*/i)[0].trim();
        if (name && !/^(unknown|artist)/i.test(name)) count.set(name, (count.get(name) || 0) + 1);
      }
    }
    const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
    return top.length ? top[new Date().getDate() % top.length] : '';
  }

  const start = () => {
    const home = document.getElementById('sp-home');
    if (!home) return;
    const mood = document.createElement('section');
    mood.className = 'sp-section'; mood.id = 'rm-mood';
    mood.innerHTML = '<h2><span>Pick a mood</span></h2><div class="rm-grid"></div>';
    for (const [name, query, a, b] of MOODS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.style.background = `linear-gradient(135deg, ${a}, ${b})`;
      button.addEventListener('click', () => playMood(button, query));
      mood.lastChild.appendChild(button);
    }
    const spot = document.createElement('section');
    spot.className = 'sp-section'; spot.id = 'rm-spot'; spot.hidden = true;
    spot.innerHTML = '<button type="button"><span><small>Your artist spotlight</small><b></b></span></button>';

    // The app reorders its own shelves, so ours are put back in place when that happens.
    const place = () => {
      const chart = document.getElementById('sp-chart-sec'), made = document.getElementById('sp-made-sec');
      if (chart && chart.parentNode === home && chart.nextElementSibling !== mood) home.insertBefore(mood, chart.nextElementSibling);
      if (made && made.parentNode === home && made.nextElementSibling !== spot) home.insertBefore(spot, made.nextElementSibling);
    };
    home.appendChild(mood); home.appendChild(spot);
    place();
    new MutationObserver(place).observe(home, { childList: true });

    const name = favourite();
    if (!name) return;
    spot.querySelector('b').textContent = name;
    spot.querySelector('button').addEventListener('click', () => window.renderArtistView(name));
    spot.hidden = false;
    setTimeout(async () => {
      const data = await getJson('/api/artist?name=' + encodeURIComponent(name));
      const art = data && data.artist && (data.artist.banner || data.artist.avatar);
      if (art) spot.querySelector('button').style.backgroundImage = `url("${String(art).replace(/"/g, '%22')}")`;
    }, 2500);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

// Holiday greeting while the winter theme is on.
(() => {
  const set = () => {
    const h2 = document.querySelector('#sp-quick-sec h2[data-greeting]');
    if (!h2) return;
    const hour = new Date().getHours();
    const word = document.documentElement.classList.contains('riff-winter') ? 'Happy holidays'
      : hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening';
    if (h2.dataset.greeting !== word) h2.dataset.greeting = word;
  };
  setInterval(set, 1000);
})();
