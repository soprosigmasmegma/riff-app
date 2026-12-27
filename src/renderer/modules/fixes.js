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
