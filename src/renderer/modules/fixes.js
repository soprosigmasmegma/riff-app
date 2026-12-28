/* Small fixes that sit on top of the other modules. */
(function () {
  'use strict';
  // The Back button closes whatever is on top, including the pages added after the original app.
  function closeExtra() {
    var update = document.getElementById('riff-update');
    if (update) { update.remove(); return true; }
    if ((window.isMobileTrackSheetOpen && window.isMobileTrackSheetOpen()) || document.querySelector('#riff-context-menu.open')) return false;
    var spatial = document.getElementById('sp3');
    if (spatial && !spatial.hidden && window.RiffSpatial) { window.RiffSpatial.close(); return true; }
    var similar = document.getElementById('riff-similar');
    if (similar && similar.classList.contains('open')) { similar.classList.remove('open'); return true; }
    var genre = window.RiffGenre;
    if (genre && genre.isOpen() && document.body.classList.contains('mobile-search-active') &&
        !(window.state && window.state.isTvKaraokeOpen)) { genre.back(); return true; }
    return false;
  }
  var original = window.__riffHandleMobileBack;
  window.__riffHandleMobileBack = function () {
    return closeExtra() || (original ? original.apply(this, arguments) : false);
  };
  // Tapping the dimmed area dismisses the update pop-up, like other sheets.
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.id === 'riff-update' && !t.querySelector('button:disabled')) t.remove();
  });
})();

/* Tab changes: the new page slides in from the side you are heading to (styles in motion.css). */
(function () {
  'use strict';
  var home = document.getElementById('view-discover');
  if (!home) return;
  var shown = 'view-discover', timer = 0, last = null;
  function order(key) { return key === 'view-discover' ? 0 : key === 'view-library' ? 1 : key === 'search' ? 2 : 3; }
  function check() {
    var search = document.body.classList.contains('mobile-search-active');
    var view = search ? document.getElementById('m-search-page') : document.querySelector('.content-view.active');
    var key = search ? 'search' : view && view.id;
    if (!view || key === shown) return;
    var back = order(key) < order(shown);
    shown = key;
    clearTimeout(timer);
    if (last) last.classList.remove('riff-enter', 'riff-back');
    last = view;
    void view.offsetWidth; // so coming back to the same page animates again
    view.classList.add('riff-enter');
    view.classList.toggle('riff-back', back);
    timer = setTimeout(function () { view.classList.remove('riff-enter', 'riff-back'); }, 700);
  }
  var watch = new MutationObserver(check);
  watch.observe(home.parentNode, { attributes: true, attributeFilter: ['class'], subtree: true });
  watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();
