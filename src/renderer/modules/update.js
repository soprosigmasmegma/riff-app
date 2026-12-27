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

  // Release notes hold "## x.y.z" headings with "- " lines, newest first.
  function changes(notes, wanted) {
    var out = [], on = false;
    notes.split(/\r?\n/).forEach(function (line) {
      var h = /^## (\d+\.\d+\.\d+)/.exec(line);
      if (h) { on = wanted(h[1]); if (on) out.push({ version: h[1], items: [] }); }
      else if (on && line.indexOf('- ') === 0) out[out.length - 1].items.push(line.slice(2));
    });
    return out;
  }
  function list(sections) {
    var el = document.createElement('div');
    el.style.cssText = 'max-height:40vh;overflow-y:auto;margin:0 0 18px;';
    sections.forEach(function (s) {
      var h = document.createElement('b'); h.textContent = 'What\u2019s new in ' + s.version;
      var ul = document.createElement('ul'); ul.style.cssText = 'margin:8px 0 14px;padding-left:20px;line-height:1.5;font-size:14px;';
      s.items.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
      el.append(h, ul);
    });
    return el;
  }

  function init() {
    var plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.RiffUpdate;
    if (!plugin) return;

    // With no version it is just the "what's new" reader.
    function prompt(version, sections) {
      if (document.getElementById('riff-update')) return;
      var box = document.createElement('div');
      box.id = 'riff-update';
      box.style.cssText = 'position:fixed;inset:0;z-index:2147483600;display:flex;align-items:flex-end;background:rgba(0,0,0,.6);';
      box.innerHTML = '<div style="width:100%;padding:24px 18px calc(env(safe-area-inset-bottom,0px) + 24px);border-radius:28px 28px 0 0;background:#1a1922;color:#fff;">' +
        '<h3 style="margin:0 0 6px;font-size:20px;">' + (version ? 'Update Riff?' : 'You\u2019re up to date') + '</h3><p style="margin:0 0 18px;opacity:.7;">' + (version ? 'Version ' + version.replace(/[^\d.]/g, '') + ' is ready.' : '') + '</p>' +
        '<button type="button" data-a="yes" style="width:100%;height:50px;border:0;border-radius:16px;background:var(--riff-grad);color:#fff;font-weight:700;font-size:15px;">Update now</button>' +
        '<button type="button" data-a="no" style="width:100%;height:46px;margin-top:8px;border:0;background:transparent;color:#fff;opacity:.7;font-size:14px;">Later</button></div>';
      var yes = box.querySelector('[data-a="yes"]');
      if (sections.length) yes.before(list(sections));
      if (!version) { yes.remove(); box.querySelector('[data-a="no"]').textContent = 'Close'; }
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
        var notes = r.notes || '';
        var found = /Riff (\d+\.\d+\.\d+)/.exec(notes);
        if (found && newer(found[1], r.version)) prompt(found[1], changes(notes, function (v) { return newer(v, r.version); }));
        else if (manual) {
          var current = changes(notes, function (v) { return v === r.version; });
          if (current.length) prompt('', current); else say('You have the latest version.');
        }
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
