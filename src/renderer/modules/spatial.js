/* Spatial audio: places the music on virtual speakers around the listener (HRTF, for headphones).
   Sits between the app's output analyser and the final fade, and is bypassed completely when off.
   The 8D/16D motion runs on oscillators in the audio thread, so it keeps turning in the background. */
(function () {
  'use strict';
  if (window.RiffSpatial) return;

  var LAYOUTS = {
    stereo: [[-30, 'L'], [30, 'R']],
    '5.1': [[0, 'C'], [-30, 'L'], [30, 'R'], [-110, 'SL'], [110, 'SR']],
    '7.1': [[0, 'C'], [-30, 'L'], [30, 'R'], [-90, 'SL'], [90, 'SR'], [-150, 'BL'], [150, 'BR']],
    '9.1': [[0, 'C'], [-30, 'L'], [30, 'R'], [-60, 'WL'], [60, 'WR'], [-100, 'SL'], [100, 'SR'], [-145, 'BL'], [145, 'BR']]
  };
  var KEY = 'riff_spatial', RADIUS = 1.4, LOOP = 9; // seconds per turn at x1.0

  var cfg = { on: false, layout: 'orbit', d: 8, speed: 1, amount: 70, dir: 'cw', custom: [-45, 45, -135, 135] };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (_) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (_) {} }

  var ctx = null, from = null, to = null, dry = null, wet = null, parts = [], motion = null;
  var angle = 0, turning = 1, stamp = 0, turns = 0;

  function make(type, set) {
    var n = ctx['create' + type]();
    for (var k in set) { if (n[k] && n[k].value !== undefined && typeof set[k] === 'number') n[k].value = set[k]; else n[k] = set[k]; }
    parts.push(n);
    return n;
  }
  function chain() { for (var i = 1; i < arguments.length; i++) arguments[i - 1].connect(arguments[i]); return arguments[arguments.length - 1]; }
  function xz(deg) { var a = deg * Math.PI / 180; return [Math.sin(a) * RADIUS, -Math.cos(a) * RADIUS]; }
  function panner(deg) {
    var p = xz(deg);
    return make('Panner', { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: RADIUS, rolloffFactor: 0, positionX: p[0], positionY: 0, positionZ: p[1] });
  }

  function wire() {
    var eng = window.audioEngine;
    if (dry || !eng || !eng.graphInitialized || !eng.analyserNode || !eng.fadeGain) return !!dry;
    ctx = eng.ctx; from = eng.analyserNode; to = eng.fadeGain;
    dry = ctx.createGain(); wet = ctx.createGain();
    from.disconnect(to);
    from.connect(dry); dry.connect(to); wet.connect(to);
    return true;
  }

  var input = null; // our tap on the output, only while switched on
  function teardown() {
    if (motion) { motion.oscs.forEach(function (o) { o.stop(); o.disconnect(); }); motion = null; }
    parts.forEach(function (n) { n.disconnect(); });
    parts = [];
    // Only ever unhook our own node: disconnect() without one would also cut the normal sound.
    if (from && input) { from.disconnect(input); input = null; }
  }

  // The signal one speaker plays, made from the stereo song.
  function feed(split, role) {
    var out = make('Gain', {});
    function take(ch, gain, delay) {
      var g = make('Gain', { gain: gain });
      split.connect(g, ch);
      if (delay) chain(g, make('Delay', { delayTime: delay }), out); else g.connect(out);
    }
    if (role === 'L') take(0, 0.8);
    else if (role === 'R') take(1, 0.8);
    else if (role === 'C') { take(0, 0.3); take(1, 0.3); }
    else {
      // Side and rear speakers: mostly the room around the voice, a little late.
      var left = /L$/.test(role), late = role.charAt(0) === 'B' ? 0.022 : role.charAt(0) === 'S' ? 0.014 : 0.008;
      take(left ? 0 : 1, 0.55, late); take(left ? 1 : 0, -0.25, late);
    }
    return out;
  }

  // Moves a panner round the circle without any timers. phase 0 starts in front, PI behind.
  function orbit(p, source, phase) {
    var osc = ctx.createOscillator(), osc2 = ctx.createOscillator();
    var x = make('Gain', { gain: 0 }), z = make('Gain', { gain: 0 });
    var zero = new Float32Array([0, 0]), one = new Float32Array([0, 1]);
    osc.setPeriodicWave(ctx.createPeriodicWave(zero, one, { disableNormalization: true }));  // sine
    osc2.setPeriodicWave(ctx.createPeriodicWave(one, zero, { disableNormalization: true })); // cosine
    p.positionX.value = 0; p.positionZ.value = 0;
    chain(osc, x); x.connect(p.positionX); chain(osc2, z); z.connect(p.positionZ);
    source.connect(p); p.connect(wet);
    motion.oscs.push(osc, osc2);
    motion.arms.push({ x: x, z: z, sign: phase ? -1 : 1 });
  }

  function setMotion(smooth) {
    if (!motion) return;
    var t = ctx.currentTime, hz = cfg.speed / LOOP;
    motion.oscs.forEach(function (o) { o.frequency.setValueAtTime(hz, t); });
    motion.arms.forEach(function (a) {
      a.x.gain.setTargetAtTime(RADIUS * a.sign * turning, t, smooth ? 0.5 : 0.01);
      a.z.gain.setTargetAtTime(-RADIUS * a.sign, t, 0.01);
    });
  }

  function build() {
    if (!wire()) return;
    teardown();
    var amount = cfg.on ? cfg.amount / 100 : 0, t = ctx.currentTime;
    dry.gain.setTargetAtTime(1 - amount, t, 0.04);
    wet.gain.setTargetAtTime(amount, t, 0.04);
    if (!cfg.on) return;
    input = make('Gain', { channelCount: 2, channelCountMode: 'explicit' });
    from.connect(input);
    // Deep bass stays in the middle; moving it only makes it thin.
    chain(input, make('BiquadFilter', { type: 'lowpass', frequency: 120 }), wet);
    var body = chain(input, make('BiquadFilter', { type: 'highpass', frequency: 120 }));
    var split = chain(body, make('ChannelSplitter', {}));
    if (cfg.layout === 'orbit') {
      motion = { oscs: [], arms: [] };
      turning = cfg.dir === 'ccw' ? -1 : 1;
      if (cfg.d === 16) { orbit(panner(0), feed(split, 'L'), 0); orbit(panner(180), feed(split, 'R'), Math.PI); }
      else { var all = make('Gain', { gain: 1, channelCount: 1, channelCountMode: 'explicit' }); body.connect(all); orbit(panner(0), all, 0); }
      setMotion(false);
      motion.oscs.forEach(function (o) { o.start(t); });
      angle = 0; turns = 0; stamp = t;
    } else {
      var spots = cfg.layout === 'custom'
        ? cfg.custom.map(function (a) { return [a, a < 0 ? (a > -75 ? 'L' : 'SL') : (a < 75 ? 'R' : 'SR')]; })
        : LAYOUTS[cfg.layout] || LAYOUTS.stereo;
      var share = Math.min(1, Math.sqrt(3 / spots.length));
      var bus = make('Gain', { gain: share });
      bus.connect(wet);
      spots.forEach(function (s) { chain(feed(split, s[1]), panner(s[0]), bus); });
    }
  }

  // Keeps count of where the sound is, for the picture and for "Auto".
  function tick() {
    if (!motion || !ctx) return;
    var t = ctx.currentTime, step = (t - stamp) * cfg.speed / LOOP * 360;
    stamp = t; angle = (angle + step * turning + 3600) % 360; turns += step / 360;
    if (cfg.dir === 'auto' && turns >= 2) { turns = 0; turning = -turning; setMotion(true); }
  }

  /* ---------- panel ---------- */
  var sheet = null, raf = 0;
  function el(html) { var d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; }
  function segment(name, items, value) {
    return '<div class="sp3-seg" data-seg="' + name + '">' + items.map(function (i) {
      return '<button type="button" data-v="' + i[0] + '"' + (String(i[0]) === String(value) ? ' class="on"' : '') + '>' + i[1] + '</button>';
    }).join('') + '</div>';
  }
  function spotsNow() {
    if (cfg.layout === 'orbit') return Array.from({ length: cfg.d }, function (_, i) { return i * 360 / cfg.d; });
    if (cfg.layout === 'custom') return cfg.custom;
    return LAYOUTS[cfg.layout].map(function (s) { return s[0]; });
  }
  function place(node, deg, r) {
    var a = deg * Math.PI / 180;
    node.style.left = (50 + Math.sin(a) * r) + '%';
    node.style.top = (50 - Math.cos(a) * r) + '%';
  }

  function draw() {
    if (!sheet) return;
    var orbiting = cfg.layout === 'orbit', custom = cfg.layout === 'custom';
    var kind = orbiting ? 'orbit' : custom ? 'custom' : 'speakers';
    var body = sheet.querySelector('.sp3-body');
    sheet.querySelector('.sp3-switch').classList.toggle('on', cfg.on);
    body.hidden = !cfg.on;
    body.innerHTML =
      segment('kind', [['speakers', 'Speakers'], ['orbit', 'Circling'], ['custom', 'Custom']], kind) +
      (orbiting ? segment('d', [[8, '8D'], [16, '16D']], cfg.d) : '') +
      (kind === 'speakers' ? segment('layout', [['stereo', 'Stereo'], ['5.1', '5.1'], ['7.1', '7.1'], ['9.1', '9.1']], cfg.layout) : '') +
      '<div class="sp3-room"><div class="sp3-ring"></div><div class="sp3-head"><i></i></div></div>' +
      (custom ? '<p class="sp3-hint">Drag a speaker to move it.</p>' : '') +
      (orbiting ? '<label><span>Speed</span><output data-o="speed">x' + cfg.speed.toFixed(1) + '</output></label><input type="range" data-k="speed" min="0.3" max="3" step="0.1" value="' + cfg.speed + '">' : '') +
      '<label><span>Intensity</span><output data-o="amount">' + cfg.amount + '%</output></label><input type="range" data-k="amount" min="10" max="100" step="5" value="' + cfg.amount + '">' +
      (orbiting ? segment('dir', [['cw', 'Right'], ['auto', 'Auto'], ['ccw', 'Left']], cfg.dir) : '');
    var room = sheet.querySelector('.sp3-room');
    spotsNow().forEach(function (deg, i) {
      var b = el('<b></b>');
      place(b, deg, 38);
      if (cfg.layout === 'custom') drag(b, i, room);
      room.appendChild(b);
    });
  }

  function drag(node, i, room) {
    node.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      node.setPointerCapture(e.pointerId);
      function move(ev) {
        var r = room.getBoundingClientRect();
        var deg = Math.round(Math.atan2(ev.clientX - r.left - r.width / 2, -(ev.clientY - r.top - r.height / 2)) * 180 / Math.PI);
        cfg.custom[i] = deg; place(node, deg, 38);
      }
      function up() {
        node.removeEventListener('pointermove', move);
        node.removeEventListener('pointerup', up);
        node.removeEventListener('pointercancel', up);
        save(); build();
      }
      node.addEventListener('pointermove', move);
      node.addEventListener('pointerup', up);
      node.addEventListener('pointercancel', up);
    });
  }

  function animate() {
    raf = 0;
    if (!sheet || sheet.hidden) return;
    raf = requestAnimationFrame(animate);
    if (!cfg.on || !motion) return;
    tick();
    var n = cfg.d, at = Math.round(angle / (360 / n)) % n;
    sheet.querySelectorAll('.sp3-room b').forEach(function (b, i) {
      b.classList.toggle('lit', i === at || (n === 16 && i === (at + 8) % 16));
    });
  }

  function close() { if (sheet) sheet.hidden = true; }
  function open() {
    if (!sheet) {
      sheet = el('<div id="sp3" hidden><div class="sp3-card"><header><div><h3>Spatial audio</h3><p>Sound around your head. Use headphones.</p></div>' +
        '<button type="button" class="sp3-switch" aria-label="Spatial audio on or off"></button></header><div class="sp3-body"></div></div></div>');
      document.body.appendChild(sheet);
      sheet.addEventListener('click', function (e) {
        if (e.target === sheet) return close();
        var b = e.target.closest('button');
        if (!b) return;
        if (b.classList.contains('sp3-switch')) cfg.on = !cfg.on;
        else {
          var k = b.parentElement.dataset.seg;
          if (k === 'kind') cfg.layout = b.dataset.v === 'speakers' ? (LAYOUTS[cfg.layout] ? cfg.layout : 'stereo') : b.dataset.v;
          else cfg[k] = k === 'd' ? Number(b.dataset.v) : b.dataset.v;
          cfg.on = true;
        }
        save(); build(); draw();
      });
      sheet.addEventListener('input', function (e) {
        var k = e.target.dataset.k;
        if (!k) return;
        cfg[k] = Number(e.target.value);
        sheet.querySelector('[data-o="' + k + '"]').textContent = k === 'speed' ? 'x' + cfg.speed.toFixed(1) : cfg.amount + '%';
        if (k === 'speed') { tick(); setMotion(false); }
        else if (cfg.on && dry) { dry.gain.setTargetAtTime(1 - cfg.amount / 100, ctx.currentTime, 0.04); wet.gain.setTargetAtTime(cfg.amount / 100, ctx.currentTime, 0.04); }
        save();
      });
    }
    sheet.hidden = false;
    draw();
    if (!raf) raf = requestAnimationFrame(animate);
  }

  function init() {
    var before = document.getElementById('btn-tvk-menu-edit');
    if (before) {
      var item = el('<button type="button" class="tvk-menu-item" id="btn-tvk-menu-spatial"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="2.5"/><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.6 4.6a10.5 10.5 0 0 0 0 14.8M19.4 4.6a10.5 10.5 0 0 1 0 14.8"/></svg><span>Spatial audio</span></button>');
      item.addEventListener('click', function () { if (window.closeTvkMoreSheet) window.closeTvkMoreSheet(); open(); });
      before.parentNode.insertBefore(item, before);
    }
    // The audio engine only exists once something has played.
    var waiting = setInterval(function () {
      if (!cfg.on) return;
      if (wire()) { build(); clearInterval(waiting); }
    }, 700);
    setInterval(tick, 500);
  }

  window.RiffSpatial = { open: open, close: close, state: function () { return { cfg: cfg, wired: !!dry, moving: !!motion }; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
