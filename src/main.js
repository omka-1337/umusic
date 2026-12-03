// UMusic: YouTube Music in a frameless, translucent window with rounded
// corners, Discord Rich Presence and optional ad blocking.
//
// The window (BaseWindow) is transparent and has no content of its own; the
// page lives in a WebContentsView whose corners Electron rounds, so nothing
// in the page has to be clipped. YouTube Music's nav bar is the title bar.
'use strict';

const { app, BaseWindow, WebContentsView, ipcMain, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const updater = require('./updater');

const { Discord, DiscordSwitch } = require('./discord');
const { Presence, activity, describe } = require('./presence');
const { Settings } = require('./settings');
const { Adblock } = require('./adblock');
const { blurHint } = require('./desktop');
const { Lyrics } = require('./lyrics');
const { AppTray } = require('./tray');
const firefoxLogin = require('./firefoxlogin');
const changelog = require('./changelog');
const { fetchFirefox, sweep: sweepFirefox } = require('./firefoxfetch');
const i18n = require('./i18n');
const language = require('./language');

const HOME = 'https://music.youtube.com/';
const RADIUS = 12;
const ICON = path.join(__dirname, '..', 'assets', 'youtube-music.png');
const PAGE_JS = fs.readFileSync(path.join(__dirname, 'ytm', 'page.js'), 'utf8');
const STYLE = fs.readFileSync(path.join(__dirname, 'ytm', 'style.css'), 'utf8');
const RELANG_JS = fs.readFileSync(path.join(__dirname, 'ytm', 'relang.js'), 'utf8');
const MAIN_WORLD_JS = fs.readFileSync(path.join(__dirname, 'ytm', 'mainworld.js'), 'utf8');
const CHANGELOG = path.join(__dirname, '..', 'CHANGELOG.md');
// UMUSIC_TEST=1: DevTools protocol on a local port and no Discord, for
// automated checks.
const TEST = process.env.UMUSIC_TEST === '1';

app.setName('umusic'); // data in ~/.config/umusic
if (process.env.UMUSIC_DATA) app.setPath('userData', process.env.UMUSIC_DATA);
// The app was called Ytmusium: its data (sign-in, settings) moves over once.
{
  const dir = app.getPath('userData');
  const old = path.join(app.getPath('appData'), 'ytmusium');
  if (!process.env.UMUSIC_DATA && !fs.existsSync(dir) && fs.existsSync(old)) {
    try {
      fs.renameSync(old, dir);
      if (fs.existsSync(path.join(dir, 'ytmusium.log'))) fs.renameSync(path.join(dir, 'ytmusium.log'), path.join(dir, 'umusic.log'));
    } catch (_) {}
  }
}
// Velopack's install and update hooks, before anything else starts (on one,
// it does its work and exits). With updates turned off, an update downloaded
// earlier is not applied either.
// Restarted by Velopack after an update: "What's new" shows (whatsNew).
let justUpdated = false;
updater.hooks({ autoApply: new Settings(app.getPath('userData')).get().autoUpdate, onRestarted: () => { justUpdated = true; } });
// The window class (X11) / app id (Wayland) that ties the window to its menu
// entry, so the taskbar shows the right icon.
if (process.platform === 'linux') {
  app.setDesktopName('umusic.desktop'); // Linux-only API
  app.commandLine.appendSwitch('class', 'umusic');
}
// Windows ties the taskbar button to the installer's shortcut by this id
// (electron-builder's appId).
if (process.platform === 'win32') app.setAppUserModelId('io.github.ytmusium');
// Google refuses sign-in from browsers that call themselves Electron.
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|umusic)\/\S+/gi, '');
if (TEST) app.commandLine.appendSwitch('remote-debugging-port', process.env.UMUSIC_DEBUG_PORT || '9555');

const logFile = path.join(app.getPath('userData'), 'umusic.log');
function log(msg) {
  const line = `${new Date().toISOString()} ${msg}\n`;
  fs.appendFile(logFile, line, () => {});
  if (TEST) process.stdout.write(line);
}

// Pages the window may show (YouTube and Google sign-in); everything else
// opens in the default browser.
function allowedHost(url) {
  let u;
  try { u = new URL(url); } catch (_) { return false; }
  const h = u.hostname;
  return u.protocol === 'https:' && ['youtube.com', 'google.com'].some(d => h === d || h.endsWith('.' + d));
}

function isYTMusic(url) {
  try { return new URL(url).hostname === 'music.youtube.com'; } catch (_) { return false; }
}

let win = null;
let view = null;
let tray = null;
// Closing the window only hides it; true once the app really quits (the
// tray's Quit, logging out), when it may close.
let quitting = false;
let settings = null; // set when the app is ready
// The language YouTube Music shows, as its page reports it.
let pageLang = '';

// uiLang is the language of the app's own words: the chosen one, or with
// 'auto' YouTube Music's (English when the app doesn't speak it).
function uiLang() {
  const chosen = settings ? settings.get().language : 'auto';
  return chosen !== 'auto' ? chosen : i18n.pick(pageLang);
}
const tr = (key, vars) => i18n.t(uiLang(), key, vars);

// Acrylic (Windows) only while the window is see-through and blurred.
const acrylic = () => { const s = settings.get(); return s.transparent && s.blur; };

function createWindow(adblock) {
  win = new BaseWindow({
    width: 1280, height: 820, minWidth: 480, minHeight: 360,
    frame: false, transparent: true, backgroundColor: '#00000000',
    // Windows 11 (22H2 and later) blurs what is behind the window itself;
    // older Windows and Linux ignore this (on Linux blur is the compositor's).
    backgroundMaterial: acrylic() ? 'acrylic' : 'none',
    title: 'YouTube Music', icon: ICON,
    // UMUSIC_HIDDEN=1: never shown, so checks run without taking the screen.
    show: process.env.UMUSIC_HIDDEN !== '1',
  });
  const ses = session.fromPartition('persist:ytmusic');
  ses.setUserAgent(app.userAgentFallback);
  ses.setPermissionRequestHandler((_wc, permission, done) => done(permission === 'fullscreen'));

  view = new WebContentsView({
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, 'ytm', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false, // keep presence going while minimised
      // UMUSIC_OFFSCREEN=1 (tests): drawn off screen, so a hidden window can
      // still be clicked and photographed.
      offscreen: TEST && process.env.UMUSIC_OFFSCREEN === '1',
    },
  });
  view.setBackgroundColor('#00000000');
  win.contentView.addChildView(view);

  const layout = () => {
    const { width, height } = win.getContentBounds();
    view.setBounds({ x: 0, y: 0, width, height });
  };
  const round = () => {
    const full = win.isMaximized() || win.isFullScreen();
    view.setBorderRadius(full ? 0 : RADIUS);
    view.webContents.send('window:maximised', full);
  };
  win.on('resize', layout);
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, round);
  layout();
  round();

  const wc = view.webContents;
  // The styles come from the preload, before the page draws (boot:get).
  wc.on('dom-ready', round);
  wc.on('page-title-updated', (_e, title) => win.setTitle(title || 'YouTube Music'));
  wc.setWindowOpenHandler(({ url }) => {
    if (firefoxLogin.isSignInURL(url)) signIn();
    else if (isYTMusic(url)) wc.loadURL(url);
    else shell.openExternal(url);
    return { action: 'deny' };
  });
  // Google refuses sign-in here; it happens in Firefox instead.
  const toFirefox = (e, url) => {
    if (!firefoxLogin.isSignInURL(url)) return false;
    e.preventDefault();
    if (Date.now() - passiveAt < 30000) {
      // The passive sign-in after Firefox fell back to the sign-in form:
      // don't go round again.
      passiveAt = 0;
      log('signin: Google did not pass the session on to YouTube');
      tellSignIn('error', tr('signin.notPassed'));
      wc.loadURL(HOME);
    } else {
      signIn();
    }
    return true;
  };
  // Only the page itself: YouTube talks to accounts.google.com in hidden frames.
  wc.on('will-redirect', (e, url, _inPlace, isMainFrame) => { if (isMainFrame) toFirefox(e, url); });
  wc.on('will-navigate', (e, url) => {
    if (toFirefox(e, url)) return;
    if (!allowedHost(url)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });

  if (settings.get().adblock) {
    adblock.set(ses, true).catch(err => log(`adblock: ${err.message}`));
  }
  // Google's consent page writes a PREF of its own, language included: when
  // YouTube Music then shows another language than the chosen one, set it
  // again (after the reload it matches, so this happens once).
  wc.on('did-navigate', (_e, url) => {
    if (!isYTMusic(url) || settings.get().language === 'auto') return;
    language.sync(settings, ses).then(changed => { if (changed) wc.reload(); }, err => log(`language: ${err.message}`));
  });
  // YouTube Music's language follows the setting before the page loads.
  language.sync(settings, ses).catch(err => log(`language: ${err.message}`)).finally(() => wc.loadURL(HOME));
  // Closing hides the window to the tray; the music plays on.
  win.on('close', e => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
  });
  for (const ev of ['show', 'hide']) win.on(ev, () => { if (tray) tray.update({ visible: win.isVisible() }); });
  win.on('closed', () => { win = null; view = null; app.quit(); });
}

// showWindow brings the window back from the tray (or from minimised).
function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
function toggleWindow() {
  if (win && win.isVisible() && !win.isMinimized()) win.hide();
  else showWindow();
}

// player runs a command on YouTube Music's player (from the tray).
const PLAYER = {
  playPause: 'p.getPlayerState() === 1 ? p.pauseVideo() : p.playVideo()',
  next: 'p.nextVideo()',
  previous: 'p.previousVideo()',
};
function player(cmd) {
  if (!view) return;
  view.webContents.executeJavaScript(`(p => { if (p) { ${PLAYER[cmd]}; } })(document.getElementById('movie_player'))`).catch(() => {});
}

// Window controls and settings come only from the YouTube Music view; the
// controls also from the pages it passes through (consent, sign-in).
function fromView(e) { return view && e.sender === view.webContents; }
function fromYTMusic(e) { return fromView(e) && isYTMusic(e.senderFrame ? e.senderFrame.url : e.sender.getURL()); }

// Sign-in through Firefox (src/firefoxlogin.js); one at a time. The page
// shows its progress (signin:state) and can cancel it.
let signingIn = null;
let passiveAt = 0; // when the passive sign-in after Firefox started
function tellSignIn(state, message = '') { if (view) view.webContents.send('signin:state', { state, message }); }

// switchLanguage turns the open page to the language PREF holds without a
// reload, then the app's own words (the page's, the tray's) follow. False
// when it could not: the page is not YouTube Music, or YouTube Music is no
// longer built the way relang.js expects.
// whatsNew is what the "What's new" window shows on this start, taken from
// CHANGELOG.md: the versions after the last one seen, up to this one. Shown
// after an update (Velopack restarted the app, or the version moved on
// since the last start), not on a first install. UMUSIC_CHANGELOG=1 shows
// this version's entry anyway, for a look at it.
let whatsNew = null;
function prepareWhatsNew() {
  const current = app.getVersion();
  const seen = settings.get().seenVersion;
  const forced = process.env.UMUSIC_CHANGELOG === '1';
  if (seen !== current) settings.update({ seenVersion: current });
  const moved = seen && changelog.compare(current, seen) > 0;
  if (!forced && !justUpdated && !moved) return;
  try {
    const entries = changelog.between(changelog.parse(fs.readFileSync(CHANGELOG, 'utf8')), forced ? null : seen, current);
    if (entries.length) whatsNew = entries;
  } catch (err) {
    log(`changelog: ${err.message}`);
  }
}

async function switchLanguage() {
  const wc = view.webContents;
  if (!isYTMusic(wc.getURL())) return false;
  try {
    const res = await wc.executeJavaScript(RELANG_JS);
    pageLang = res.hl;
    log(`language: switched in place to ${res.hl} (${res.replaced} texts)`);
  } catch (err) {
    log(`language: no switch in place (${err.message}), reloading`);
    return false;
  }
  wc.send('i18n:changed');
  if (tray) tray.update({});
  return true;
}

async function signIn() {
  if (signingIn) return;
  const tell = tellSignIn;
  const abort = new AbortController();
  signingIn = abort;
  let firefox = firefoxLogin.findFirefox();
  let cleanup = null;
  try {
    if (!firefox) {
      // No Firefox-family browser here: fetch one for this sign-in only.
      tell('preparing', tr('signin.downloading', { percent: 0 }));
      ({ firefox, cleanup } = await fetchFirefox({
        signal: abort.signal,
        progress: (step, percent) => tell('preparing', step === 'download' ? tr('signin.downloading', { percent }) : tr('signin.unpacking')),
      }));
      log('signin: fetched a temporary Firefox');
    }
    if (abort.signal.aborted) return tell('cancelled');
    tell('waiting');
    const res = await firefoxLogin.login({ firefox, dir: app.getPath('userData'), session: view.webContents.session, log, signal: abort.signal });
    if (!res.signedIn) return tell('cancelled');
    tell('done');
    // With only the Google session, a passive sign-in lets YouTube set its
    // own (loadURL raises no will-navigate, so it is not taken for a new
    // sign-in; a redirect back to the form is caught in toFirefox).
    if (res.youtube) return view.webContents.loadURL(HOME);
    passiveAt = Date.now();
    view.webContents.loadURL(firefoxLogin.PASSIVE_URL);
  } catch (err) {
    if (abort.signal.aborted) return tell('cancelled');
    log(`signin: ${err.message}`);
    tell('error', tr('signin.failed', { error: err.message }));
  } finally {
    signingIn = null;
    // The temporary Firefox goes as soon as it has done its job.
    if (cleanup) cleanup().then(() => log('signin: temporary Firefox removed'));
  }
}

function wireIPC(adblock, lyrics, discord) {
  ipcMain.on('window:minimise', e => { if (fromView(e)) win.minimize(); });
  ipcMain.on('window:toggle-maximise', e => {
    if (!fromView(e)) return;
    if (win.isMaximized()) win.unmaximize(); else win.maximize();
  });
  ipcMain.on('window:close', e => { if (fromView(e)) win.close(); });
  ipcMain.on('page:reload', e => { if (fromYTMusic(e)) view.webContents.reload(); });
  ipcMain.on('signin:cancel', e => { if (fromView(e) && signingIn) signingIn.abort(); });

  ipcMain.handle('app:version', e => (fromView(e) ? app.getVersion() : null));
  // Asked synchronously by the preload as each page starts, so the app's look
  // is there from the page's first paint, not after YouTube Music's scripts.
  ipcMain.on('boot:get', e => { e.returnValue = fromView(e) ? { css: STYLE, look: settings.get(), mainWorld: MAIN_WORLD_JS } : null; });
  ipcMain.handle('settings:get', e => (fromView(e) ? settings.get() : null));
  // Asked once by the page as it starts: the entries to show, then nothing.
  ipcMain.handle('changelog:get', e => {
    if (!fromView(e) || !whatsNew) return null;
    const entries = whatsNew;
    whatsNew = null;
    return { version: app.getVersion(), entries };
  });
  ipcMain.handle('blur:hint', e => (fromView(e) ? blurHint(process.env, process.platform, uiLang()) : null));
  // The preload's words, in the language of the page it is on.
  ipcMain.handle('i18n:get', (e, tag) => {
    if (!fromView(e)) return null;
    if (typeof tag === 'string' && tag) pageLang = tag;
    const lang = uiLang();
    return { lang, strings: i18n.STRINGS[lang], langs: i18n.LANGS, names: i18n.NAMES };
  });
  // Synced lyrics for the video the page shows; null until the player
  // reports that video (the page asks again).
  ipcMain.handle('lyrics:get', async (e, id) => {
    if (!fromYTMusic(e)) return null;
    if (!settings.get().syncedLyrics) return { disabled: true };
    if (!current || current.id !== id) return null;
    return (await lyrics.get(current)) || { none: true };
  });
  ipcMain.on('player:seek', (e, t) => {
    if (!fromYTMusic(e) || !Number.isFinite(t) || t < 0) return;
    view.webContents.executeJavaScript(`(p => p && p.seekTo(${Number(t)}, true))(document.getElementById('movie_player'))`).catch(() => {});
  });
  ipcMain.handle('settings:set', async (e, patch) => {
    if (!fromYTMusic(e) || !patch || typeof patch !== 'object') return { error: tr('forbidden') };
    // Only what the panel shows; ytmLangBefore is the app's own.
    const allowed = ['adblock', 'transparent', 'transparency', 'blur', 'syncedLyrics', 'discord', 'language', 'autoUpdate'];
    const before = settings.get();
    const next = settings.update(Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k))));
    if (process.platform === 'win32' && (next.transparent !== before.transparent || next.blur !== before.blur)) {
      win.setBackgroundMaterial(acrylic() ? 'acrylic' : 'none');
    }
    if (next.language !== before.language) {
      // A new language: YouTube Music's PREF follows, and the open page
      // switches to it in place (src/ytm/relang.js), the music playing on;
      // where that fails, the page reloads.
      try { await language.sync(settings, view.webContents.session); } catch (err) { log(`language: ${err.message}`); }
      log(`language: ${next.language}`);
      if (!(await switchLanguage())) view.webContents.reload();
    }
    if (next.discord !== before.discord) {
      discord.enable(next.discord);
      log(`discord: ${next.discord ? 'on' : 'off'}`);
    }
    if (next.adblock !== before.adblock) {
      try {
        await adblock.set(view.webContents.session, next.adblock);
        log(`adblock: ${next.adblock ? 'on' : 'off'}`);
      } catch (err) {
        settings.update({ adblock: before.adblock });
        log(`adblock: ${err.message}`);
        return { error: tr('adblock.failed', { error: err.message }) };
      }
    }
    return next;
  });
}

// The song the player has last (title, artist, length), playing or not.
let current = null;

// Polls the player once a second and keeps Discord in step.
function followPlayer(discord) {
  const presence = new Presence();
  const apply = report => {
    const changed = presence.update(report);
    if (changed === undefined) return;
    log(`presence: ${describe(changed)}`);
    discord.set(activity(changed));
  };
  setInterval(async () => {
    if (!view || view.webContents.isDestroyed()) return;
    if (!isYTMusic(view.webContents.getURL())) return apply(null);
    let res;
    try { res = await view.webContents.executeJavaScript(PAGE_JS, true); } catch (_) { return; }
    if (res && res.meta && res.meta.sure) current = res.meta;
    if (res && !res.skip) {
      apply(res.track || null);
      const t = res.track;
      if (tray) tray.update({ track: t ? { title: t.title, artist: t.artist } : null, playing: Boolean(t && t.playing) });
    }
  }, 1000);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Starting the app again (say from the menu while it sits in the tray)
  // shows the running one.
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  // The update window closes before the main one opens: that must not quit
  // the app (Electron's default once no window is left). Quitting is the
  // tray's Quit.
  app.on('window-all-closed', () => {});
  app.whenReady().then(async () => {
    const dir = app.getPath('userData');
    settings = new Settings(dir);
    prepareWhatsNew();
    // Updates before anything else opens (installed builds only). The page's
    // language is not known yet: the setting's, else the system's.
    const um = TEST || !settings.get().autoUpdate ? null : updater.manager(log);
    if (um) {
      const lang = settings.get().language !== 'auto' ? settings.get().language : i18n.pick(app.getLocale());
      const result = await updater.run({ um, log, icon: ICON, tr: (key, vars) => i18n.t(lang, key, vars) });
      if (result === 'restarting') { quitting = true; app.quit(); return; }
    }
    const adblock = new Adblock({ dir, log, debug: TEST });
    // Tests leave the real Discord alone unless asked to show a status.
    const client = TEST && process.env.UMUSIC_DISCORD !== '1' ? { set() {}, close() {} } : new Discord({ log });
    // The status goes out only while the setting allows it.
    const discord = new DiscordSwitch(client, settings.get().discord);
    app.on('will-quit', () => {
      client.close();
      if (signingIn) signingIn.abort(); // closes the sign-in Firefox too
      if (tray) tray.destroy();
    });
    wireIPC(adblock, new Lyrics({ log }), discord);
    sweepFirefox(); // temporary Firefoxes left by a sign-in the app quit during
    createWindow(adblock);
    // No tray in tests unless asked: they would put icons in the user's tray.
    if (!TEST || process.env.UMUSIC_TRAY === '1') {
      tray = new AppTray({
        icon: ICON,
        tr,
        act: {
          toggle: toggleWindow,
          playPause: () => player('playPause'),
          next: () => player('next'),
          previous: () => player('previous'),
          quit: () => app.quit(),
        },
      });
    }
    followPlayer(discord);
    log('started');
  });
}
