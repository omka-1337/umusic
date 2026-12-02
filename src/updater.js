// Updates through Velopack, which installs the app (Windows) or packs it as
// a self-updating AppImage (Linux), from the GitHub releases' packages, deltas
// included. Before the main window, a small window says "checking for
// updates", and with one shows the download, applies it and restarts; with
// none, no network or any error the app just starts. Only an app installed by
// Velopack updates; `npm start` and tests skip it all.
'use strict';

const { BrowserWindow } = require('electron');

const REPO = 'https://github.com/omka-1337/umusic';
const CHECK_TIMEOUT_MS = 8000;

// velopack is required lazily: its native module loads only where used.
const velopack = () => require('velopack');

// hooks runs Velopack's install/update hooks; call first thing in main.js
// (on an install or uninstall hook it does its work and exits). autoApply:
// whether an update downloaded earlier is applied on start (Velopack's
// default) or left alone, when the user turned updates off.
function hooks({ autoApply = true, onFirstRun = () => {}, onRestarted = () => {} } = {}) {
  try {
    velopack().VelopackApp.build().setAutoApplyOnStartup(autoApply).onFirstRun(onFirstRun).onRestarted(onRestarted).run();
  } catch (_) {
    // Not packed by Velopack (development): nothing to hook.
  }
}

// manager is the update manager, or null when the app was not installed by
// Velopack.
function manager(log = () => {}) {
  try {
    const { UpdateManager, GithubSource } = velopack();
    return new UpdateManager(new GithubSource(REPO, undefined, false));
  } catch (err) {
    log(`update: not installed by Velopack (${err.message})`);
    return null;
  }
}

const SPLASH_HTML = `<!doctype html><meta charset="utf-8"><style>
  html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; }
  body { font: 14px/20px Roboto, "Segoe UI", Noto, sans-serif; color: #fff; -webkit-app-region: drag; user-select: none; }
  .card { box-sizing: border-box; height: 100%; padding: 22px 24px; border-radius: 12px;
    background: #181818; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.12); display: flex; flex-direction: column; justify-content: center; gap: 14px; }
  .name { font: 700 20px/24px "YouTube Sans", Roboto, sans-serif; }
  .bar { height: 4px; border-radius: 2px; background: rgba(255,255,255,0.15); overflow: hidden; }
  .fill { height: 100%; width: 0; background: #3ea6ff; transition: width 0.2s; }
  .bar.busy .fill { width: 30%; animation: busy 1.2s ease-in-out infinite; }
  @keyframes busy { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
  #text { color: #aaa; }
</style><div class="card"><div class="name">UMusic</div><div id="text"></div><div class="bar busy"><div class="fill"></div></div></div>
<script>
  window.show = (text, percent) => {
    document.getElementById('text').textContent = text;
    const bar = document.querySelector('.bar');
    bar.classList.toggle('busy', percent == null);
    document.querySelector('.fill').style.width = percent == null ? '' : percent + '%';
  };
</script>`;

function splash(icon) {
  const win = new BrowserWindow({
    width: 380, height: 140, frame: false, transparent: true, resizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: false, show: false, center: true, title: 'UMusic', icon,
    backgroundColor: '#00000000', webPreferences: { sandbox: true, contextIsolation: true },
  });
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(SPLASH_HTML)}`);
  const ready = new Promise(r => win.webContents.once('did-finish-load', r));
  const show = async (text, percent = null) => {
    await ready;
    if (win.isDestroyed()) return;
    win.webContents.executeJavaScript(`show(${JSON.stringify(text)}, ${percent == null ? 'null' : Number(percent)})`).catch(() => {});
    if (!win.isVisible()) win.show();
  };
  return { show, close: () => { if (!win.isDestroyed()) win.close(); } };
}

const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timed out')), ms))]);

// run checks for an update before the app opens. Resolves 'restarting' when
// an update is being applied (the app is to quit), else 'none'.
async function run({ um, tr, log = () => {}, icon }) {
  const s = splash(icon);
  try {
    s.show(tr('update.checking'));
    const info = await timeout(um.checkForUpdatesAsync(), CHECK_TIMEOUT_MS);
    if (!info) { log('update: up to date'); return 'none'; }
    const version = info.TargetFullRelease.Version;
    log(`update: ${um.getCurrentVersion()} → ${version}`);
    s.show(tr('update.downloading', { version, percent: 0 }), 0);
    await um.downloadUpdateAsync(info, percent => s.show(tr('update.downloading', { version, percent }), percent));
    s.show(tr('update.applying'));
    // Velopack's updater waits for this process to exit, applies the update
    // and starts the new version.
    um.waitExitThenApplyUpdate(info, false, true, []);
    return 'restarting';
  } catch (err) {
    log(`update: ${err.message}`);
    return 'none';
  } finally {
    s.close();
  }
}

module.exports = { hooks, manager, run, REPO };
