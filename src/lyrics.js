// Time-synced lyrics from LRCLIB (lrclib.net), an open database of LRC
// lyrics: YouTube Music gives synced lyrics only to its mobile apps, the web
// player shows plain text. Only the track's title, artist, album and length
// are sent.
'use strict';

const API = 'https://lrclib.net/api';
const UA = 'Ytmusium/0.1 (YouTube Music desktop client)';
const MAX_DRIFT = 3; // seconds between our track and a search result

// parseLRC turns "[mm:ss.xx]text" lines into [{t, text}], sorted by time.
// A line may carry several stamps; metadata tags like [ar:...] are skipped.
function parseLRC(lrc) {
  const lines = [];
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const stamps = [];
    let rest = raw;
    let m;
    while ((m = /^\s*\[(\d+):(\d{1,2}(?:[.:]\d{1,3})?)\]/.exec(rest))) {
      stamps.push(Number(m[1]) * 60 + Number(m[2].replace(':', '.')));
      rest = rest.slice(m[0].length);
    }
    const text = rest.replace(/<\d+:\d{1,2}(?:[.:]\d{1,3})?>/g, '').trim(); // word stamps
    for (const t of stamps) lines.push({ t, text });
  }
  return lines.sort((a, b) => a.t - b.t);
}

// cleanTitle drops what YouTube adds to video titles: "(Official Video)",
// "[HD]", "| Lyrics" and the like, and a leading "Artist - ".
function cleanTitle(title, artist = '') {
  let t = String(title || '');
  const noise = /\b(official|video|audio|lyrics?|visuali[sz]er|music video|mv|hd|4k|remaster(ed)?|explicit|clip)\b/i;
  t = t.replace(/\s*[([【]([^)\]】]*)[)\]】]/g, (all, inner) => (noise.test(inner) ? '' : all));
  t = t.replace(/\s*[|｜].*$/, '');
  const first = mainArtist(artist);
  if (first) {
    const prefix = new RegExp(`^\\s*${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–—:]\\s*`, 'i');
    t = t.replace(prefix, '');
  }
  return t.replace(/\s+/g, ' ').trim();
}

// mainArtist is the first of "A, B & C" / "A feat. B".
function mainArtist(artist) {
  return String(artist || '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b|\band\b)\s*/i)[0].trim();
}

async function getJSON(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB answered ${res.status}`);
  return res.json();
}

function toResult(rec) {
  if (!rec) return null;
  if (rec.instrumental) return { source: 'LRCLIB', instrumental: true, lines: [] };
  const lines = parseLRC(rec.syncedLyrics);
  return lines.length ? { source: 'LRCLIB', lines } : null;
}

// find looks the track up: exactly, then with a cleaned title, then by
// search with the closest length. null when there are no synced lyrics.
async function find(track, fetchImpl = fetch) {
  const duration = Math.round(track.duration || 0);
  const artist = mainArtist(track.artist);
  const titles = [...new Set([track.title, cleanTitle(track.title, track.artist)].filter(Boolean))];
  for (const title of titles) {
    const q = new URLSearchParams({ track_name: title, artist_name: artist });
    if (track.album) q.set('album_name', track.album);
    if (duration) q.set('duration', String(duration));
    const hit = toResult(await getJSON(`${API}/get?${q}`, fetchImpl));
    if (hit) return hit;
  }
  const q = new URLSearchParams({ track_name: titles[titles.length - 1], artist_name: artist });
  const found = (await getJSON(`${API}/search?${q}`, fetchImpl)) || [];
  const best = found
    .filter(r => r.syncedLyrics && (!duration || Math.abs(r.duration - duration) <= MAX_DRIFT))
    .sort((a, b) => Math.abs(a.duration - duration) - Math.abs(b.duration - duration))[0];
  return toResult(best);
}

// Lyrics remembers what was found for each video, misses included.
class Lyrics {
  constructor({ log = () => {}, fetchImpl = fetch } = {}) {
    this.log = log;
    this.fetchImpl = fetchImpl;
    this.cache = new Map(); // video id -> Promise<result|null>
  }

  get(track) {
    if (!this.cache.has(track.id)) {
      const p = find(track, this.fetchImpl).then(r => {
        this.log(`lyrics: ${r ? (r.instrumental ? 'instrumental' : `${r.lines.length} lines`) : 'none'} for ${track.artist} — ${track.title}`);
        return r;
      }, err => {
        this.log(`lyrics: ${err.message}`);
        this.cache.delete(track.id); // try again next time
        return null;
      });
      this.cache.set(track.id, p);
      if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(track.id);
  }
}

module.exports = { Lyrics, find, parseLRC, cleanTitle, mainArtist };
