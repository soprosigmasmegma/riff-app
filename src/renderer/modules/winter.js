/* Winter theme: falling snow, fairy lights and holiday colours.
   On by default from December to mid January; the switch in Settings > Theme wins. */
(function () {
  'use strict';
  var KEY = 'riff_winter';
  function season() { var d = new Date(); return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 15); }
  function enabled() {
    var v = null;
    try { v = localStorage.getItem(KEY); } catch (e) {}
    return v === null ? season() : v === '1';
  }

  function apply(on) {
    document.documentElement.classList.toggle('riff-winter', on);
    var b = document.getElementById('toggle-riff-winter');
    if (b) { b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); }
  }

  // One seamless 384px tile of flakes, drawn once: soft dots, plus a few crystals up close.
  function flakes(g, side, count, size, crystals) {
    var seed = count * 97;
    function rand() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    g.lineCap = 'round';
    for (var i = 0; i < count; i++) {
      var x = 14 + rand() * (side - 28), y = 14 + rand() * (side - 28), r = size * (0.6 + rand() * 0.8), alpha = 0.55 + rand() * 0.45;
      if (crystals && i % 2 === 0) {
        g.save(); g.translate(x, y); g.rotate(rand() * Math.PI);
        g.strokeStyle = 'rgba(232,245,255,' + alpha + ')'; g.lineWidth = 0.9;
        for (var arm = 0; arm < 6; arm++) {
          g.rotate(Math.PI / 3);
          g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r * 1.7);
          g.moveTo(0, -r); g.lineTo(r * 0.45, -r * 1.4); g.moveTo(0, -r); g.lineTo(-r * 0.45, -r * 1.4);
          g.stroke();
        }
        g.restore();
      } else {
        var glow = g.createRadialGradient(x, y, 0, x, y, r * 1.8);
        glow.addColorStop(0, 'rgba(255,255,255,' + alpha + ')');
        glow.addColorStop(0.45, 'rgba(225,240,255,' + alpha * 0.55 + ')');
        glow.addColorStop(1, 'rgba(225,240,255,0)');
        g.fillStyle = glow;
        g.beginPath(); g.arc(x, y, r * 1.8, 0, Math.PI * 2); g.fill();
      }
    }
  }
  // All three flake sizes share one picture, so only one full-screen layer has to move.
  function tile() {
    var side = 384, k = 2, c = document.createElement('canvas');
    c.width = c.height = side * k;
    var g = c.getContext('2d');
    g.scale(k, k);
    [[46, 1.1, 0, 0.55], [22, 2, 0, 0.7], [7, 4.2, 1, 0.8]].forEach(function (layer) {
      g.globalAlpha = layer[3];
      flakes(g, side, layer[0], layer[1], layer[2]);
    });
    return c.toDataURL();
  }

  // A wire strung in three swags from pins past both screen edges, with glass bulbs hanging on it.
  function garland() {
    var box = document.createElement('div');
    box.id = 'riff-lights';
    box.setAttribute('aria-hidden', 'true');
    var pins = [-3, 32, 68, 103], sag = 26, top = 4, wire = '', bulbs = '';
    var colours = ['#ff5964', '#ffc857', '#4fd18b', '#6ec6ff'], n = 0;
    for (var i = 0; i < 3; i++) {
      var a = pins[i], b = pins[i + 1];
      wire += 'M' + a + ' ' + top + 'Q' + (a + b) / 2 + ' ' + (top + sag * 2) + ' ' + b + ' ' + top;
      [0.14, 0.38, 0.62, 0.86].forEach(function (t) {
        var x = a + (b - a) * t, y = top + 4 * sag * t * (1 - t);
        bulbs += '<b style="left:' + x + '%;top:' + (y - 1) + 'px;color:' + colours[n % 4] + ';rotate:' + (0.5 - t) * 34 +
          'deg;animation-delay:-' + (n % 5) * 0.55 + 's"><u></u></b>';
        n++;
      });
    }
    box.innerHTML = '<svg viewBox="0 0 100 40" preserveAspectRatio="none"><path d="' + wire + '"/></svg>' + bulbs +
      '<em style="left:32%"></em><em style="left:68%"></em>';
    return box;
  }

  function init() {
    // snow sits just above the wallpaper, so it falls behind cards, covers and bars
    var snow = document.createElement('div');
    snow.id = 'riff-snow';
    snow.setAttribute('aria-hidden', 'true');
    var wall = document.getElementById('cover-bg');
    document.body.insertBefore(snow, wall ? wall.nextSibling : document.body.firstChild);
    var fall = snow.appendChild(document.createElement('i'));
    fall.style.backgroundImage = 'url(' + tile() + ')';

    var home = document.getElementById('sp-home');
    if (home) home.insertBefore(garland(), home.firstChild);
    var b = document.getElementById('toggle-riff-winter');
    if (b) b.addEventListener('click', function (e) {
      e.stopPropagation();
      var on = !enabled();
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (err) {}
      apply(on);
    });
    // no point animating while the app is in the background
    document.addEventListener('visibilitychange', function () { snow.classList.toggle('paused', document.hidden); });
    apply(enabled());
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
