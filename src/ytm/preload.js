// Preload for the YouTube Music view (isolated world): window controls, the
// hairline frame, "Налаштування" below Library in the sidebar and the settings
// panel. Google's pages enforce Trusted Types, so the DOM is built with
// createElement, never innerHTML.
'use strict';

const { ipcRenderer } = require('electron');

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

// applyLook sets the tint from the transparency setting (0–90 %).
function applyLook(settings) {
  const opacity = (100 - settings.transparency) / 100;
  document.documentElement.style.setProperty('--ytmusium-opacity', String(opacity));
}

// ---- window chrome ----

function addChrome() {
  if (document.getElementById('ytmusium-controls')) return;
  const button = (cls, title, d, channel) =>
    h('button', { class: cls, title, 'aria-label': title, onclick: () => ipcRenderer.send(channel) }, icon(d, 18));
  document.documentElement.append(
    h('div', { id: 'ytmusium-controls' },
      button('min', tr('controls.minimise'), ICONS.minimise, 'window:minimise'),
      button('max', tr('controls.maximise'), ICONS.maximise, 'window:toggle-maximise'),
      button('close', tr('controls.close'), ICONS.close, 'window:close')),
    h('div', { id: 'ytmusium-frame' }));
  // Double-click on the title bar's empty part maximises, like a real one.
  document.addEventListener('dblclick', e => {
    const t = e.target;
    if (t.closest && t.closest('ytmusic-nav-bar') && !t.closest('a, button, input, ytmusic-search-box, #right-content')) {
      ipcRenderer.send('window:toggle-maximise');
    }
  });
}

ipcRenderer.on('window:maximised', (_e, on) => {
  document.documentElement.toggleAttribute('ytmusium-maximised', on);
});

// ---- sidebar entry ----

const ENTRY = 'ytmusium-settings-entry';
const entryCSS = `
  :host { display: block; }
  .item {
    display: flex; align-items: center; height: 48px; padding: 0 16px;
    border-radius: 8px; color: #fff; cursor: pointer; outline: none;
    font: 16px/24px Roboto, Noto, sans-serif;
  }
  .item:hover, .item:focus-visible { background: rgba(255, 255, 255, 0.1); }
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
  const open = () => openPanel();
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
  for (const lib of document.querySelectorAll('ytmusic-guide-entry-renderer[ytmusium-library]')) {
    let entry = lib.nextElementSibling;
    if (!entry || entry.tagName.toLowerCase() !== ENTRY) {
      entry = makeEntry();
      lib.after(entry);
    }
    entry.toggleAttribute('collapsed', lib.hasAttribute('is-collapsed'));
  }
  for (const entry of document.querySelectorAll(ENTRY)) {
    const prev = entry.previousElementSibling;
    if (!prev || !prev.hasAttribute('ytmusium-library')) entry.remove();
  }
}

// ---- settings panel ----

const panelCSS = `
  .backdrop {
    position: fixed; inset: 0; z-index: 10001; background: rgba(0, 0, 0, 0.6);
    display: flex; align-items: center; justify-content: center;
    font: 14px/20px Roboto, Noto, sans-serif; color: #fff; -webkit-app-region: no-drag;
  }
  .panel {
    width: min(480px, calc(100vw - 48px)); background: #212121; border-radius: 12px;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5); padding: 20px 24px 24px;
  }
  header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  h2 { margin: 0; font: 500 20px/28px Roboto, Noto, sans-serif; }
  .close {
    width: 40px; height: 40px; margin-right: -8px; border: 0; border-radius: 50%;
    background: none; color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center;
  }
  .close:hover, .close:focus-visible { background: rgba(255, 255, 255, 0.1); outline: none; }
  .row { display: flex; align-items: center; gap: 16px; padding: 12px 0; }
  label.row { cursor: pointer; }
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
  input[type=range] { width: 160px; accent-color: #3ea6ff; }
  select {
    max-width: 220px; height: 36px; padding: 0 10px; border-radius: 8px; cursor: pointer;
    border: 1px solid rgba(255, 255, 255, 0.2); background: #2b2b2b; color: #fff;
    font: 14px Roboto, Noto, sans-serif; color-scheme: dark;
  }
  select:focus-visible { outline: 2px solid #3ea6ff; outline-offset: 1px; }
  .value { width: 40px; text-align: right; color: #aaa; font-variant-numeric: tabular-nums; }
  .note { margin: -4px 0 4px; padding: 10px 12px; border-radius: 8px; background: rgba(255, 255, 255, 0.06); color: #aaa; }
  .note:empty { display: none; }
  .note.ok { color: #9ad59a; }
  .status { margin-top: 4px; color: #aaa; }
  .actions { display: flex; justify-content: flex-end; margin-top: 16px; }
  .actions[hidden] { display: none; }
  .reload {
    height: 36px; padding: 0 16px; border: 0; border-radius: 18px; background: #fff; color: #0f0f0f;
    font: 500 14px/36px Roboto, Noto, sans-serif; cursor: pointer;
  }
  .reload:hover { background: #d9d9d9; }
  .status:empty { display: none; }
  .status.error { color: #ff6e6e; }
`;

let panel = null;

async function openPanel() {
  if (panel) return;
  const host = document.createElement('ytmusium-settings');
  const root = host.attachShadow({ mode: 'closed' });

  const toggle = h('input', { type: 'checkbox', role: 'switch', disabled: true });
  const lyricsToggle = h('input', { type: 'checkbox', role: 'switch', disabled: true });
  const discordToggle = h('input', { type: 'checkbox', role: 'switch', disabled: true });
  const langSelect = h('select', { 'aria-label': tr('language.name') },
    h('option', { value: 'auto' }, tr('language.auto')),
    ...I18N.langs.map(l => h('option', { value: l }, I18N.names[l])));
  const slider = h('input', { type: 'range', min: '0', max: '90', step: '5', 'aria-label': tr('transparency.name') });
  const value = h('span', { class: 'value' });
  const status = h('div', { class: 'status' });
  const blurNote = h('div', { class: 'note' });
  // Ad filters that work inside the page apply from its next load.
  const actions = h('div', { class: 'actions', hidden: true },
    h('button', { class: 'reload', onclick: () => ipcRenderer.send('page:reload') }, tr('reload')));
  const say = (msg, error = false) => { status.textContent = msg; status.classList.toggle('error', error); };

  const close = () => {
    host.remove();
    document.removeEventListener('keydown', onKey, true);
    panel = null;
  };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };

  const backdrop = h('div', { class: 'backdrop', onclick: e => { if (e.target === backdrop) close(); } },
    h('div', { class: 'panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('settings.title') },
      h('header', {},
        h('h2', {}, tr('settings.title')),
        h('button', { class: 'close', 'aria-label': tr('close'), onclick: close }, icon(ICONS.close))),
      h('label', { class: 'row' },
        h('div', { class: 'text' },
          h('div', { class: 'name' }, tr('adblock.name')),
          h('div', { class: 'hint' }, tr('adblock.hint'))),
        h('span', { class: 'switch' }, toggle, h('span', { class: 'track' }), h('span', { class: 'knob' }))),
      h('label', { class: 'row' },
        h('div', { class: 'text' },
          h('div', { class: 'name' }, tr('lyrics.name')),
          h('div', { class: 'hint' }, tr('lyrics.hint'))),
        h('span', { class: 'switch' }, lyricsToggle, h('span', { class: 'track' }), h('span', { class: 'knob' }))),
      h('label', { class: 'row' },
        h('div', { class: 'text' },
          h('div', { class: 'name' }, tr('discord.name')),
          h('div', { class: 'hint' }, tr('discord.hint'))),
        h('span', { class: 'switch' }, discordToggle, h('span', { class: 'track' }), h('span', { class: 'knob' }))),
      h('div', { class: 'row' },
        h('div', { class: 'text' },
          h('div', { class: 'name' }, tr('transparency.name')),
          h('div', { class: 'hint' }, tr('transparency.hint'))),
        slider, value),
      h('div', { class: 'row' },
        h('div', { class: 'text' },
          h('div', { class: 'name' }, tr('language.name')),
          h('div', { class: 'hint' }, tr('language.hint'))),
        langSelect),
      blurNote,
      status,
      actions));
  root.append(h('style', {}, panelCSS), backdrop);
  document.addEventListener('keydown', onKey, true);
  document.body.append(host);
  panel = host;

  const show = s => {
    toggle.checked = s.adblock;
    toggle.disabled = false;
    lyricsToggle.checked = s.syncedLyrics;
    lyricsToggle.disabled = false;
    discordToggle.checked = s.discord;
    discordToggle.disabled = false;
    langSelect.value = s.language;
    slider.value = String(s.transparency);
    value.textContent = `${s.transparency}%`;
  };
  show(await ipcRenderer.invoke('settings:get'));
  toggle.focus();
  ipcRenderer.invoke('blur:hint').then(b => {
    if (!b || !panel) return;
    blurNote.textContent = b.text;
    blurNote.classList.toggle('ok', b.active);
  });

  toggle.addEventListener('change', async () => {
    const want = toggle.checked;
    toggle.disabled = true;
    say(want ? tr('adblock.enabling') : '');
    const res = await ipcRenderer.invoke('settings:set', { adblock: want });
    if (!panel) return;
    if (res.error) {
      toggle.checked = !want;
      say(res.error, true);
    } else {
      say(tr(want ? 'adblock.on' : 'adblock.off'));
      actions.hidden = false;
    }
    toggle.disabled = false;
  });

  discordToggle.addEventListener('change', () => ipcRenderer.invoke('settings:set', { discord: discordToggle.checked }));
  // A new language reloads the page (the main process sees to it).
  langSelect.addEventListener('change', () => ipcRenderer.invoke('settings:set', { language: langSelect.value }));

  lyricsToggle.addEventListener('change', async () => {
    await ipcRenderer.invoke('settings:set', { syncedLyrics: lyricsToggle.checked });
    resetLyrics();
  });

  // The look follows the slider live; the value is saved when let go.
  slider.addEventListener('input', () => {
    const t = Number(slider.value);
    value.textContent = `${t}%`;
    applyLook({ transparency: t });
  });
  slider.addEventListener('change', () => ipcRenderer.invoke('settings:set', { transparency: Number(slider.value) }));
}

// ---- synced lyrics ----
//
// In the player's Lyrics tab, lines from LRCLIB replace YouTube Music's plain
// text: the current line lights up and stays in the middle, a click on a line
// jumps there. Without synced lyrics for the track the tab stays as it is.

const LYRICS_TAB = 'ytmusic-tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"]';
const LEAD = 0.15; // light a line a moment early, as it is read ahead
const lyr = { id: null, data: null, asking: false, retryAt: 0, el: null, lines: [], active: -1, userUntil: 0 };

function resetLyrics() {
  if (lyr.el) lyr.el.remove();
  const tab = document.querySelector(LYRICS_TAB);
  if (tab) tab.removeAttribute('ytmusium-synced');
  Object.assign(lyr, { id: null, data: null, retryAt: 0, el: null, lines: [], active: -1 });
}

function renderLyrics(data) {
  const el = h('ytmusium-lyrics', {});
  if (data.instrumental) {
    el.append(h('div', { class: 'ytmusium-line active' }, tr('lyrics.instrumental')));
  } else {
    lyr.lines = data.lines.map(line => {
      const div = h('div', { class: 'ytmusium-line', onclick: () => ipcRenderer.send('player:seek', line.t) }, line.text || '♪');
      el.append(div);
      return { t: line.t, div };
    });
  }
  el.append(h('div', { class: 'ytmusium-lyrics-source' }, tr('lyrics.source', { source: data.source })));
  // Scrolling by hand pauses following the song for a few seconds.
  for (const ev of ['wheel', 'touchmove']) el.addEventListener(ev, () => { lyr.userUntil = Date.now() + 4000; }, { passive: true });
  return el;
}

function lyricsTick() {
  const tab = document.querySelector(LYRICS_TAB);
  const id = location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null;
  if (!tab || !id) return;
  if (id !== lyr.id) { resetLyrics(); lyr.id = id; }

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
  tab.setAttribute('ytmusium-synced', '');

  const player = document.getElementById('movie_player');
  const video = document.querySelector('video');
  if (!video || !lyr.lines.length || (player && player.classList.contains('ad-showing'))) return;
  const time = video.currentTime + LEAD;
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
  if (signinCard) { signinCard.remove(); signinCard = null; }
  if (state !== 'waiting' && state !== 'error') return; // done reloads the page
  const host = document.createElement('ytmusium-signin');
  const root = host.attachShadow({ mode: 'closed' });
  const close = () => { host.remove(); if (signinCard === host) signinCard = null; };
  const [title, text, button] = state === 'waiting'
    ? [tr('signin.title'), tr('signin.text'),
       h('button', { onclick: () => ipcRenderer.send('signin:cancel') }, tr('signin.cancel'))]
    : [tr('signin.failedTitle'), message, h('button', { onclick: close }, tr('close'))];
  root.append(h('style', {}, signinCSS),
    h('div', { class: 'card', role: 'status' }, h('div', { class: 'title' }, title), h('div', { class: 'text' }, text), h('div', { class: 'actions' }, button)));
  document.documentElement.append(host);
  signinCard = host;
});

// ---- start ----

window.addEventListener('DOMContentLoaded', async () => {
  I18N = (await ipcRenderer.invoke('i18n:get', document.documentElement.lang)) || I18N;
  addChrome();
  applyLook(await ipcRenderer.invoke('settings:get'));
  setInterval(placeEntries, 1000);
  setInterval(lyricsTick, 100);
});
