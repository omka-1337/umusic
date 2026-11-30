// Turns the player reports the page gives once a second into the Discord
// activity to show. Kept free of Electron so it can be tested on its own.
'use strict';

const LOGO = 'https://www.gstatic.com/youtube/media/ytm/images/applauncher/music_icon_512x512.png';
const MAX_ASSET = 256; // longest image URL Discord accepts
const PAUSE_LIMIT = 5 * 60 * 1000; // a longer pause clears the presence
const DRIFT = 2000; // a seek moves the start by more than this
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

// text fits s into Discord's 2–128 characters; '' stays '' (field omitted).
function text(s) {
  s = String(s || '').split(/\s+/).filter(Boolean).join(' ');
  const r = [...s];
  if (r.length === 0) return '';
  if (r.length < 2) return `«${s}»`;
  if (r.length > 128) return r.slice(0, 127).join('') + '…';
  return s;
}

function googleImageHost(h) {
  return h === 'i.ytimg.com' || h === 'yt3.ggpht.com' ||
    h.endsWith('.googleusercontent.com') || h.endsWith('.ggpht.com');
}

// The cover to show: the page's artwork when it comes from Google's image
// servers and fits Discord's limit, else the video thumbnail.
function artURL(track) {
  let u = null;
  try { u = new URL(track.art); } catch (_) {}
  if (u && u.protocol === 'https:' && googleImageHost(u.hostname)) {
    let art = track.art;
    if (art.length > MAX_ASSET && u.hostname.endsWith('.googleusercontent.com')) {
      const i = art.lastIndexOf('='); // size parameters follow the last "="
      if (i > 0) art = art.slice(0, i) + '=w512-h512';
    }
    if (art.length <= MAX_ASSET) return art;
  }
  if (VIDEO_ID.test(track.id || '')) return `https://i.ytimg.com/vi/${track.id}/hqdefault.jpg`;
  return '';
}

// activity maps a presence state to what Discord shows; null clears it.
function activity(state) {
  if (!state || !state.track || (state.state !== 'playing' && state.state !== 'paused')) return null;
  const t = state.track;
  const title = text(t.title);
  if (!title) return null;
  const a = {
    type: 2, // Listening
    status_display_type: 2, // the member list shows the track, not the app
    details: title,
    assets: { large_image: LOGO, large_text: 'YouTube Music' },
  };
  const artist = text(t.artist);
  if (artist) a.state = artist;
  const img = artURL(t);
  if (img) {
    a.assets = { large_image: img, small_image: LOGO, small_text: 'YouTube Music' };
    const album = text(t.album);
    if (album) a.assets.large_text = album;
  }
  if (state.state === 'playing' && state.start > 0) {
    a.timestamps = { start: state.start };
    if (state.end > state.start) a.timestamps.end = state.end;
  }
  if (state.state === 'paused') a.state = artist ? text(`На паузі · ${artist}`) : 'На паузі';
  if (VIDEO_ID.test(t.id || '')) {
    a.buttons = [{ label: 'Слухати в YouTube Music', url: `https://music.youtube.com/watch?v=${t.id}` }];
  }
  return a;
}

// Presence follows the reports. A new track counts once two reports in a row
// agree on it, so a half-switched player never reaches Discord.
class Presence {
  constructor() {
    this.last = null; // the state last reported as changed
    this.pending = null; // id of a new track seen once
    this.pausedSince = 0;
  }

  // report: a track from the page, null for nothing to show (or an ad).
  // Returns the new state when it changed, else undefined.
  update(report, now = Date.now()) {
    let next = { state: 'idle' };
    if (report) {
      const track = { id: report.id, title: report.title, artist: report.artist, album: report.album, art: report.art };
      if (report.playing) {
        this.pausedSince = 0;
        const start = Math.round(now - report.position * 1000);
        next = { state: 'playing', track, start };
        if (Number.isFinite(report.duration) && report.duration > 0) next.end = start + Math.round(report.duration * 1000);
      } else {
        this.pausedSince = this.pausedSince || now;
        if (now - this.pausedSince < PAUSE_LIMIT) next = { state: 'paused', track };
      }
    } else {
      this.pausedSince = 0;
    }
    const id = next.track ? next.track.id : null;
    const lastID = this.last && this.last.track ? this.last.track.id : null;
    if (id && id !== lastID && id !== this.pending) {
      this.pending = id;
      return undefined;
    }
    this.pending = null;
    if (same(next, this.last)) return undefined;
    this.last = next;
    return next;
  }
}

function same(a, b) {
  return Boolean(a && b) && a.state === b.state &&
    JSON.stringify(a.track) === JSON.stringify(b.track) &&
    Math.abs((a.start || 0) - (b.start || 0)) < DRIFT &&
    Math.abs((a.end || 0) - (b.end || 0)) < DRIFT;
}

// describe is a state for the log: what plays and where in the track.
function describe(state) {
  if (!state.track) return state.state;
  let s = `${state.state} ${state.track.artist} — ${state.track.title}`;
  if (state.state === 'playing' && state.start > 0) {
    const clock = ms => { const sec = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
    s += ` (${clock(Date.now() - state.start)}${state.end > state.start ? '/' + clock(state.end - state.start) : ''})`;
  }
  return s;
}

module.exports = { Presence, activity, artURL, text, describe, LOGO };
