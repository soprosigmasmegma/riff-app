/* "A new version is ready" prompt, plus the check button in Settings > About. */
(function () {
  'use strict';
  function newer(a, b) {
    var x = a.split('.').map(Number), y = b.split('.').map(Number);
    for (var i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  }
  function explain(e) {
    var m = String((e && e.message) || e);
    if (m === 'permission') return 'Allow Riff to install apps, then tap Update again.';
    return 'Could not reach GitHub. Try again later.';
  }
  function say(text) { if (window.showToast) window.showToast(text); else alert(text); }

  function init() {
    var plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.RiffUpdate;
    if (!plugin) return;

    function prompt(version) {
      if (document.getElementById('riff-update')) return;
      var box = document.createElement('div');
      box.id = 'riff-update';
      box.style.cssText = 'position:fixed;inset:0;z-index:2147483600;display:flex;align-items:flex-end;background:rgba(0,0,0,.6);';
      box.innerHTML = '<div style="width:100%;padding:24px 18px calc(env(safe-area-inset-bottom,0px) + 24px);border-radius:28px 28px 0 0;background:#1a1922;color:#fff;">' +
        '<h3 style="margin:0 0 6px;font-size:20px;">Update Riff?</h3><p style="margin:0 0 18px;opacity:.7;">Version ' + version.replace(/[^\d.]/g, '') + ' is ready.</p>' +
        '<button type="button" data-a="yes" style="width:100%;height:50px;border:0;border-radius:16px;background:linear-gradient(135deg,#ff5c8a,#8b5cf6);color:#fff;font-weight:700;font-size:15px;">Update now</button>' +
        '<button type="button" data-a="no" style="width:100%;height:46px;margin-top:8px;border:0;background:transparent;color:#fff;opacity:.7;font-size:14px;">Later</button></div>';
      var yes = box.querySelector('[data-a="yes"]');
      box.querySelector('[data-a="no"]').addEventListener('click', function () { box.remove(); });
      yes.addEventListener('click', function () {
        if (yes.disabled) return;
        yes.disabled = true; yes.textContent = 'Downloading\u2026';
        plugin.install().then(function () { box.remove(); }, function (e) {
          yes.disabled = false; yes.textContent = 'Update now';
          say(explain(e));
        });
      });
      document.body.appendChild(box);
    }

    function check(manual) {
      plugin.check().then(function (r) {
        var found = /Riff (\d+\.\d+\.\d+)/.exec(r.notes || '');
        if (found && newer(found[1], r.version)) prompt(found[1]);
        else if (manual) say('You have the latest version.');
      }, function (e) { if (manual) say(explain(e)); });
    }

    plugin.info().then(function (r) {
      var v = document.getElementById('about-version');
      if (v) v.textContent = 'Version ' + r.version;
      document.querySelectorAll('.settings-version-tag, #about-banner-version').forEach(function (t) { t.textContent = 'v' + r.version; });
    });
    document.getElementById('btn-riff-update')?.addEventListener('click', function () { check(true); });
    setTimeout(function () { check(false); }, 3000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
