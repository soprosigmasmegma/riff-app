'use strict';

/*
 * Phone backdrop: a blurred, slowly drifting version of the current song's cover behind every page.
 *
 * Performance design (120 Hz):
 *   - the cover is baked ONCE per song into a tiny (48x48) blurred texture; no CSS blur filter runs live
 *   - only transform animations run (compositor only), on 3 blobs + 1 static base per slot
 *   - two slots cross-fade with opacity when the song changes; the hidden slot is visibility:hidden
 *   - everything pauses while the app is in the background (body.doc-hidden) or in perf mode
 *
 * It is driven by setCoverBg() in theme.js (phone branch) and uses the existing
 * "Blurred cover background" setting (riff_adv_cover_bg) plus its brightness / drift / speed controls.
 * Styles: backdrop.css.
 */
(function () {
  if (window.RiffBackdrop) return;

  const TEX = 48;
  const cache = new Map();
  let slots = [];
  let activeIdx = 0;
  let currentUrl = '';
  let token = 0;
  let canvas = null;

  function ensure() {
    const root = document.getElementById('cover-bg');
    if (!root) return false;
    if (!slots.length || !slots[0].isConnected) {
      slots = [];
      for (let i = 0; i < 2; i++) {
        const slot = document.createElement('div');
        slot.className = 'rb-slot';
        slot.innerHTML = '<div class="rb-base"></div><div class="rb-blob rb-b1"></div><div class="rb-blob rb-b2"></div><div class="rb-blob rb-b3"></div>';
        root.appendChild(slot);
        slots.push(slot);
      }
    }
    return true;
  }

  // Draw the cover small and slightly zoomed (so the blur never samples empty edges), blur + saturate once.
  function bake(img) {
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = TEX;
      canvas.height = TEX;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return '';
    const side = Math.min(iw, ih);
    const sx = (iw - side) / 2;
    const sy = (ih - side) / 2;
    const zoom = 1.25;
    const size = TEX * zoom;
    const off = (TEX - size) / 2;
    ctx.clearRect(0, 0, TEX, TEX);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    try { ctx.filter = 'blur(3px) saturate(1.45)'; } catch (_) {}
    ctx.drawImage(img, sx, sy, side, side, off, off, size, size);
    try { ctx.filter = 'none'; } catch (_) {}
    return canvas.toDataURL('image/jpeg', 0.86);
  }

  function setSlotImage(slot, dataUrl) {
    const css = `url("${dataUrl}")`;
    slot.querySelectorAll('.rb-base, .rb-blob').forEach((n) => { n.style.backgroundImage = css; });
    // every song starts at a different point of the drift so consecutive songs never look identical
    slot.querySelectorAll('.rb-blob').forEach((n) => {
      n.style.animationDelay = `${(-Math.random() * 40).toFixed(1)}s`;
    });
  }

  function show(dataUrl) {
    if (!ensure()) return;
    const next = slots[1 - activeIdx];
    const prev = slots[activeIdx];
    setSlotImage(next, dataUrl);
    // two frames so the browser has the new image before the fade starts
    requestAnimationFrame(() => requestAnimationFrame(() => {
      next.classList.add('on');
      prev.classList.remove('on');
      activeIdx = 1 - activeIdx;
      document.body.classList.add('riff-backdrop-on');
    }));
  }

  function fadeOut() {
    slots.forEach((s) => s.classList.remove('on'));
    document.body.classList.remove('riff-backdrop-on');
  }

  function set(url) {
    if (!url) {
      token++;
      currentUrl = '';
      fadeOut();
      return;
    }
    if (url === currentUrl) return;
    currentUrl = url;
    const my = ++token;
    if (cache.has(url)) {
      show(cache.get(url));
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (my !== token) return;
      let data = '';
      try { data = bake(img); } catch (_) { data = ''; }
      if (!data) return; // tainted canvas: keep the colour gradient from theme.js
      cache.set(url, data);
      if (cache.size > 40) cache.delete(cache.keys().next().value);
      show(data);
    };
    img.onerror = () => {
      // keep the previous backdrop; the colour gradient stays as fallback
    };
    img.src = url;
  }

  function clear() {
    token++;
    currentUrl = '';
    fadeOut();
  }

  window.RiffBackdrop = { set, clear };
})();
