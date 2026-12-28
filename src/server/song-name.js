/* Re-uploads often put both names in the title ("Artist - Song", "Song - Artist", "Crystalcastle - leni").
   Work out which part is which before looking for lyrics. Unsure means: leave the names as they are. */
'use strict';

const TAGS = /\s*[([][^()[\]]*(?:official|video|audio|lyrics?|visuali[sz]er|remaster|hd|hq|4k|mv|prod\.?|re-?upload|slowed|reverb|sped|nightcore|boosted)[^()[\]]*[)\]]/gi;
const TAIL = /\s+[-–—|]\s+(?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|official(?:\s+(?:music\s+)?(?:video|audio))?|lyrics?(?:\s+video)?|audio|slowed.*|sped up.*)$/i;

// "Crystal Castles", "crystalcastle" and "CrystalCastlesVEVO" are all the same name.
function squash(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*-\s*topic$|vevo$|\bofficial\b/g, '').replace(/[^\p{L}\p{N}]+/gu, '').replace(/s$/, '');
}
const same = (a, b) => squash(a) !== '' && squash(a) === squash(b);

function split(title) {
  const clean = String(title || '').replace(TAGS, '').replace(TAIL, '').trim();
  const m = /^(.+?)(?:\s+[-–—|~]+\s*|\s*[-–—|~]+\s+|\s*[–—|]\s*)(.+)$/.exec(clean);
  return m ? [m[1].trim(), m[2].trim()] : null;
}

const cache = new Map();

// search(query) resolves to LRCLIB-style results: [{ trackName, artistName }]
async function readSongName(title, artist, search) {
  const asIs = { title, artist };
  const parts = split(title);
  if (!parts) return asIs;
  const [left, right] = parts;
  if (same(left, artist)) return { title: right, artist };
  if (same(right, artist)) return { title: left, artist };

  const key = `${title}\n${artist}`;
  if (cache.has(key)) return cache.get(key);
  let found = null;
  try {
    const list = await search(`${left} ${right}`);
    const readings = [[right, left], [left, right], [title, artist], [right, artist], [left, artist]];
    for (const [t, a] of readings) {
      const hit = list.find(x => x && same(x.trackName, t) && same(x.artistName, a));
      if (hit) { found = { title: hit.trackName, artist: hit.artistName }; break; }
    }
  } catch (_) {
    return asIs; // offline: try again next time
  }
  if (cache.size > 300) cache.clear();
  cache.set(key, found || asIs);
  return found || asIs;
}

module.exports = { readSongName };
