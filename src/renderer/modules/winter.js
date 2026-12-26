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

  function init() {
    var snow = document.createElement('div');
    snow.id = 'riff-snow';
    snow.setAttribute('aria-hidden', 'true');
    snow.innerHTML = '<i></i><i></i>';
    document.body.appendChild(snow);

    var home = document.getElementById('sp-home');
    if (home) {
      var lights = document.createElement('div');
      lights.id = 'riff-lights';
      lights.setAttribute('aria-hidden', 'true');
      lights.innerHTML = new Array(13).join('<b></b>');
      home.insertBefore(lights, home.firstChild);
    }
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
