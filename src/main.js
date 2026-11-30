// Ytmusium: YouTube Music in a frameless, translucent window with rounded
// corners, Discord Rich Presence and optional ad blocking.
//
// The window (BaseWindow) is transparent and has no content of its own; the
// page lives in a WebContentsView whose corners Electron rounds, so nothing
// in the page has to be clipped. YouTube Music's nav bar is the title bar.
'use strict';

const { app, BaseWindow, WebContentsView, ipcMain, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const { Discord, DiscordSwitch } = require('./discord');
const { Presence, activity, describe } = require('./presence');
const { Settings } = require('./settings');
const { Adblock } = require('./adblock');
const { blurHint } = require('./desktop');
const { Lyrics } = require('./lyrics');
const firefoxLogin = require('./firefoxlogin');

const HOME = 'https://music.youtube.com/';
const RADIUS = 12;
const ICON = path.join(__dirname, '..', 'assets', 'youtube-music.png');
const PAGE_JS = fs.readFileSync(path.join(__dirname, 'ytm', 'page.js'), 'utf8');
const STYLE = fs.readFileSync(path.join(__dirname, 'ytm', 'style.css'), 'utf8');
// YTMUSIUM_TEST=1: DevTools protocol on a local port and no Discord, for
// automated checks.
const TEST = process.env.YTMUSIUM_TEST === '1';

app.setName('ytmusium'); // data in ~/.config/ytmusium
if (process.env.YTMUSIUM_DATA) app.setPath('userData', process.env.YTMUSIUM_DATA);
// The window class (X11) / app id (Wayland) that ties the window to its menu
// entry, so the taskbar shows the right icon.
if (process.platform === 'linux') {
  app.setDesktopName('ytmusium-electron.desktop'); // Linux-only API
  app.commandLine.appendSwitch('class', 'ytmusium-electron');
}
// Windows ties the taskbar button to the installer's shortcut by this id
// (electron-builder's appId).
if (process.platform === 'win32') app.setAppUserModelId('io.github.ytmusium');
// Google refuses sign-in from browsers that call themselves Electron.
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|ytmusium)\/\S+/g, '');
if (TEST) app.commandLine.appendSwitch('remote-debugging-port', process.env.YTMUSIUM_DEBUG_PORT || '9555');

const logFile = path.join(app.getPath('userData'), 'ytmusium.log');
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

function createWindow(settings, adblock) {
  win = new BaseWindow({
    width: 1280, height: 820, minWidth: 480, minHeight: 360,
    frame: false, transparent: true, backgroundColor: '#00000000',
    // Windows 11 (22H2 and later) blurs what is behind the window itself;
    // older Windows and Linux ignore this (on Linux blur is the compositor's).
    backgroundMaterial: 'acrylic',
    title: 'YouTube Music', icon: ICON,
    // YTMUSIUM_HIDDEN=1: never shown, so checks run without taking the screen.
    show: process.env.YTMUSIUM_HIDDEN !== '1',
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
  wc.on('dom-ready', () => { wc.insertCSS(STYLE); round(); });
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
      tellSignIn('error', 'Google не передав вхід у YouTube. Спробуйте увійти ще раз.');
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
  wc.loadURL(HOME);
  win.on('closed', () => { win = null; view = null; app.quit(); });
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
function signIn() {
  if (signingIn) return;
  const tell = tellSignIn;
  const firefox = firefoxLogin.findFirefox();
  if (!firefox) {
    tell('error', process.platform === 'win32'
      ? 'Не знайдено Firefox, через який іде вхід. Перевстановіть програму.'
      : 'Для входу потрібен Firefox або браузер на його основі (LibreWolf, Zen, Waterfox). Встановіть один із них.');
    return;
  }
  const abort = new AbortController();
  signingIn = abort;
  tell('waiting');
  firefoxLogin.login({ firefox, dir: app.getPath('userData'), session: view.webContents.session, log, signal: abort.signal })
    .then(res => {
      if (!res.signedIn) return tell('cancelled');
      tell('done');
      // With only the Google session, a passive sign-in lets YouTube set its
      // own (loadURL raises no will-navigate, so it is not taken for a new
      // sign-in; a redirect back to the form is caught in toFirefox).
      if (res.youtube) return view.webContents.loadURL(HOME);
      passiveAt = Date.now();
      view.webContents.loadURL(firefoxLogin.PASSIVE_URL);
    }, err => {
      log(`signin: ${err.message}`);
      tell('error', `Не вдалося увійти: ${err.message}`);
    })
    .finally(() => { signingIn = null; });
}

function wireIPC(settings, adblock, lyrics, discord) {
  ipcMain.on('window:minimise', e => { if (fromView(e)) win.minimize(); });
  ipcMain.on('window:toggle-maximise', e => {
    if (!fromView(e)) return;
    if (win.isMaximized()) win.unmaximize(); else win.maximize();
  });
  ipcMain.on('window:close', e => { if (fromView(e)) win.close(); });
  ipcMain.on('page:reload', e => { if (fromYTMusic(e)) view.webContents.reload(); });
  ipcMain.on('signin:cancel', e => { if (fromView(e) && signingIn) signingIn.abort(); });

  ipcMain.handle('settings:get', e => (fromView(e) ? settings.get() : null));
  ipcMain.handle('blur:hint', e => (fromView(e) ? blurHint() : null));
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
    if (!fromYTMusic(e) || !patch || typeof patch !== 'object') return { error: 'недозволений запит' };
    const before = settings.get();
    const next = settings.update(patch);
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
        return { error: `Не вдалося завантажити фільтри: ${err.message}` };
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
    if (res && !res.skip) apply(res.track || null);
  }, 1000);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  app.whenReady().then(() => {
    const dir = app.getPath('userData');
    const settings = new Settings(dir);
    const adblock = new Adblock({ dir, log, debug: TEST });
    // Tests leave the real Discord alone unless asked to show a status.
    const client = TEST && process.env.YTMUSIUM_DISCORD !== '1' ? { set() {}, close() {} } : new Discord({ log });
    // The status goes out only while the setting allows it.
    const discord = new DiscordSwitch(client, settings.get().discord);
    app.on('will-quit', () => {
      client.close();
      if (signingIn) signingIn.abort(); // closes the sign-in Firefox too
    });
    wireIPC(settings, adblock, new Lyrics({ log }), discord);
    createWindow(settings, adblock);
    followPlayer(discord);
    log('started');
  });
}
