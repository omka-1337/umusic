// Preload for the YouTube Music view (isolated world): window controls, the
// hairline frame, Settings below Library in the sidebar and the settings
// page. Google's pages enforce Trusted Types, so the DOM is built with
// createElement, never innerHTML.
'use strict';

const { ipcRenderer, webFrame } = require('electron');

const SVG = 'http://www.w3.org/2000/svg';

// The app's words in the language the main process picks (src/i18n.js):
// loaded before anything is drawn.
let I18N = { lang: 'en', strings: {}, langs: [], names: {} };
const tr = (key, vars = {}) =>
  (I18N.strings[key] || key).replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name]) : all));

// h builds an element: h('div', {class: 'x', onclick}, child, 'text', ...).
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...children);
  return el;
}

function icon(d, size = 24) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

const ICONS = {
  minimise: 'M5 11h14v2H5z',
  maximise: 'M5 5h14v14H5V5zm2 2v10h10V7H7z',
  close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  // Material "settings", outlined like YouTube Music's own icons.
  gear: 'M19.43 12.98c.04-.32.07-.64.07-.98 0-.34-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1c-.52-.4-1.08-.73-1.69-.98l-.38-2.65A.49.49 0 0 0 14 2h-4c-.25 0-.46.18-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1a.57.57 0 0 0-.18-.03c-.17 0-.34.09-.43.25l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98 0 .33.03.66.07.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46a.5.5 0 0 0 .61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.06.02.12.03.18.03.17 0 .34-.09.43-.25l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65zm-1.98-1.71c.04.31.05.52.05.73 0 .21-.02.43-.05.73l-.14 1.13.89.7 1.08.84-.7 1.21-1.27-.51-1.04-.42-.9.68c-.43.32-.84.56-1.25.73l-1.06.43-.16 1.13-.2 1.35h-1.4l-.19-1.35-.16-1.13-1.06-.43c-.43-.18-.83-.41-1.23-.71l-.91-.7-1.06.43-1.27.51-.7-1.21 1.08-.84.89-.7-.14-1.13c-.03-.31-.05-.54-.05-.74s.02-.43.05-.73l.14-1.13-.89-.7-1.08-.84.7-1.21 1.27.51 1.04.42.9-.68c.43-.32.84-.56 1.25-.73l1.06-.43.16-1.13.2-1.35h1.39l.19 1.35.16 1.13 1.06.43c.43.18.83.41 1.23.71l.91.7 1.06-.43 1.27-.51.7 1.21-1.07.85-.89.7.14 1.13zM12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm0 6c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z',
};

// look is the latest look settings; applyLook sets the tint from the
// transparency (0–90 %, solid when transparency is off) and turns the blur
// under the bars off when asked.
let look = { transparent: true, transparency: 30, blur: true };
function applyLook(settings) {
  look = { ...look, ...settings };
  const root = document.documentElement;
  const opacity = look.transparent ? (100 - look.transparency) / 100 : 1;
  root.style.setProperty('--umusic-opacity', String(opacity));
  root.toggleAttribute('umusic-noblur', !look.transparent || !look.blur);
}

// ---- window chrome ----

function addChrome() {
  if (document.getElementById('umusic-controls')) return;
  const button = (cls, title, d, channel) =>
    h('button', { class: cls, title, 'aria-label': title, onclick: () => ipcRenderer.send(channel) }, icon(d, 18));
  document.documentElement.append(
    h('div', { id: 'umusic-controls' },
      button('min', tr('controls.minimise'), ICONS.minimise, 'window:minimise'),
      button('max', tr('controls.maximise'), ICONS.maximise, 'window:toggle-maximise'),
      button('close', tr('controls.close'), ICONS.close, 'window:close')),
    h('div', { id: 'umusic-frame' }));
  if (addChrome.listening) return;
  addChrome.listening = true;
  // Double-click on the title bar's empty part maximises, like a real one.
  document.addEventListener('dblclick', e => {
    const t = e.target;
    if (t.closest && t.closest('ytmusic-nav-bar') && !t.closest('a, button, input, ytmusic-search-box, #right-content')) {
      ipcRenderer.send('window:toggle-maximise');
    }
  });
}

ipcRenderer.on('window:maximised', (_e, on) => {
  document.documentElement.toggleAttribute('umusic-maximised', on);
});

// ---- sidebar entry ----

const ENTRY = 'umusic-settings-entry';
const entryCSS = `
  :host { display: block; }
  .item {
    display: flex; align-items: center; height: 48px; padding: 0 16px;
    border-radius: 8px; color: #fff; cursor: pointer; outline: none;
    font: 16px/24px Roboto, Noto, sans-serif;
  }
  .item:hover, .item:focus-visible, :host([active]) .item { background: rgba(255, 255, 255, 0.1); }
  .item svg { flex: none; }
  .item span { margin-left: 20px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  :host([collapsed]) .item { display: block; height: auto; padding: 12px 0; text-align: center; }
  :host([collapsed]) .item svg { display: block; margin: 0 auto 5px; }
  :host([collapsed]) .item span { display: block; margin: 0; font: 500 10px/12px Roboto, Noto, sans-serif; }
  /* The full word may not fit the 56px collapsed entry ("Налаштування" is 70px). */
  .short, :host([collapsed]) .full { display: none !important; }
  :host([collapsed]) .short { display: block !important; }
`;

function makeEntry() {
  const host = document.createElement(ENTRY);
  const root = host.attachShadow({ mode: 'closed' });
  const open = () => toggleSettingsPage();
  root.append(
    h('style', {}, entryCSS),
    h('div', {
      class: 'item', role: 'link', tabindex: '0', title: tr('settings.title'), 'aria-label': tr('settings.title'),
      onclick: open,
      onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } },
    }, icon(ICONS.gear), h('span', { class: 'full' }, tr('settings.title')), h('span', { class: 'short' }, tr('settings.short'))));
  return host;
}

// Keeps one entry right after each Library entry (marked by page.js); the
// sidebar re-renders now and then, which can drop or move it.
function placeEntries() {
  for (const lib of document.querySelectorAll('ytmusic-guide-entry-renderer[umusic-library]')) {
    let entry = lib.nextElementSibling;
    if (!entry || entry.tagName.toLowerCase() !== ENTRY) {
      entry = makeEntry();
      lib.after(entry);
    }
    entry.toggleAttribute('collapsed', lib.hasAttribute('is-collapsed'));
    entry.toggleAttribute('active', Boolean(settingsPage));
  }
  for (const entry of document.querySelectorAll(ENTRY)) {
    const prev = entry.previousElementSibling;
    if (!prev || !prev.hasAttribute('umusic-library')) entry.remove();
  }
}

// ---- settings page ----
//
// Settings are a page of YouTube Music's own kind rather than a dialog: it
// fills the content area between the sidebar, the top bar and the player
// bar, hides the page under it, and goes away when YouTube Music navigates
// anywhere (a sidebar entry, search, a link), on Esc or on its own entry.

const pageCSS = `
  :host { all: initial; }
  .page {
    position: fixed; top: 64px; right: 0; bottom: var(--bottom, 0px); left: var(--left, 240px);
    z-index: 2; overflow-y: auto; color: #fff; -webkit-app-region: no-drag;
    font: 14px/20px Roboto, Noto, sans-serif; scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.25) transparent;
  }
  /* One centred column, as wide as the rows. */
  .inner { max-width: 840px; margin: 0 auto; padding: 40px 24px 64px; box-sizing: content-box; }
  h1 { margin: 0 0 8px; font: 700 45px/54px "YouTube Sans", Roboto, sans-serif; }
  section { margin-top: 40px; }
  h2 { margin: 0 0 8px; font: 700 28px/33.6px "YouTube Sans", Roboto, sans-serif; }
  .row {
    display: flex; align-items: center; gap: 24px; padding: 16px 0;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  }
  label.row { cursor: pointer; }
  .row.off { opacity: 0.45; pointer-events: none; }
  .row .text { flex: 1; }
  .name { font-size: 16px; line-height: 24px; }
  .hint { color: #aaa; }
  .switch { position: relative; flex: none; width: 36px; height: 20px; }
  .switch input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
  .switch .track {
    position: absolute; left: 0; right: 0; top: 3px; height: 14px; border-radius: 7px;
    background: rgba(255, 255, 255, 0.3); transition: background 0.15s;
  }
  .switch .knob {
    position: absolute; top: 0; left: 0; width: 20px; height: 20px; border-radius: 50%;
    background: #ccc; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4); transition: transform 0.15s, background 0.15s;
  }
  .switch input:checked ~ .track { background: rgba(62, 166, 255, 0.5); }
  .switch input:checked ~ .knob { transform: translateX(16px); background: #3ea6ff; }
  .switch input:focus-visible ~ .knob { outline: 2px solid #fff; outline-offset: 2px; }
  .switch input:disabled ~ * { opacity: 0.5; }
  input[type=range] { width: 200px; accent-color: #3ea6ff; }
  .value { width: 44px; text-align: right; color: #aaa; font-variant-numeric: tabular-nums; }
  select {
    max-width: 280px; height: 36px; padding: 0 10px; border-radius: 8px; cursor: pointer;
    border: 1px solid rgba(255, 255, 255, 0.2); background: #2b2b2b; color: #fff;
    font: 14px Roboto, Noto, sans-serif; color-scheme: dark;
  }
  select:focus-visible { outline: 2px solid #3ea6ff; outline-offset: 1px; }
  .note {
    box-sizing: border-box; margin-top: 16px; padding: 12px 16px;
    border-radius: 8px; background: rgba(255, 255, 255, 0.06); color: #aaa;
  }
  .note:empty { display: none; }
  .note.ok { color: #9ad59a; }
  .status { margin-top: 12px; color: #aaa; }
  .status:empty { display: none; }
  .status.error { color: #ff6e6e; }
  .actions { margin-top: 12px; }
  .actions[hidden] { display: none; }
  .reload {
    height: 36px; padding: 0 16px; border: 0; border-radius: 18px; background: #fff; color: #0f0f0f;
    font: 500 14px/36px Roboto, Noto, sans-serif; cursor: pointer;
  }
  .reload:hover { background: #d9d9d9; }
  .version { margin-top: 48px; color: #717171; font-size: 13px; }
`;

let settingsPage = null; // { host, place, close }
// Set when the language is changed from the settings page: it opens again in
// the new language once the switch is done.
let reopenSettings = false;

function toggleSettingsPage() {
  if (settingsPage) settingsPage.close();
  else openSettingsPage();
}

// Where the page goes: right of whichever sidebar shows, above the player
// bar when there is one.
function placeSettingsPage(page) {
  let left = 0;
  for (const sel of ['#guide-wrapper', '#mini-guide']) {
    const r = document.querySelector(sel)?.getBoundingClientRect();
    if (r && r.width > 0 && r.right > left) left = r.right;
  }
  const state = document.querySelector('ytmusic-app-layout')?.getAttribute('player-ui-state');
  page.style.setProperty('--left', `${Math.round(left)}px`);
  page.style.setProperty('--bottom', state && state !== 'INACTIVE' ? '72px' : '0px');
}

const toggleRow = (name, hint, input) =>
  h('label', { class: 'row' },
    h('div', { class: 'text' }, h('div', { class: 'name' }, name), h('div', { class: 'hint' }, hint)),
    h('span', { class: 'switch' }, input, h('span', { class: 'track' }), h('span', { class: 'knob' })));

async function openSettingsPage() {
  if (settingsPage) return;
  // The player page would cover this one: bring it down first.
  // (YouTube Music's newer player bar, ytmusic-miniplayer, has no toggle
  // button: a click on its cover does it.)
  if (document.querySelector('ytmusic-app-layout')?.getAttribute('player-ui-state') === 'PLAYER_PAGE_OPEN') {
    (document.querySelector('ytmusic-player-bar .toggle-player-page-button') ||
      document.querySelector('ytmusic-miniplayer .ytmusicTrackInfoThumbnailWrapper'))?.click();
  }
  const host = document.createElement('umusic-settings');
  const root = host.attachShadow({ mode: 'closed' });
  const sw = () => h('input', { type: 'checkbox', role: 'switch', disabled: true });

  const langSelect = h('select', { 'aria-label': tr('language.name') },
    h('option', { value: 'auto' }, tr('language.auto')),
    ...I18N.langs.map(l => h('option', { value: l }, I18N.names[l])));
  const transparentToggle = sw();
  const slider = h('input', { type: 'range', min: '0', max: '90', step: '5', 'aria-label': tr('transparency.name') });
  const value = h('span', { class: 'value' });
  const blurToggle = sw();
  const blurNote = h('div', { class: 'note' });
  const adblockToggle = sw();
  const lyricsToggle = sw();
  const discordToggle = sw();
  const updateToggle = sw();
  const status = h('div', { class: 'status' });
  const actions = h('div', { class: 'actions', hidden: true },
    h('button', { class: 'reload', onclick: () => ipcRenderer.send('page:reload') }, tr('reload')));
  const say = (msg, error = false) => { status.textContent = msg; status.classList.toggle('error', error); };
  const versionLine = h('div', { class: 'version' });
  ipcRenderer.invoke('app:version').then(v => { if (v) versionLine.textContent = `UMusic ${v}`; });

  const sliderRow = h('div', { class: 'row' },
    h('div', { class: 'text' }, h('div', { class: 'name' }, tr('transparency.name')), h('div', { class: 'hint' }, tr('transparency.hint'))),
    slider, value);
  const blurRow = toggleRow(tr('blurInside.name'), tr('blurInside.hint'), blurToggle);

  const page = h('div', { class: 'page', role: 'main', 'aria-label': tr('settings.title') },
    h('div', { class: 'inner' },
      h('h1', {}, tr('settings.title')),
      h('section', {},
        h('h2', {}, tr('section.general')),
        h('div', { class: 'row' },
          h('div', { class: 'text' }, h('div', { class: 'name' }, tr('language.name')), h('div', { class: 'hint' }, tr('language.hint'))),
          langSelect),
        toggleRow(tr('autoUpdate.name'), tr('autoUpdate.hint'), updateToggle)),
      h('section', {},
        h('h2', {}, tr('section.appearance')),
        toggleRow(tr('transparent.name'), tr('transparent.hint'), transparentToggle),
        sliderRow,
        blurRow,
        blurNote),
      h('section', {},
        h('h2', {}, tr('section.playback')),
        toggleRow(tr('adblock.name'), tr('adblock.hint'), adblockToggle),
        status, actions,
        toggleRow(tr('lyrics.name'), tr('lyrics.hint'), lyricsToggle)),
      h('section', {},
        h('h2', {}, tr('section.integrations')),
        toggleRow(tr('discord.name'), tr('discord.hint'), discordToggle)),
      versionLine));
  root.append(h('style', {}, pageCSS), page);

  // Away when YouTube Music goes anywhere, or on Esc.
  const startURL = location.href;
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const onNav = () => close();
  // A sidebar entry closes it even when YouTube Music stays where it is.
  const onClick = e => {
    const entry = e.target instanceof Element && e.target.closest('ytmusic-guide-entry-renderer');
    if (entry) close();
  };
  const tick = setInterval(() => {
    if (location.href !== startURL) return close();
    placeSettingsPage(page);
  }, 200);
  function close() {
    clearInterval(tick);
    host.remove();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('yt-navigate-start', onNav, true);
    document.removeEventListener('click', onClick, true);
    for (const e of document.querySelectorAll(ENTRY)) e.removeAttribute('active');
    document.documentElement.removeAttribute('umusic-settings-open');
    settingsPage = null;
  }
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('yt-navigate-start', onNav, true);
  document.addEventListener('click', onClick, true);
  placeSettingsPage(page);
  document.documentElement.append(host);
  document.documentElement.setAttribute('umusic-settings-open', '');
  settingsPage = { host, close };
  for (const e of document.querySelectorAll(ENTRY)) e.setAttribute('active', '');

  // Transparency off makes the level and the blur moot.
  const showAppearance = s => {
    sliderRow.classList.toggle('off', !s.transparent);
    blurRow.classList.toggle('off', !s.transparent);
  };
  const show = s => {
    langSelect.value = s.language;
    transparentToggle.checked = s.transparent;
    slider.value = String(s.transparency);
    value.textContent = `${s.transparency}%`;
    blurToggle.checked = s.blur;
    adblockToggle.checked = s.adblock;
    lyricsToggle.checked = s.syncedLyrics;
    discordToggle.checked = s.discord;
    updateToggle.checked = s.autoUpdate;
    for (const t of [transparentToggle, blurToggle, adblockToggle, lyricsToggle, discordToggle, updateToggle]) t.disabled = false;
    showAppearance(s);
  };
  const s0 = await ipcRenderer.invoke('settings:get');
  if (!settingsPage) return;
  show(s0);
  ipcRenderer.invoke('blur:hint').then(b => {
    if (!b || !settingsPage) return;
    blurNote.textContent = b.text;
    blurNote.classList.toggle('ok', b.active);
  });

  const set = patch => ipcRenderer.invoke('settings:set', patch);
  // A new language reloads the page (the main process sees to it).
  langSelect.addEventListener('change', () => { reopenSettings = true; set({ language: langSelect.value }); });
  transparentToggle.addEventListener('change', async () => {
    const s = await set({ transparent: transparentToggle.checked });
    if (s && !s.error) { applyLook(s); showAppearance(s); }
  });
  blurToggle.addEventListener('change', async () => {
    const s = await set({ blur: blurToggle.checked });
    if (s && !s.error) applyLook(s);
  });
  // The look follows the slider live; the value is saved when let go.
  slider.addEventListener('input', () => {
    const t = Number(slider.value);
    value.textContent = `${t}%`;
    applyLook({ transparency: t });
  });
  slider.addEventListener('change', () => set({ transparency: Number(slider.value) }));
  lyricsToggle.addEventListener('change', async () => {
    await set({ syncedLyrics: lyricsToggle.checked });
    resetLyrics();
  });
  discordToggle.addEventListener('change', () => set({ discord: discordToggle.checked }));
  updateToggle.addEventListener('change', () => set({ autoUpdate: updateToggle.checked }));
  adblockToggle.addEventListener('change', async () => {
    const want = adblockToggle.checked;
    adblockToggle.disabled = true;
    say(want ? tr('adblock.enabling') : '');
    const res = await set({ adblock: want });
    if (!settingsPage) return;
    if (res.error) {
      adblockToggle.checked = !want;
      say(res.error, true);
    } else {
      say(tr(want ? 'adblock.on' : 'adblock.off'));
      actions.hidden = false;
    }
    adblockToggle.disabled = false;
  });
}

// ---- synced lyrics ----
//
// In the player's Lyrics tab, lines from LRCLIB replace YouTube Music's plain
// text: the current line lights up and stays in the middle, a click on a line
// jumps there. Without synced lyrics for the track the tab stays as it is.

const LYRICS_TAB = 'ytmusic-tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"]';
const LEAD = 0.15; // light a line a moment early, as it is read ahead
const lyr = { id: null, data: null, asking: false, retryAt: 0, el: null, lines: [], active: -1, userUntil: 0 };

// YouTube Music plays a queue without gaps on one video element, whose clock
// runs on from track to track (226 s into the queue can be 1 s into the
// track). The track's own time is the player's, readable only in the page's
// world: the difference is asked for every second and taken off the video's
// clock, which stays smooth in between. Unknown right after a track change.
const clock = { offset: null, asking: false, at: 0, gen: 0 };
const CLOCK_JS = `(() => {
  const m = document.getElementById('movie_player');
  const v = document.querySelector('video');
  return m && v && m.getCurrentTime ? v.currentTime - m.getCurrentTime() : null;
})()`;

function resetClock() {
  Object.assign(clock, { offset: null, asking: false, at: 0, gen: clock.gen + 1 });
}

function trackTime(video) {
  if (!clock.asking && Date.now() - clock.at > 1000) {
    clock.asking = true;
    const gen = clock.gen;
    webFrame.executeJavaScript(CLOCK_JS).then(offset => {
      if (gen === clock.gen && typeof offset === 'number' && Number.isFinite(offset)) clock.offset = offset;
    }, () => {}).finally(() => {
      if (gen === clock.gen) { clock.asking = false; clock.at = Date.now(); }
    });
  }
  return clock.offset === null ? null : video.currentTime - clock.offset;
}

function resetLyrics() {
  if (lyr.el) lyr.el.remove();
  const tab = document.querySelector(LYRICS_TAB);
  if (tab) tab.removeAttribute('umusic-synced');
  Object.assign(lyr, { id: null, data: null, retryAt: 0, el: null, lines: [], active: -1 });
}

function renderLyrics(data) {
  const el = h('umusic-lyrics', {});
  if (data.instrumental) {
    el.append(h('div', { class: 'umusic-line active' }, tr('lyrics.instrumental')));
  } else {
    lyr.lines = data.lines.map(line => {
      const div = h('div', { class: 'umusic-line', onclick: () => ipcRenderer.send('player:seek', line.t) }, line.text || '♪');
      el.append(div);
      return { t: line.t, div };
    });
  }
  el.append(h('div', { class: 'umusic-lyrics-source' }, tr('lyrics.source', { source: data.source })));
  // Scrolling by hand pauses following the song for a few seconds.
  for (const ev of ['wheel', 'touchmove']) el.addEventListener(ev, () => { lyr.userUntil = Date.now() + 4000; }, { passive: true });
  return el;
}

function lyricsTick() {
  const tab = document.querySelector(LYRICS_TAB);
  const id = location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null;
  if (!tab || !id) return;
  if (id !== lyr.id) { resetLyrics(); resetClock(); lyr.id = id; }

  if (lyr.data === null && !lyr.asking && Date.now() >= lyr.retryAt) {
    lyr.asking = true;
    ipcRenderer.invoke('lyrics:get', id).then(res => {
      lyr.asking = false;
      if (lyr.id !== id) return;
      if (!res) { lyr.retryAt = Date.now() + 1000; return; } // the player has not reported it yet
      lyr.data = res;
    }, () => { lyr.asking = false; lyr.retryAt = Date.now() + 5000; });
  }
  const data = lyr.data;
  if (!data || data.none || data.disabled) return;

  // YouTube Music re-renders the tab now and then: keep our block in it.
  const box = tab.querySelector('ytmusic-section-list-renderer #contents') || tab;
  if (!lyr.el) lyr.el = renderLyrics(data);
  if (lyr.el.parentElement !== box) box.append(lyr.el);
  tab.setAttribute('umusic-synced', '');

  const player = document.getElementById('movie_player');
  const video = document.querySelector('video');
  if (!video || !lyr.lines.length || (player && player.classList.contains('ad-showing'))) return;
  const now = trackTime(video);
  if (now === null) return;
  const time = now + LEAD;
  let i = -1;
  while (i + 1 < lyr.lines.length && lyr.lines[i + 1].t <= time) i++;
  if (i === lyr.active) return;
  lyr.active = i;
  lyr.lines.forEach((l, k) => {
    l.div.classList.toggle('active', k === i);
    l.div.classList.toggle('past', k < i);
  });
  if (i >= 0 && Date.now() > lyr.userUntil) lyr.lines[i].div.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// ---- sign-in through Firefox ----
//
// Google refuses sign-in in this window, so the main process opens Firefox
// for it (src/firefoxlogin.js); this card says so and can cancel it.

const signinCSS = `
  .card {
    position: fixed; right: 24px; bottom: 96px; z-index: 10002; width: 360px;
    padding: 16px 20px; border-radius: 12px; background: #212121; color: #fff;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5); font: 14px/20px Roboto, Noto, sans-serif;
    -webkit-app-region: no-drag;
  }
  .title { font: 500 16px/24px Roboto, Noto, sans-serif; margin-bottom: 4px; }
  .text { color: #aaa; }
  .actions { display: flex; justify-content: flex-end; margin-top: 12px; }
  button {
    height: 36px; padding: 0 16px; border: 0; border-radius: 18px; background: #fff; color: #0f0f0f;
    font: 500 14px/36px Roboto, Noto, sans-serif; cursor: pointer;
  }
  button:hover { background: #d9d9d9; }
`;
let signinCard = null;

ipcRenderer.on('signin:state', (_e, { state, message }) => {
  // Fetching Firefox reports its progress often: update the text in place.
  if (state === 'preparing' && signinCard && signinCard.state === 'preparing') {
    signinCard.text.textContent = message;
    return;
  }
  if (signinCard) { signinCard.host.remove(); signinCard = null; }
  if (!['preparing', 'waiting', 'error'].includes(state)) return; // done reloads the page
  const host = document.createElement('umusic-signin');
  const root = host.attachShadow({ mode: 'closed' });
  const close = () => { host.remove(); if (signinCard && signinCard.host === host) signinCard = null; };
  const cancel = h('button', { onclick: () => ipcRenderer.send('signin:cancel') }, tr('signin.cancel'));
  const [title, body, button] = {
    preparing: [tr('signin.title'), message, cancel],
    waiting: [tr('signin.title'), tr('signin.text'), cancel],
    error: [tr('signin.failedTitle'), message, h('button', { onclick: close }, tr('close'))],
  }[state];
  const text = h('div', { class: 'text' }, body);
  root.append(h('style', {}, signinCSS),
    h('div', { class: 'card', role: 'status' }, h('div', { class: 'title' }, title), text, h('div', { class: 'actions' }, button)));
  document.documentElement.append(host);
  signinCard = { host, state, text };
});

// ---- shelf edge fades ----
//
// style.css fades a shelf's edge where more of it lies beyond; this marks
// those edges, on scroll and now and then for shelves YouTube Music adds.

const FADE = 'ytmusic-carousel #items, ytmusic-chip-cloud-renderer #chips';

function markFade(el) {
  const rest = el.scrollWidth - el.clientWidth - el.scrollLeft;
  el.toggleAttribute('umusic-fade-start', el.scrollLeft > 2);
  el.toggleAttribute('umusic-fade-end', rest > 2);
}

// ---- search in the middle ----
//
// The search box keeps its place in YouTube Music's layout and is shifted
// (CSS translate) so that its middle meets the window's, as far as the
// buttons on the right leave room. Not on the search page, which YouTube
// Music widens.

function centreSearch() {
  const nav = document.querySelector('ytmusic-nav-bar');
  const box = nav && nav.querySelector('ytmusic-search-box');
  if (!box) return;
  box.style.translate = '';
  if (nav.hasAttribute('is-search-page')) return;
  const r = box.getBoundingClientRect();
  const buttons = [...nav.querySelectorAll('#right-content > *')].map(e => e.getBoundingClientRect()).filter(b => b.width > 0);
  // The window controls take the last 150px.
  const room = Math.min(innerWidth - 150, ...buttons.map(b => b.left)) - 16 - r.right;
  const shift = Math.max(0, Math.min(innerWidth / 2 - (r.left + r.width / 2), room));
  if (shift >= 1) box.style.translate = `${Math.round(shift)}px 0`;
}

// ---- long track titles ----

// The player bar's title, when longer than its width (style.css), fades at
// the edge with text behind it; on hover it scrolls to the end and back, and
// eases back to the start when the mouse leaves.
const TITLE = 'ytmusic-player-bar .content-info-wrapper .title';
const FADE_PX = '24px';
const marquee = { el: null, text: '', pos: 0, hover: false, raf: 0 };

function titleFade(el) {
  const max = el.scrollWidth - el.clientWidth;
  const long = max > 1;
  el.toggleAttribute('umusic-long', long);
  el.style.setProperty('--umusic-title-l', long && el.scrollLeft > 1 ? FADE_PX : '0px');
  el.style.setProperty('--umusic-title-r', long && el.scrollLeft < max - 1 ? FADE_PX : '0px');
  return Math.max(0, max);
}

function runMarquee() {
  cancelAnimationFrame(marquee.raf);
  const el = marquee.el;
  let last = performance.now();
  let dir = 1;
  let waitUntil = last + 700; // a moment to read the start first
  const step = now => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const max = titleFade(el);
    if (!marquee.hover) {
      marquee.pos = Math.max(0, marquee.pos - 300 * dt);
    } else if (max > 0 && now >= waitUntil) {
      marquee.pos += dir * 40 * dt;
      if (marquee.pos >= max || marquee.pos <= 0) {
        marquee.pos = Math.min(max, Math.max(0, marquee.pos));
        dir = -dir;
        waitUntil = now + 1200;
      }
    }
    el.scrollLeft = marquee.pos;
    titleFade(el);
    if (marquee.hover || marquee.pos > 0) marquee.raf = requestAnimationFrame(step);
  };
  marquee.raf = requestAnimationFrame(step);
}

function titleTick() {
  const el = document.querySelector(TITLE);
  if (!el) return;
  if (el !== marquee.el) {
    marquee.el = el;
    el.addEventListener('mouseenter', () => { marquee.hover = true; runMarquee(); });
    el.addEventListener('mouseleave', () => { marquee.hover = false; runMarquee(); });
  }
  // A new track starts from its first letter.
  if (el.textContent !== marquee.text) {
    marquee.text = el.textContent;
    marquee.pos = 0;
    el.scrollLeft = 0;
  }
  titleFade(el);
}

// The controls group is centred by the grid (style.css); play/pause sits a
// little off its middle (the buttons beside it are spaced unevenly), so the
// group shifts by that much to put play/pause itself on the bar's centre.
function centrePlay() {
  const bar = document.querySelector('ytmusic-player-bar');
  const group = bar && bar.querySelector('.left-controls');
  const play = group && group.querySelector('#play-pause-button');
  if (!play || !play.offsetWidth) return;
  const current = parseFloat(group.style.translate) || 0;
  const b = bar.getBoundingClientRect();
  const p = play.getBoundingClientRect();
  const shift = Math.round(current + (b.left + b.width / 2) - (p.left + p.width / 2));
  if (shift !== current) group.style.translate = shift ? `${shift}px 0` : '';
}

// ---- what's new ----

// After an update, the new versions' entries from CHANGELOG.md (main.js
// whatsNew): English like the changelog itself, in a dialog in YouTube
// Music's style. Closed by its button, Esc or a click beside it.
const whatsNewCSS = `
  .scrim { position: fixed; inset: 0; z-index: 9990; display: grid; place-items: center;
    background: rgba(0, 0, 0, 0.55); font-family: Roboto, Noto, sans-serif; color: #fff; }
  .card { box-sizing: border-box; width: min(560px, calc(100vw - 48px)); max-height: min(70vh, 640px);
    display: flex; flex-direction: column; background: #212121; border-radius: 12px;
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.5), inset 0 0 0 1px rgba(255, 255, 255, 0.08); }
  h1 { margin: 0; padding: 24px 24px 8px; font: 700 22px/28px "YouTube Sans", Roboto, sans-serif; }
  .body { overflow-y: auto; padding: 0 24px 8px; scrollbar-width: thin; }
  h2 { margin: 16px 0 0; font: 700 15px/20px Roboto, sans-serif; color: #fff; }
  h3 { margin: 14px 0 6px; font: 500 12px/16px Roboto, sans-serif; letter-spacing: 0.06em;
    text-transform: uppercase; color: #aaa; }
  ul { margin: 0; padding-left: 20px; }
  li { margin: 4px 0; font-size: 14px; line-height: 20px; color: #e8e8e8; }
  .actions { display: flex; justify-content: flex-end; padding: 16px 24px 20px; }
  button { height: 36px; padding: 0 20px; border: 0; border-radius: 18px; background: #fff; color: #030303;
    font: 500 14px/36px Roboto, Noto, sans-serif; cursor: pointer; }
  button:hover { background: #d9d9d9; }
`;

function showWhatsNew({ version, entries }) {
  const host = document.createElement('umusic-whats-new');
  const root = host.attachShadow({ mode: 'closed' });
  const close = () => { host.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const many = entries.length > 1;
  const body = h('div', { class: 'body' },
    ...entries.flatMap(entry => [
      ...(many ? [h('h2', {}, entry.version)] : []),
      ...entry.sections.flatMap(s => [
        ...(s.title ? [h('h3', {}, s.title)] : []),
        h('ul', {}, ...s.items.map(item => h('li', {}, item))),
      ]),
    ]));
  const button = h('button', { onclick: close }, tr('whatsNew.close'));
  const scrim = h('div', { class: 'scrim', onclick: e => { if (e.target === scrim) close(); } },
    h('div', { class: 'card', role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('whatsNew.title', { version }) },
      h('h1', {}, tr('whatsNew.title', { version })), body, h('div', { class: 'actions' }, button)));
  root.append(h('style', {}, whatsNewCSS), scrim);
  document.documentElement.append(host);
  document.addEventListener('keydown', onKey, true);
  button.focus();
}

// ---- language ----

// The language changed in place (main.js switchLanguage, no reload): the
// app's own words follow.
ipcRenderer.on('i18n:changed', async () => {
  I18N = (await ipcRenderer.invoke('i18n:get', document.documentElement.lang)) || I18N;
  document.getElementById('umusic-controls')?.remove();
  document.getElementById('umusic-frame')?.remove();
  addChrome();
  document.querySelectorAll(ENTRY).forEach(e => e.remove());
  placeEntries();
  resetLyrics();
  const reopen = Boolean(settingsPage) || reopenSettings;
  reopenSettings = false;
  if (settingsPage) settingsPage.close();
  if (reopen) openSettingsPage();
});

// ---- start ----

// The app's styles and look before YouTube Music draws anything: the preload
// runs before the page is parsed, and the stylesheet comes in one synchronous
// call instead of after the page's scripts (where it used to show up late).
const boot = ipcRenderer.sendSync('boot:get');
if (boot) {
  webFrame.insertCSS(boot.css);
  // Page-world changes (src/ytm/mainworld.js), in before YouTube Music's scripts.
  webFrame.executeJavaScript(boot.mainWorld).catch(() => {});
  // The root element may not be there yet this early.
  const onRoot = fn => {
    if (document.documentElement) return fn();
    const mo = new MutationObserver(() => { if (document.documentElement) { mo.disconnect(); fn(); } });
    mo.observe(document, { childList: true });
  };
  onRoot(() => applyLook(boot.look));
}

window.addEventListener('DOMContentLoaded', async () => {
  I18N = (await ipcRenderer.invoke('i18n:get', document.documentElement.lang)) || I18N;
  addChrome();
  if (!boot) applyLook(await ipcRenderer.invoke('settings:get'));
  setInterval(placeEntries, 1000);
  setInterval(lyricsTick, 100);
  // Scroll events don't bubble, but a capturing listener on the document
  // sees them all.
  document.addEventListener('scroll', e => {
    if (e.target instanceof Element && e.target.matches(FADE)) markFade(e.target);
  }, { capture: true, passive: true });
  setInterval(() => document.querySelectorAll(FADE).forEach(markFade), 500);
  setInterval(() => { titleTick(); centrePlay(); }, 500);
  ipcRenderer.invoke('changelog:get').then(c => { if (c) showWhatsNew(c); }, () => {});
  window.addEventListener('resize', () => { centreSearch(); centrePlay(); });
  setInterval(centreSearch, 1000);
  centreSearch();
});
