/* Phone Now Playing views. Tap the cover or swipe sideways:
     0  normal player
     1  lyrics over a slowly moving cover
     2  full-screen visualizer (tap to change the look)
   The visualizer listens through its own high-resolution analyser. */
(function () {
  'use strict';
  if (window.RiffNpViz) return;

  // Pitch ranges, the closest a finished mix comes to separate instruments.
  var PARTS = [
    { lo: 30, hi: 150 },    // bass and kick
    { lo: 150, hi: 500 },   // low notes
    { lo: 500, hi: 2000 },  // voice
    { lo: 2000, hi: 5000 }, // guitar and snare
    { lo: 5000, hi: 10500 } // cymbals
  ];
  var N = PARTS.length, STYLES = ['Radial', 'Liquid', 'Aurora', 'Galaxy'];
  var view = 0, raf = 0, lastT = 0, flow = 0;
  var canvas = null, ctx = null, box = null, label = null, bg = null, W = 0, H = 0;
  var taps = null, tapSrc = null, buf = new Float32Array(1024);
  var lv = new Float32Array(N), loudest = new Float32Array(N);
  var SUB = 6, det = new Float32Array(N * SUB), bins = new Uint8Array(512), shift = 0;
  var songSrc = '', scans = {};
  var lastBeat = 0, prevLow = 0, punch = 0, beat = false;
  var drop = 0, quick = 0, usual = 0, heard = 0, lastDrop = 0;
  var rings = [], stars = [], hue = 260, coverSrc = '', swiped = 0;

  function root() { return document.getElementById('tv-karaoke'); }
  function phone() { try { return matchMedia('(max-width: 768px)').matches; } catch (_) { return true; } }
  function isOpen() {
    var t = root();
    return !!(window.state && state.isTvKaraokeOpen && t && !t.classList.contains('hidden'));
  }
  function style() {
    var n = parseInt(localStorage.getItem('riff_np_style') || '0', 10);
    return n >= 0 && n < STYLES.length ? n : 0;
  }
  function coverImg() {
    var i = document.getElementById('tvk-art-img');
    return i && i.complete && i.naturalWidth ? i : null;
  }

  function filtered(context, source, part) {
    var hp = context.createBiquadFilter(), lp = context.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = part.lo;
    lp.type = 'lowpass'; lp.frequency.value = part.hi;
    source.connect(hp); hp.connect(lp);
    return lp;
  }

  // Listens to the song itself, ahead of the app's volume and effects.
  function listeners() {
    var eng = window.audioEngine;
    var src = eng && (eng.mediaSource || (eng.getAnalyserNode && eng.getAnalyserNode()));
    if (!src) return null;
    if (src !== tapSrc) {
      try {
        taps = PARTS.map(function (part) {
          var a = src.context.createAnalyser();
          a.fftSize = 1024;
          a.smoothingTimeConstant = 0.3;
          filtered(src.context, src, part).connect(a);
          return a;
        });
        tapSrc = src;
      } catch (_) { return null; }
    }
    return taps;
  }

  // Reads the whole song once, so that each part's loudest moment is known from the start.
  function scan(url) {
    var Off = window.OfflineAudioContext, el = window.audioEngine && audioEngine._attachedElement;
    var dur = (el && el.duration) || (window.state && state.duration) || 0;
    if (!Off || !url || url in scans || dur > 720) return;
    scans[url] = null;
    var rate = 22050;
    fetch(url).then(function (r) { if (!r.ok) throw 0; return r.arrayBuffer(); })
      .then(function (data) { return new Off(1, 1, rate).decodeAudioData(data); })
      .then(function (song) {
        var off = new Off(N, song.length, rate), src = off.createBufferSource(), merge = off.createChannelMerger(N);
        src.buffer = song;
        PARTS.forEach(function (part, i) {
          var mono = off.createGain();
          mono.channelCount = 1; mono.channelCountMode = 'explicit';
          filtered(off, src, part).connect(mono); mono.connect(merge, 0, i);
        });
        merge.connect(off.destination);
        src.start();
        return off.startRendering();
      })
      .then(function (out) {
        var peaks = [];
        for (var i = 0; i < N; i++) {
          var d = out.getChannelData(i), levels = [];
          for (var p = 0; p + 512 <= d.length; p += 512) {
            var sum = 0;
            for (var q = p; q < p + 512; q++) sum += d[q] * d[q];
            levels.push(Math.sqrt(sum / 512));
          }
          levels.sort(function (x, y) { return x - y; });
          peaks.push(levels[Math.floor(levels.length * 0.985)] || 0);
        }
        scans[url] = peaks;
      })
      .catch(function () {}); // not readable: keep using the loudest heard so far
  }

  // Small differences inside a range, so its bars don't all move as one block.
  function detail(i, an, dt) {
    var raw = [], mean = 0, j;
    if (an) an[i].getByteFrequencyData(bins);
    var hz = tapSrc ? tapSrc.context.sampleRate / 1024 : 43;
    for (j = 0; j < SUB; j++) {
      var f = PARTS[i].lo * Math.pow(PARTS[i].hi / PARTS[i].lo, (j + 0.5) / SUB) / hz;
      var b = Math.floor(f), t = f - b;
      raw[j] = an ? (bins[b] * (1 - t) + bins[b + 1] * t) / 255 : 0;
      mean += raw[j] / SUB;
    }
    for (j = 0; j < SUB; j++) {
      var dev = Math.max(-1, Math.min(1, (raw[j] - mean) * 6));
      var at = i * SUB + j;
      det[at] += (dev - det[at]) * (1 - Math.exp(-dt / 0.08));
    }
  }

  // A drop: much louder all of a sudden than the last several seconds. Everything goes bigger for a while.
  function surge(dt, now, rms, playing) {
    drop *= Math.exp(-dt / 3.5);
    if (!playing) return;
    var sum = 0, max = 0;
    for (var i = 0; i < N; i++) { sum += rms[i]; max += Math.max(loudest[i], 0.01); }
    var e = sum / max;
    heard += dt;
    quick += (e - quick) * (1 - Math.exp(-dt / 0.12));
    // "Usual" follows slowly, so a few quiet seconds are needed before the next drop can count.
    usual = heard < 1 ? quick : usual + (quick - usual) * (1 - Math.exp(-dt / 4));
    if (heard > 4 && quick > 0.3 && quick > usual * 1.7 && now - lastDrop > 8000) {
      lastDrop = now; drop = 1; punch = 1;
      rings.push({ age: 0, s: 1 });
    }
  }

  function readAudio(dt, now) {
    var el = window.audioEngine && audioEngine._attachedElement;
    var url = (el && (el.currentSrc || el.src)) || '';
    if (url !== songSrc) { songSrc = url; loudest.fill(0); heard = 0; usual = 0; quick = 0; drop = 0; scan(url); }
    var playing = !!(window.state && state.isPlaying);
    var an = playing ? listeners() : null;
    var known = scans[url], rms = [], top = 0, i;
    for (i = 0; i < N; i++) {
      var sum = 0;
      if (an) {
        an[i].getFloatTimeDomainData(buf);
        for (var j = 0; j < buf.length; j++) sum += buf[j] * buf[j];
      }
      // Undo the player's volume, so it matches what the scan read from the file.
      rms[i] = Math.sqrt(sum / buf.length) / (el && el.volume > 0.05 ? el.volume : 1);
      // Without a finished scan, "loudest" grows as the song goes and never shrinks.
      loudest[i] = known ? known[i] : Math.max(loudest[i], rms[i]);
      top = Math.max(top, loudest[i]);
    }
    for (i = 0; i < N; i++) {
      // The floor keeps a nearly silent part from being blown up into noise.
      var tgt = an ? Math.min(1, rms[i] / Math.max(loudest[i], top * 0.12, 0.01)) : 0;
      tgt = Math.pow(tgt, 1.5); // wider gap between quiet and loud: punchier
      // Snaps up, falls a little slower.
      lv[i] += (tgt - lv[i]) * (1 - Math.exp(-dt / (tgt > lv[i] ? 0.018 : 0.17)));
      detail(i, an, dt);
    }
    surge(dt, now, rms, !!an);
    var low = an ? rms[0] / Math.max(loudest[0], 0.01) : 0;
    beat = low - prevLow > 0.15 && now - lastBeat > 260;
    prevLow = low;
    punch *= Math.exp(-dt / 0.18);
    if (beat) { lastBeat = now; punch = Math.min(1, low); }
  }

  // Colour follows the cover. Where the picture may not be read, it is derived from its address.
  function syncCover() {
    var i = document.getElementById('tvk-art-img');
    var src = (i && (i.currentSrc || i.src)) || '';
    if (src === coverSrc) return;
    coverSrc = src;
    if (bg) bg.firstChild.style.backgroundImage = src ? 'url("' + src.replace(/"/g, '%22') + '")' : 'none';
    var h = 0;
    for (var k = 0; k < src.length; k++) h = (h * 31 + src.charCodeAt(k)) % 360;
    hue = h;
    if (!src) return;
    var probe = new Image();
    probe.crossOrigin = 'anonymous';
    probe.onload = function () {
      if (src !== coverSrc) return;
      try {
        var c = document.createElement('canvas'); c.width = c.height = 12;
        var x = c.getContext('2d'); x.drawImage(probe, 0, 0, 12, 12);
        var d = x.getImageData(0, 0, 12, 12).data, sx = 0, sy = 0, weight = 0;
        for (var p = 0; p < d.length; p += 4) {
          var r = d[p], g = d[p + 1], b = d[p + 2];
          var max = Math.max(r, g, b), diff = max - Math.min(r, g, b);
          if (diff < 24) continue;
          var a = max === r ? (g - b) / diff : max === g ? (b - r) / diff + 2 : (r - g) / diff + 4;
          sx += Math.cos(a * Math.PI / 3) * diff; sy += Math.sin(a * Math.PI / 3) * diff; weight += diff;
        }
        if (weight > 600) hue = (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360;
      } catch (_) {}
    };
    probe.src = src;
  }

  // p runs 0..1 from bass to cymbals. Neighbours blend, and the whole palette keeps turning.
  function tone(p, light, alpha) {
    return 'hsla(' + Math.round((hue + shift + p * 210) % 360) + ',92%,' + light + '%,' + alpha + ')';
  }
  function average() { var s = 0; for (var i = 0; i < N; i++) s += lv[i]; return s / N; }
  function value(k, j) { return Math.max(0, Math.min(1.25, lv[k] * (1 + det[k * SUB + j] * 0.32) * (1 + drop * 0.45))); }
  // The level at any point from bass (0) to cymbals (1), eased between neighbours.
  function level(p) {
    var x = Math.max(0, Math.min(1, p)) * (N * SUB - 1), a = Math.floor(x), b = Math.min(N * SUB - 1, a + 1);
    var t = (1 - Math.cos((x - a) * 3.14159)) / 2;
    var va = value(Math.floor(a / SUB), a % SUB), vb = value(Math.floor(b / SUB), b % SUB);
    return va + (vb - va) * t;
  }
  // A colour wheel around the centre, the same on both sides.
  function wheel(cx, cy, light, alpha, from, span) {
    var g = ctx.createConicGradient(1.5708, cx, cy);
    for (var i = 0; i <= 10; i++) g.addColorStop(i / 10, tone(from + span * (1 - Math.abs(i / 5 - 1)), light, alpha));
    return g;
  }

  function disc(x, y, r) {
    var img = coverImg();
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.clip();
    if (img) {
      var s = Math.min(img.naturalWidth, img.naturalHeight);
      ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, x - r, y - r, r * 2, r * 2);
    } else { ctx.fillStyle = hsl(0, 30, 1); ctx.fillRect(x - r, y - r, r * 2, r * 2); }
    ctx.restore();
  }

  function glow(x, y, r, alpha, p) {
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, tone(p || 0, 55, alpha)); g.addColorStop(0.55, tone((p || 0) + 0.35, 45, alpha * 0.3));
    g.addColorStop(1, tone((p || 0) + 0.7, 40, 0));
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Wide and faint under narrow and bright: a neon glow without the cost of blur.
  function neon(paint, width, alpha) {
    ctx.strokeStyle = paint;
    ctx.globalAlpha = 0.16 * alpha; ctx.lineWidth = width * 3.6; ctx.stroke();
    ctx.globalAlpha = alpha; ctx.lineWidth = width; ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function radial(cx, cy, unit) {
    var r = unit * 0.23 * (1 + punch * 0.1), n = 128, i;
    glow(cx, cy, unit * (0.75 + punch * 0.25), 0.2 + average() * 0.3 + punch * 0.2);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (i = 0; i < n; i++) {
      var q = (i + 0.5) / n, v = level(1 - Math.abs(q * 2 - 1));
      var a = q * 6.2832 + 1.5708, c = Math.cos(a), s = Math.sin(a);
      var from = r + unit * 0.028, to = from + 1 + v * unit * 0.215, back = r + unit * 0.012 - v * unit * 0.03;
      ctx.moveTo(cx + c * from, cy + s * from); ctx.lineTo(cx + c * to, cy + s * to);
      ctx.moveTo(cx + c * back, cy + s * back); ctx.lineTo(cx + c * (r + unit * 0.012), cy + s * (r + unit * 0.012));
    }
    neon(wheel(cx, cy, 64, 1, 0, 1), Math.max(2, unit * 0.008), 1);
    ctx.globalCompositeOperation = 'source-over';
    disc(cx, cy, r);
  }

  // Soft blobs of light that swell and wobble around the cover, one mostly per range.
  function liquid(cx, cy, unit) {
    var r = unit * 0.2 * (1 + punch * 0.1 + drop * 0.08), steps = 96;
    glow(cx, cy, unit * (0.85 + drop * 0.25), 0.16 + average() * 0.3 + punch * 0.2 + drop * 0.2);
    ctx.globalCompositeOperation = 'lighter';
    for (var k = N - 1; k >= 0; k--) {
      var v = value(k, 2), w = value((k + 1) % N, 3);
      var base = r + unit * (0.025 + k * 0.028) + v * unit * 0.06;
      ctx.beginPath();
      for (var j = 0; j < steps; j++) {
        var a = j / steps * 6.2832;
        var rr = base + unit * (v * 0.04 * Math.sin(a * (2 + k % 3) + flow * (0.9 + k * 0.2) + k) +
          w * 0.022 * Math.sin(a * (4 + k % 2) - flow * (1.3 + k * 0.1) + k * 2));
        var x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
        if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.closePath();
      var g = ctx.createRadialGradient(cx, cy, r * 0.8, cx, cy, base + unit * 0.06);
      g.addColorStop(0, tone(k / N, 55, 0.02));
      g.addColorStop(1, tone(k / N, 60, 0.12 + v * 0.28));
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = tone(k / N, 72, 0.25 + v * 0.6); ctx.lineWidth = 1.2; ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    disc(cx, cy, r);
  }

  // The one-off burst and flash of a drop, over whichever look is showing.
  function burst(cx, cy, dt) {
    ctx.globalCompositeOperation = 'lighter';
    for (var i = rings.length - 1; i >= 0; i--) {
      var o = rings[i];
      o.age += dt / 1.1;
      if (o.age >= 1) { rings.splice(i, 1); continue; }
      var fade = (1 - o.age) * (1 - o.age);
      ctx.fillStyle = tone(0.2, 65, fade * fade * 0.22); ctx.fillRect(0, 0, W, H);
      ctx.beginPath(); ctx.arc(cx, cy, Math.hypot(W, H) * 0.6 * (1 - fade), 0, 6.2832);
      neon(tone(o.age, 70, 1), 2 + fade * 10, fade);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function curve(pts) {
    ctx.lineTo(0, pts[0]);
    var step = W / (pts.length - 1);
    for (var i = 1; i < pts.length; i++) {
      var mx = (i - 0.5) * step;
      ctx.bezierCurveTo(mx, pts[i - 1], mx, pts[i], i * step, pts[i]);
    }
  }

  function aurora() {
    glow(W / 2, H * 0.55, H * 0.6, 0.1 + average() * 0.22 + punch * 0.18, 0.2);
    ctx.globalCompositeOperation = 'lighter';
    // cymbals at the top, bass at the bottom
    for (var k = N - 1; k >= 0; k--) {
      var v = lv[k], mid = H * (0.77 - k * 0.12), amp = H * (0.012 + v * 0.02), pts = [];
      for (var i = 0; i <= 12; i++) {
        var x = i / 12, own = value(k, Math.round(x * (SUB - 1)));
        pts.push(mid - own * H * 0.13 * Math.pow(Math.sin((0.08 + x * 0.84) * 3.1416), 0.8) +
          Math.sin(x * (5 + k) + flow * (0.7 + k * 0.15) + k * 1.7) * amp);
      }
      var across = ctx.createLinearGradient(0, 0, W, 0);
      for (i = 0; i <= 4; i++) across.addColorStop(i / 4, tone((k + i / 4 * 1.4) / N, 60, 1));
      ctx.beginPath(); ctx.moveTo(0, H); curve(pts); ctx.lineTo(W, H); ctx.closePath();
      ctx.fillStyle = across; ctx.globalAlpha = 0.035 + v * 0.1; ctx.fill(); ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.moveTo(0, pts[0]); curve(pts);
      neon(across, 1.5 + v * 4, 0.45 + v * 0.55);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function galaxy(cx, cy, unit, dt) {
    var i;
    if (!stars.length) {
      for (i = 0; i < 220; i++) stars.push({ a: Math.random() * 6.2832, p: (i + Math.random()) / 220, j: Math.random() - 0.5, v: 0.08 + Math.random() * 0.12 });
    }
    glow(cx, cy, unit * (0.32 + lv[0] * 0.3 + punch * 0.15), 0.45 + punch * 0.4);
    ctx.globalCompositeOperation = 'lighter';
    var far = Math.max(W, H) * 0.48, start = unit * 0.09;
    ctx.lineCap = 'round';
    for (i = 0; i < stars.length; i++) {
      var s = stars[i], v = level(s.p);
      s.a += s.v * (0.45 + v * 1.6 + punch * 0.8 + drop * 1.5) * dt;
      var d = (start + (s.p + s.j * 0.12) * (far - start)) * (1 + punch * 0.09) + v * unit * 0.08;
      ctx.beginPath(); ctx.arc(cx, cy, Math.abs(d), s.a - 0.03 - v * 0.34, s.a);
      neon(tone(s.p, 58 + v * 20, 1), 1 + v * 4.5, 0.22 + v * 0.78);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function frame(now) {
    raf = 0;
    if (view !== 2 || !isOpen() || document.hidden) return;
    raf = requestAnimationFrame(frame);
    if (now - lastT < 7.5) return;
    var dt = Math.min(0.1, (now - (lastT || now - 8)) / 1000);
    lastT = now;
    readAudio(dt, now);
    syncCover();
    var w = box.clientWidth, h = box.clientHeight, d = Math.min(1.5, window.devicePixelRatio || 1);
    if (w !== W || h !== H) {
      W = w; H = h;
      canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = '#07070a'; ctx.fillRect(0, 0, W, H);
    shift = (shift + dt * (9 + average() * 18)) % 360;
    flow += dt * (1.4 + drop * 2);
    var cx = W / 2, cy = H * 0.47, unit = Math.min(W, H);
    var s = style();
    ctx.save();
    var zoom = 1 + drop * (0.04 + punch * 0.09); // the camera kicks during a drop
    ctx.translate(cx, cy); ctx.scale(zoom, zoom); ctx.translate(-cx, -cy);
    if (s === 0) radial(cx, cy, unit);
    else if (s === 1) liquid(cx, cy, unit);
    else if (s === 2) aurora();
    else galaxy(cx, cy, unit, dt);
    ctx.restore();
    burst(cx, cy, dt);
  }
  function run() {
    if (!raf && view === 2 && isOpen() && !document.hidden) { lastT = 0; raf = requestAnimationFrame(frame); }
  }

  function say(text) {
    label.textContent = text;
    label.classList.remove('show'); void label.offsetWidth; label.classList.add('show');
  }

  function build() {
    var t = root();
    if (bg || !t) return !!bg;
    bg = document.createElement('div'); bg.id = 'np-cover-bg';
    bg.appendChild(document.createElement('div'));
    t.insertBefore(bg, t.firstChild);
    box = document.createElement('div'); box.id = 'np-stage';
    canvas = document.createElement('canvas');
    label = document.createElement('span');
    box.appendChild(canvas); box.appendChild(label);
    t.appendChild(box);
    ctx = canvas.getContext('2d');
    box.addEventListener('click', function (e) {
      e.stopPropagation();
      if (Date.now() - swiped < 400) return;
      var n = (style() + 1) % STYLES.length;
      localStorage.setItem('riff_np_style', String(n));
      say(STYLES[n]);
    });
    return true;
  }

  function lyricsShown() { var t = root(); return t.classList.contains('tvk-lyrics-open') && !t.classList.contains('tv-nolyrics'); }
  function lyrics(on) {
    var b = document.getElementById('btn-tvk-lyrics-toggle');
    if (b && lyricsShown() !== on) b.click();
  }

  function setView(n) {
    if (!build()) return;
    var t = root();
    // A song without lyrics has nothing to show on the lyrics page.
    if (n === 1 && t.classList.contains('tv-nolyrics')) n = view === 0 ? 2 : 0;
    if (n === view) return;
    view = n;
    lyrics(n === 1);
    t.classList.toggle('np-view-lyrics', n === 1);
    t.classList.toggle('np-view-viz', n === 2);
    if (n === 1) { bg.dataset.move = String(Math.floor(Math.random() * 3)); coverSrc = ''; syncCover(); }
    if (n === 2) { W = 0; rings.length = 0; say('Tap to change · swipe to go back'); run(); }
    else if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }

  // Keeps the views in step when the player closes or lyrics are toggled by their own button.
  function sync() {
    // a class instead of body:has(), which made every menu restyle the whole app
    document.body.classList.toggle('np-player-open', isOpen());
    if (!isOpen()) { if (view) { view = 0; root().classList.remove('np-view-lyrics', 'np-view-viz'); if (raf) { cancelAnimationFrame(raf); raf = 0; } } return; }
    if (view === 2) { run(); return; }
    var on = lyricsShown();
    if (on !== (view === 1)) setView(on ? 1 : 0);
    else if (view === 1) syncCover();
  }

  // Lesser-used bottom buttons live in the menu instead; the menu item presses the hidden original.
  function moveToMenu(id, text) {
    var original = document.getElementById(id), before = document.getElementById('btn-tvk-menu-edit');
    if (!original || !before) return;
    var item = document.createElement('button');
    item.type = 'button'; item.className = 'tvk-menu-item';
    var icon = original.querySelector('svg, i');
    if (icon) item.appendChild(icon.cloneNode(true));
    var span = document.createElement('span'); span.textContent = text; item.appendChild(span);
    item.addEventListener('click', function () {
      if (window.closeTvkMoreSheet) window.closeTvkMoreSheet();
      original.click();
    });
    before.parentNode.insertBefore(item, before);
  }

  // One "Lyrics tools" row in the menu instead of six; it starts closed each time.
  function foldLyricTools() {
    var menu = document.getElementById('tvk-more-menu'), edit = document.getElementById('btn-tvk-menu-edit');
    var settings = document.getElementById('btn-tvk-menu-settings');
    if (!menu || !edit) return;
    var row = document.createElement('button');
    row.type = 'button'; row.className = 'tvk-menu-item'; row.id = 'btn-tvk-menu-lyric-tools';
    var icon = edit.querySelector('svg, i');
    if (icon) row.appendChild(icon.cloneNode(true));
    var span = document.createElement('span'); span.textContent = 'Lyrics tools'; row.appendChild(span);
    row.addEventListener('click', function (e) { e.stopPropagation(); menu.classList.toggle('show-lyric-tools'); });
    if (settings) edit.parentNode.insertBefore(settings, edit);
    var spatial = document.getElementById('btn-tvk-menu-spatial');
    if (spatial && settings) edit.parentNode.insertBefore(spatial, settings);
    edit.parentNode.insertBefore(row, edit);
    new MutationObserver(function () {
      // Only when it is there: an unneeded remove still counts as a change and would loop forever.
      if (menu.classList.contains('hidden') && menu.classList.contains('show-lyric-tools')) menu.classList.remove('show-lyric-tools');
    }).observe(menu, { attributes: true, attributeFilter: ['class'] });
  }

  function init() {
    var t = root();
    if (!t || !phone() || !build()) return;
    var sx = 0, sy = 0, st = 0, ok = false;
    t.addEventListener('touchstart', function (e) {
      ok = e.touches.length === 1 && !e.target.closest('input, button, .tvk-track-head, .tvk-progress, .tvk-controls, #tvk-mobile-bottom-actions, [class*="menu"], [class*="sheet"], [class*="drawer"]');
      if (!ok) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now();
    }, { passive: true, capture: true });
    t.addEventListener('touchend', function (e) {
      if (!ok || !isOpen()) return;
      var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Date.now() - st > 1500) return;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        swiped = Date.now();
        setView((view + (dx < 0 ? 1 : 2)) % 3);
      } else if (view === 2 && dy > 90 && dy > Math.abs(dx) * 1.6) { swiped = Date.now(); setView(0); }
    }, { passive: true, capture: true });
    t.addEventListener('click', function (e) {
      if (view === 0 && Date.now() - swiped > 400 && e.target.closest('.tvk-art-box')) { e.stopPropagation(); setView(1); }
    }, true);
    new MutationObserver(sync).observe(t, { attributes: true, attributeFilter: ['class'] });
    moveToMenu('btn-tvk-share', 'Share song');
    moveToMenu('btn-tvk-lan-sync', 'Connect devices');
    setTimeout(foldLyricTools, 0); // after the other modules have added their menu rows
    var img = document.getElementById('tvk-art-img');
    if (img) img.addEventListener('load', function () { if (view) syncCover(); });
    document.addEventListener('visibilitychange', run);
    window.RiffNpViz = { setView: setView, levels: function () { return { now: Array.from(lv), detail: Array.from(det), drop: drop, scanned: !!scans[songSrc] }; }, view: function () { return view; }, refresh: function () {} };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
