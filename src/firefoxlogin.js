// Google sign-in through a real Firefox. Google refuses sign-in in embedded
// browsers (Electron among them), but not in Firefox: so the app opens one
// with a fresh throwaway profile on the sign-in page, waits for the YouTube
// sign-in cookies to appear in that profile, closes it, copies the YouTube and
// Google cookies into its own session and deletes the profile. Firefox keeps
// cookies unencrypted and not tied to the browser, so nothing is worked
// around: it is the user's own session from a browser Google accepts.
'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const SIGNIN_URL = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=' +
  encodeURIComponent('https://music.youtube.com/');
// With the Google session in place, this signs YouTube in without showing
// anything: Google redirects through YouTube, which sets its own cookies.
const PASSIVE_URL = 'https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=' +
  encodeURIComponent('https://music.youtube.com/');
const WANTED = /(^|\.)(youtube\.com|google\.com)$/;
const LINUX_NAMES = ['firefox', 'firefox-esr', 'librewolf', 'zen-browser', 'zen', 'waterfox', 'floorp'];
const POLL_MS = 1500;
const TIMEOUT_MS = 15 * 60 * 1000;

// A throwaway profile: no welcome pages, no telemetry, no password saving.
const USER_JS = [
  ['browser.shell.checkDefaultBrowser', false],
  ['browser.aboutwelcome.enabled', false],
  ['startup.homepage_welcome_url', ''],
  ['startup.homepage_welcome_url.additional', ''],
  ['browser.startup.homepage_override.mstone', 'ignore'],
  ['datareporting.policy.dataSubmissionEnabled', false],
  ['datareporting.healthreport.uploadEnabled', false],
  ['toolkit.telemetry.reportingpolicy.firstRun', false],
  ['signon.rememberSignons', false],
  ['browser.tabs.warnOnClose', false],
  ['browser.sessionstore.resume_from_crash', false],
  ['zen.welcome-screen.seen', true], // Zen's own onboarding
].map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n') + '\n';

// isSignInURL says whether url starts a Google sign-in (not sign-out etc.).
// YouTube's own sign-in links carry passive=true too, so that says nothing.
function isSignInURL(url) {
  let u;
  try { u = new URL(url); } catch (_) { return false; }
  return u.hostname === 'accounts.google.com' &&
    /^\/(ServiceLogin|signin|v3\/signin|AccountChooser|InteractiveLogin|AddSession)/i.test(u.pathname);
}

// findFirefox returns a Firefox-family browser to sign in with, or null: the
// one bundled with the Windows build first, then an installed one.
function findFirefox({ env = process.env, platform = process.platform, resourcesPath = process.resourcesPath } = {}) {
  if (env.YTMUSIUM_FIREFOX) return env.YTMUSIUM_FIREFOX;
  const candidates = [];
  if (platform === 'win32') {
    if (resourcesPath) candidates.push(path.join(resourcesPath, 'firefox', 'firefox.exe'));
    for (const base of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')]) {
      if (base) candidates.push(path.join(base, 'Mozilla Firefox', 'firefox.exe'));
    }
  } else {
    for (const dir of (env.PATH || '').split(path.delimiter).filter(Boolean)) {
      for (const name of LINUX_NAMES) candidates.push(path.join(dir, name));
    }
  }
  return candidates.find(p => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch (_) { return false; } }) || null;
}

// readCookies reads the YouTube and Google cookies of a Firefox profile from
// a copy of its database (Firefox keeps it open, with a write-ahead log).
async function readCookies(profile) {
  const src = path.join(profile, 'cookies.sqlite');
  if (!fs.existsSync(src)) return [];
  const tmp = await fsp.mkdtemp(path.join(profile, '..', 'cookies-'));
  try {
    for (const f of ['cookies.sqlite', 'cookies.sqlite-wal']) {
      if (fs.existsSync(path.join(profile, f))) await fsp.copyFile(path.join(profile, f), path.join(tmp, f));
    }
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(tmp, 'cookies.sqlite'));
    try {
      return db.prepare('select name, value, host, path, expiry, isSecure, isHttpOnly, sameSite, originAttributes from moz_cookies')
        .all()
        .filter(r => WANTED.test(String(r.host).replace(/^\./, '')));
    } finally {
      db.close();
    }
  } catch (_) {
    return []; // caught mid-write; the next poll reads it
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
}

// usable: the site's own cookies, in a container or not (Zen's workspaces
// use containers); not those partitioned under another site or private ones.
const usable = r => !/partitionKey|privateBrowsingId=[1-9]/.test(r.originAttributes || '');

// Cookies there only once someone is signed in.
const LOGIN_NAMES = new Set(['SAPISID', '__Secure-1PAPISID', '__Secure-3PAPISID', 'SID', '__Secure-1PSID', '__Secure-3PSID', 'LOGIN_INFO']);
const loggedIn = host => rows => rows.some(r => usable(r) && r.host === host && LOGIN_NAMES.has(r.name));

// signedIn: the Google account is signed in. After the password Google may
// land on myaccount.google.com rather than back on YouTube, before YouTube
// has its own cookies; the app gets those itself (PASSIVE_URL).
const signedIn = loggedIn('.google.com');
// youTubeSignedIn: YouTube's own sign-in cookies are there too.
const youTubeSignedIn = loggedIn('.youtube.com');

// summary is what a profile holds, for the log: hosts, containers and cookie
// names, never values.
function summary(rows) {
  const by = new Map();
  for (const r of rows) {
    const key = `${r.host}${r.originAttributes ? ` [${r.originAttributes}]` : ''}`;
    if (!by.has(key)) by.set(key, new Set());
    by.get(key).add(r.name);
  }
  return [...by].map(([k, names]) => `${k}: ${[...names].sort().join(',')}`).sort().join('; ') || 'nothing';
}

const SAME_SITE = { 1: 'lax', 2: 'strict' };

// toElectron turns a Firefox cookie into session.cookies.set() details, or
// null when it has expired.
function toElectron(r, now = Date.now() / 1000) {
  // Firefox has kept expiry in seconds and, lately, in milliseconds.
  const expiry = Number(r.expiry) > 1e11 ? Number(r.expiry) / 1000 : Number(r.expiry);
  if (expiry && expiry < now) return null;
  const host = String(r.host);
  const secure = Boolean(Number(r.isSecure));
  const c = {
    url: `${secure ? 'https' : 'http'}://${host.replace(/^\./, '')}${r.path}`,
    name: r.name, value: r.value, path: r.path, secure,
    httpOnly: Boolean(Number(r.isHttpOnly)),
    sameSite: SAME_SITE[Number(r.sameSite)] || (secure ? 'no_restriction' : 'unspecified'),
  };
  if (host.startsWith('.')) c.domain = host; // host-only cookies take none
  if (expiry) c.expirationDate = expiry;
  return c;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// killTree closes the process we started with all its children, whatever
// launcher script it is: its own process group on Linux, taskkill /T on
// Windows.
function killTree(child) {
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGTERM');
  } catch (_) {
    try { child.kill(); } catch (_) {}
  }
}

// profileInUse says whether some Firefox still has the profile open, whichever
// process that is: on Windows the firefox.exe we start is only a launcher that
// hands over to the real browser and may exit at once. Windows Firefox keeps
// parent.lock open exclusively; elsewhere it leaves a "lock" symlink to
// "<host>:+<pid>". Only asked once our own process has gone, so it never races
// Firefox taking the lock.
function profileInUse(profile, platform = process.platform) {
  if (platform === 'win32') {
    const lock = path.join(profile, 'parent.lock');
    if (!fs.existsSync(lock)) return false;
    try { fs.closeSync(fs.openSync(lock, 'r+')); return false; } catch (e) { return e.code === 'EBUSY' || e.code === 'EPERM'; }
  }
  try {
    const pid = Number(fs.readlinkSync(path.join(profile, 'lock')).split('+').pop());
    if (!pid) return false;
    process.kill(pid, 0);
    return true;
  } catch (_) {
    return false;
  }
}

// closeBrowser closes the sign-in Firefox: the process we started and, if the
// browser left it, whatever runs on our throwaway profile (found by its
// command line on Windows, by the profile lock elsewhere).
function closeBrowser(child, gone, profile) {
  if (!gone) killTree(child);
  if (process.platform === 'win32') {
    const p = profile.replace(/'/g, "''");
    spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='firefox.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${p}') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`],
    { stdio: 'ignore', windowsHide: true });
  } else {
    try { process.kill(Number(fs.readlinkSync(path.join(profile, 'lock')).split('+').pop()), 'SIGTERM'); } catch (_) {}
  }
}

// login runs the whole sign-in. Resolves { signedIn, imported, youtube } once
// Firefox is closed; signal cancels it. done and url are for tests.
async function login({ firefox, dir, session, log = () => {}, signal, headless = false, url = SIGNIN_URL, done = signedIn }) {
  await fsp.mkdir(dir, { recursive: true });
  const profile = await fsp.mkdtemp(path.join(dir, 'firefox-login-'));
  await fsp.writeFile(path.join(profile, 'user.js'), USER_JS);
  const args = ['-profile', profile, '-no-remote', '-new-instance'];
  // Windows: keep the launcher process until the browser exits.
  if (process.platform === 'win32') args.push('-wait-for-browser');
  if (headless) args.push('-headless');
  const child = spawn(firefox, [...args, url], { stdio: 'ignore', detached: process.platform !== 'win32' });
  const exited = new Promise(r => { child.once('exit', r); child.once('error', r); });
  let gone = false;
  exited.then(() => { gone = true; });
  const open = () => !gone || profileInUse(profile);
  // Cancelling closes Firefox at once (also when the app quits).
  if (signal) signal.addEventListener('abort', () => closeBrowser(child, gone, profile), { once: true });
  log(`signin: opened ${path.basename(firefox)}`);
  try {
    const deadline = Date.now() + TIMEOUT_MS;
    let ok = false;
    let seen = '';
    let handedOff = false;
    while (open() && !(signal && signal.aborted) && Date.now() < deadline) {
      if (gone && !handedOff) { handedOff = true; log('signin: Firefox went on in another process'); }
      await sleep(POLL_MS);
      const rows = await readCookies(profile);
      const now = summary(rows);
      if (now !== seen) { seen = now; log(`signin: profile has ${now}`); }
      if (done(rows)) { ok = true; break; }
    }
    if (ok) await sleep(1500); // let the redirects back to YouTube finish
    if (open()) {
      closeBrowser(child, gone, profile);
      for (let i = 0; i < 25 && open(); i++) await sleep(200);
    }
    const rows = await readCookies(profile);
    if (!done(rows)) {
      log('signin: closed without signing in');
      return { signedIn: false, imported: 0, youtube: false };
    }
    let imported = 0;
    // Container cookies first, so a plain one of the same name wins.
    for (const r of rows.filter(usable).sort((a, b) => Boolean(b.originAttributes) - Boolean(a.originAttributes))) {
      const c = toElectron(r);
      if (!c) continue;
      try { await session.cookies.set(c); imported++; } catch (err) { log(`signin: skipped ${r.name}: ${err.message}`); }
    }
    await session.cookies.flushStore();
    const youtube = youTubeSignedIn(rows);
    log(`signin: signed in, ${imported} cookies${youtube ? '' : ', YouTube still to sign in'}`);
    return { signedIn: true, imported, youtube };
  } finally {
    if (open()) closeBrowser(child, gone, profile);
    // Windows may hold the files a moment after Firefox exits.
    for (let i = 0; i < 5; i++) {
      try { await fsp.rm(profile, { recursive: true, force: true }); break; } catch (_) { await sleep(500); }
    }
  }
}

module.exports = { login, profileInUse, findFirefox, isSignInURL, readCookies, signedIn, youTubeSignedIn, usable, summary, toElectron, SIGNIN_URL, PASSIVE_URL, USER_JS };
