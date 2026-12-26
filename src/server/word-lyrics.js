// Accurately timed lyrics for the song that is actually playing.
//
// Word and syllable timing comes from LyricsPlus (a free community service that
// serves Apple Music and Musixmatch timings). LRCLIB, which lists the length of
// every upload, is the reference for which *version* of the song is playing: if
// the playing audio is a different edit, the word timings are shifted to match.
// Nothing here ever invents a timing.

const PLUS_HOSTS = ['https://lyricsplus.binimum.org', 'https://lyricsplus.prjktla.my.id'];
const TRUSTED = /apple|musixmatch|spotify/i;
const PREFERRED = 'apple,musixmatch,musixmatch-word,spotify';
// Some sources start with "Lyrics by: ..." rows.
const CREDIT = /^(lyrics?|composed|written|produced|arranged|composer|lyricist|producer|词|曲|作词|作曲|编曲|制作人)\s*(by)?\s*[:：]/i;

async function getJson(url, ms = 8000) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ status: 0, json: null }), ms); });
  const request = (async () => {
    try {
      const res = await fetch(url);
      let json = null;
      try { json = await res.json(); } catch (_) {}
      return { status: res.status, json };
    } catch (_) {
      return { status: 0, json: null };
    }
  })();
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const norm = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const lineKey = (s) => norm(String(s || '').replace(/\([^)]*\)/g, '')).slice(0, 18);
const alike = (a, b) => { const x = norm(a); const y = norm(b); return Boolean(x && y && (x.includes(y) || y.includes(x))); };

function parseLrc(text) {
  const out = [];
  for (const row of String(text || '').split('\n')) {
    const stamps = row.match(/\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/g);
    if (!stamps) continue;
    const words = row.replace(/\[[^\]]*\]/g, '').replace(/<[^>]*>/g, '').trim();
    for (const stamp of stamps) {
      const m = stamp.match(/(\d+):(\d+(?:\.\d+)?)/);
      out.push({ start: Number(m[1]) * 60 + Number(m[2]), text: words });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

function fromPlus(json) {
  if (!json || !Array.isArray(json.lyrics)) return null;
  const lines = [];
  for (const l of json.lyrics) {
    const text = String(l.text || '').trim();
    if (!text || !Number.isFinite(l.time) || CREDIT.test(text)) continue;
    const words = [];
    for (const s of Array.isArray(l.syllabus) ? l.syllabus : []) {
      const raw = String(s.text || '');
      if (!raw.trim() || !Number.isFinite(s.time)) continue;
      const word = { text: raw.trim(), start: s.time / 1000, end: (s.time + Math.max(40, s.duration || 0)) / 1000 };
      // A syllable without a trailing space continues into the next one.
      if (!/\s$/.test(raw) && !/^\s/.test(raw)) word.join = true;
      if (s.isBackground) word.isBackground = true;
      words.push(word);
    }
    if (words.length) delete words[words.length - 1].join;
    const line = { start: l.time / 1000, end: (l.time + (l.duration || 0)) / 1000, text };
    if (words.length) line.words = words;
    lines.push(line);
  }
  return lines.length ? lines : null;
}

function totalSeconds(meta) {
  const m = String((meta && meta.totalDuration) || '').match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$|^(\d+(?:\.\d+)?)$/);
  if (!m) return 0;
  if (m[4]) return Number(m[4]);
  return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

async function fetchPlus(title, artist, duration, sources) {
  const query = `title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}` +
    (duration ? `&duration=${Math.round(duration)}` : '') + (sources ? `&source=${sources}` : '');
  for (const host of PLUS_HOSTS) {
    const res = await getJson(`${host}/v2/lyrics/get?${query}`);
    if (res.status === 404 && res.json) return null; // the service answered: no lyrics
    const lines = res.status === 200 ? fromPlus(res.json) : null;
    if (!lines) continue;
    const meta = res.json.metadata || {};
    if (meta.title && !alike(meta.title, title)) return null;
    return { lines, source: String(meta.source || ''), total: totalSeconds(meta), hasWords: lines.some((l) => l.words) };
  }
  return null;
}

/** Apple / Musixmatch timing first; anything else only when they have nothing. */
async function bestPlus(title, artist, duration) {
  const first = await fetchPlus(title, artist, duration, PREFERRED);
  if (first && first.hasWords) return first;
  const any = await fetchPlus(title, artist, duration);
  return any && (any.hasWords || !first) ? any : first;
}

/** The LRCLIB upload that belongs to audio of this length. */
async function fetchReference(title, artist, duration) {
  const res = await getJson(`https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`);
  if (!Array.isArray(res.json)) return null;
  let pool = res.json.filter((x) => x && x.syncedLyrics && alike(x.trackName, title) && alike(x.artistName, artist));
  if (duration) pool = pool.filter((x) => Math.abs(Number(x.duration) - duration) <= 2.5);
  const parsed = pool.map((x) => ({ duration: Number(x.duration), lines: parseLrc(x.syncedLyrics) }))
    .filter((x) => x.lines.filter((l) => l.text).length >= 4);
  if (!parsed.length) return null;
  // Uploads disagree; take one that most others agree with on when singing starts.
  const first = (x) => x.lines.find((l) => l.text).start;
  const support = (x) => parsed.filter((y) => Math.abs(first(y) - first(x)) < 0.8).length;
  return parsed.reduce((best, x) => (support(x) > support(best) ? x : best), parsed[0]);
}

/**
 * How many seconds later the reference has the same words. The two sources may
 * break lines differently, so each reference line is looked up in the run of words.
 */
function align(lines, reference) {
  let text = '';
  const starts = []; // [position in text, time]
  for (const l of lines) {
    for (const w of l.words || [{ text: l.text, start: l.start }]) {
      if (w.isBackground) continue;
      starts.push([text.length, w.start]);
      text += norm(w.text);
    }
  }
  const timeAt = new Map(starts);
  const found = [];
  for (const r of reference) {
    const key = norm(String(r.text || '').replace(/\([^)]*\)/g, '')).slice(0, 14);
    if (key.length < 4) continue;
    const offsets = [];
    for (let i = text.indexOf(key); i !== -1; i = text.indexOf(key, i + 1)) {
      if (timeAt.has(i)) offsets.push(r.start - timeAt.get(i));
    }
    found.push(offsets);
  }
  const votes = found.flat();
  if (!votes.length) return { offset: 0, matched: 0 };
  let centre = votes[0];
  let most = 0;
  for (const v of votes) {
    const n = found.filter((o) => o.some((w) => Math.abs(w - v) <= 0.6)).length;
    if (n > most || (n === most && Math.abs(v) < Math.abs(centre))) { most = n; centre = v; }
  }
  const near = [];
  for (const o of found) {
    const close = o.filter((d) => Math.abs(d - centre) <= 0.6).sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre));
    if (close.length) near.push(close[0]);
  }
  near.sort((a, b) => a - b);
  return { offset: near.length ? near[near.length >> 1] : 0, matched: near.length };
}

function shift(lines, by) {
  const move = (t) => Math.max(0, Math.round((t + by) * 1000) / 1000);
  return lines.map((l) => ({
    ...l, start: move(l.start), end: move(l.end),
    ...(l.words ? { words: l.words.map((w) => ({ ...w, start: move(w.start), end: move(w.end) })) } : {})
  }));
}

/** Marks long instrumental stretches so the highlight does not sit on an old line. */
function withGaps(lines) {
  const out = [];
  let prevEnd = 0;
  for (const l of lines) {
    if (l.start - prevEnd >= 6) out.push({ start: prevEnd, end: l.start, text: '', isGap: true });
    out.push(l);
    prevEnd = Math.max(prevEnd, l.end || l.start);
  }
  return out;
}

function referenceResult(reference) {
  const src = reference.lines;
  const lines = src.map((l, i) => ({ start: l.start, end: src[i + 1] ? src[i + 1].start : l.start + 6, text: l.text, ...(l.text ? {} : { isGap: true }) }));
  if (lines.length && lines[0].start >= 6) lines.unshift({ start: 0, end: lines[0].start, text: '', isGap: true });
  return { provider: 'lrclib', lines, offset: 0 };
}

/**
 * @returns {Promise<null|{provider:string, lines:Array, offset:number}>}
 */
async function fetchTimedLyrics(title, artist, duration) {
  const length = Number.isFinite(duration) && duration > 30 ? duration : 0;
  const [plus, reference] = await Promise.all([bestPlus(title, artist, length), fetchReference(title, artist, length)]);
  if (!plus) return reference ? referenceResult(reference) : null;

  const trusted = TRUSTED.test(plus.source);
  const sung = plus.lines.length;
  const refSung = reference ? reference.lines.filter((l) => l.text).length : 0;
  const fit = reference ? align(plus.lines, reference.lines) : { offset: 0, matched: 0 };
  const aligned = fit.matched >= Math.max(4, Math.ceil(Math.min(sung, refSung) * 0.35));
  const otherEdit = Boolean(length && plus.total && Math.abs(plus.total - length) > 2.5);

  // Less reliable sources must agree with the reference, or at least cover the song.
  if (!trusted) {
    if (reference && !aligned) return referenceResult(reference);
    if (!reference && length && plus.lines[sung - 1].end < length * 0.5) return null;
  }
  // A clearly different edit that cannot be lined up: line timing of the right one wins.
  if (reference && !aligned && length && plus.total && Math.abs(plus.total - length) > 6) return referenceResult(reference);
  if (!plus.hasWords && reference && !aligned) return referenceResult(reference);

  const offset = aligned && Math.abs(fit.offset) > 0.35 && (otherEdit || !trusted) ? fit.offset : 0;
  const provider = /apple/i.test(plus.source) ? 'apple' : /musixmatch/i.test(plus.source) ? 'musixmatch' : 'lyricsplus';
  let lines = offset ? shift(plus.lines, offset) : plus.lines;
  // Untrusted sources often open with title or credit rows before the singing starts.
  if (!trusted && aligned) {
    const singing = reference.lines.find((l) => l.text).start;
    lines = lines.filter((l) => l.start >= singing - 3);
  }
  return { provider, lines: withGaps(lines), offset };
}

module.exports = { fetchTimedLyrics, align, parseLrc, fromPlus };
