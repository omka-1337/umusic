// Settings the "Налаштування" panel changes, kept as JSON in the app's data
// directory. Unknown or broken values fall back to the defaults.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { LANGS } = require('./i18n');

const DEFAULTS = Object.freeze({
  adblock: false,
  // A see-through window at all; off makes it solid like YouTube Music.
  transparent: true,
  // How much of the desktop shows through the window, 0–90 %.
  transparency: 30,
  // Blur under the bars (and, on Windows 11, Acrylic behind the window).
  blur: true,
  // Time-synced lyrics from LRCLIB in the Lyrics tab.
  syncedLyrics: true,
  // "Listening to" status in Discord.
  discord: true,
  // Check for updates on start, and apply one already downloaded (Velopack
  // installs only). Off, the app stays on its version until turned back on.
  autoUpdate: true,
  // The version whose "What's new" was last shown (the app's own; null
  // before the first start that knew of it).
  seenVersion: null,
  // 'auto' leaves the language to YouTube Music, the app following it;
  // otherwise one of i18n.LANGS for both.
  language: 'auto',
  // YouTube Music's own language before the app first set one ('' for none),
  // which 'auto' puts back; null when nothing is saved.
  ytmLangBefore: null,
});

function clean(s) {
  const out = { ...DEFAULTS };
  if (s && typeof s.adblock === 'boolean') out.adblock = s.adblock;
  if (s && typeof s.transparent === 'boolean') out.transparent = s.transparent;
  if (s && typeof s.blur === 'boolean') out.blur = s.blur;
  if (s && typeof s.syncedLyrics === 'boolean') out.syncedLyrics = s.syncedLyrics;
  if (s && typeof s.discord === 'boolean') out.discord = s.discord;
  if (s && typeof s.autoUpdate === 'boolean') out.autoUpdate = s.autoUpdate;
  if (s && typeof s.seenVersion === 'string' && /^\d+\.\d+\.\d+$/.test(s.seenVersion)) out.seenVersion = s.seenVersion;
  if (s && (s.language === 'auto' || LANGS.includes(s.language))) out.language = s.language;
  if (s && typeof s.ytmLangBefore === 'string' && /^[A-Za-z-]{0,12}$/.test(s.ytmLangBefore)) out.ytmLangBefore = s.ytmLangBefore;
  if (s && Number.isFinite(s.transparency)) out.transparency = Math.min(90, Math.max(0, Math.round(s.transparency)));
  return out;
}

class Settings {
  constructor(dir) {
    this.file = path.join(dir, 'settings.json');
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) {}
    this.value = clean(saved);
  }

  get() { return { ...this.value }; }

  // update merges patch in, saves, and returns the new settings.
  update(patch) {
    this.value = clean({ ...this.value, ...patch });
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.value, null, 2) + '\n');
    fs.renameSync(tmp, this.file);
    return this.get();
  }
}

module.exports = { Settings, DEFAULTS, clean };
