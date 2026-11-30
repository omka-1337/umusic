// A Firefox for sign-in, fetched only when no Firefox-family browser is
// installed: Firefox ESR from Mozilla into a temporary folder, checked
// against Mozilla's SHA512SUMS, unpacked (on Windows by its own installer's
// /ExtractDir, which installs nothing; elsewhere with tar), and deleted again
// once the sign-in is over.
'use strict';

const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const PREFIX = 'umusic-firefox-';
const OS = { win32: 'win64', linux: 'linux64' };

// No updates, telemetry or first-run pages: this copy only ever opens
// Google's sign-in page.
const POLICIES = {
  policies: {
    DisableAppUpdate: true,
    DisableTelemetry: true,
    DisableFirefoxStudies: true,
    DisableDefaultBrowserAgent: true,
    DontCheckDefaultBrowser: true,
    OverrideFirstRunPage: '',
    OverridePostUpdatePage: '',
    OfferToSaveLogins: false,
    PasswordManagerEnabled: false,
    UserMessaging: { WhatsNew: false, ExtensionRecommendations: false, FeatureRecommendations: false, SkipOnboarding: true },
  },
};

// release splits a Mozilla download URL into the release and the file's
// path under it, as SHA512SUMS names it.
function release(url) {
  const m = /\/pub\/firefox\/releases\/([^/]+)\/(.+)$/.exec(new URL(url).pathname);
  return m ? { release: m[1], file: decodeURIComponent(m[2]) } : null;
}

// checksum finds file's hash in a SHA512SUMS text ("<hash>  <path>").
function checksum(sums, file) {
  for (const line of sums.split('\n')) {
    const m = /^([0-9a-f]{128})\s+(.+)$/.exec(line.trim());
    if (m && m[2] === file) return m[1];
  }
  return null;
}

// download saves url to dest, hashing as it goes; progress gets 0–100.
async function download(url, dest, progress, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Mozilla answered ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const hash = crypto.createHash('sha512');
  const out = fs.createWriteStream(dest);
  let done = 0;
  let shown = -1;
  try {
    for await (const chunk of res.body) {
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
      done += chunk.length;
      const pct = total ? Math.floor((done / total) * 100) : 0;
      if (pct !== shown) { shown = pct; progress(pct); }
    }
  } finally {
    await new Promise(r => out.end(r));
  }
  return { url: res.url, sha512: hash.digest('hex') };
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'ignore', windowsHide: true });
    p.once('error', reject);
    p.once('exit', code => (code === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} exited with ${code}`))));
  });
}

// findBinary looks for the browser in what an installer or archive unpacked.
function findBinary(dir, name) {
  // (On Linux the archive's folder is itself called "firefox": files only.)
  for (const p of [path.join(dir, 'firefox', name), path.join(dir, 'core', name), path.join(dir, name)]) {
    try { if (fs.statSync(p).isFile()) return p; } catch (_) {}
  }
  return null;
}

// fetchFirefox returns { firefox, cleanup } for a fresh temporary Firefox.
// progress(state, percent) reports 'download' (0–100) and 'unpack'.
async function fetchFirefox({ progress = () => {}, signal, platform = process.platform, lang = 'en-US' } = {}) {
  const osName = OS[platform];
  if (!osName) throw new Error(`no Firefox download for ${platform}`);
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), PREFIX));
  const cleanup = async () => {
    // Windows may hold the files a moment after Firefox exits.
    for (let i = 0; i < 6; i++) {
      try { await fsp.rm(dir, { recursive: true, force: true }); return; } catch (_) { await new Promise(r => setTimeout(r, 500)); }
    }
  };
  try {
    const file = path.join(dir, platform === 'win32' ? 'setup.exe' : 'firefox.tar.xz');
    const got = await download(`https://download.mozilla.org/?product=firefox-esr-latest-ssl&os=${osName}&lang=${lang}`,
      file, pct => progress('download', pct), signal);
    const rel = release(got.url);
    if (!rel) throw new Error(`unexpected download URL ${got.url}`);
    const sums = await (await fetch(`https://archive.mozilla.org/pub/firefox/releases/${rel.release}/SHA512SUMS`, { signal })).text();
    const want = checksum(sums, rel.file);
    if (!want) throw new Error(`${rel.file} is not in Firefox ${rel.release}'s SHA512SUMS`);
    if (want !== got.sha512) throw new Error(`checksum mismatch for Firefox ${rel.release}`);

    progress('unpack', 100);
    const out = path.join(dir, 'app');
    await fsp.mkdir(out);
    let firefox;
    if (platform === 'win32') {
      await run(file, [`/ExtractDir=${out}`]);
      firefox = findBinary(out, 'firefox.exe');
    } else {
      await run('tar', ['-xJf', file, '-C', out]);
      firefox = findBinary(out, 'firefox');
    }
    await fsp.rm(file, { force: true });
    if (!firefox) throw new Error('no Firefox in what Mozilla sent');
    const distribution = path.join(path.dirname(firefox), 'distribution');
    await fsp.mkdir(distribution, { recursive: true });
    await fsp.writeFile(path.join(distribution, 'policies.json'), JSON.stringify(POLICIES, null, 2));
    return { firefox, cleanup };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

// sweep removes temporary Firefoxes left behind (the app quit mid-sign-in).
async function sweep(maxAgeMs = 60 * 60 * 1000) {
  const tmp = os.tmpdir();
  let names = [];
  try { names = await fsp.readdir(tmp); } catch (_) { return; }
  for (const name of names.filter(n => n.startsWith(PREFIX))) {
    const p = path.join(tmp, name);
    try {
      if (Date.now() - (await fsp.stat(p)).mtimeMs > maxAgeMs) await fsp.rm(p, { recursive: true, force: true });
    } catch (_) {}
  }
}

module.exports = { fetchFirefox, sweep, release, checksum, POLICIES };
