#!/usr/bin/env node
// Fetches Firefox ESR for Windows into vendor/firefox-win for the Windows
// build, which signs in to Google through it (src/firefoxlogin.js). Run by
// `npm run dist:win`; skips the download when it is there (--force refetches).
//
// The installer is checked against Mozilla's SHA512SUMS for the release and
// unpacked with 7-Zip (it is a 7z self-extractor); its core/ folder is the
// browser. policies.json turns off updates, telemetry and first-run pages:
// this copy only ever opens Google's sign-in page.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'vendor', 'firefox-win');
const LANG = process.env.FIREFOX_LANG || 'en-US';
const URL_LATEST = `https://download.mozilla.org/?product=firefox-esr-latest-ssl&os=win64&lang=${LANG}`;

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

function version(dir) {
  try { return /^Version=(.+)$/m.exec(fs.readFileSync(path.join(dir, 'application.ini'), 'utf8'))[1]; } catch (_) { return null; }
}

function sevenZip() {
  const where = ['7z', '7za', '7zz'];
  // Windows (the CI runner included) has it installed, maybe not on PATH.
  if (process.platform === 'win32') where.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', '7-Zip', '7z.exe'));
  for (const cmd of where) {
    try { execFileSync(cmd, ['i'], { stdio: 'ignore' }); return cmd; } catch (_) {}
  }
  throw new Error('7-Zip (7z) is needed to unpack the Firefox installer');
}

async function main() {
  if (fs.existsSync(path.join(out, 'firefox.exe')) && !process.argv.includes('--force')) {
    console.log(`Firefox ${version(out)} already in ${path.relative(root, out)}`);
    return;
  }
  const res = await fetch(URL_LATEST);
  if (!res.ok) throw new Error(`Mozilla answered ${res.status}`);
  const setup = Buffer.from(await res.arrayBuffer());
  // e.g. .../pub/firefox/releases/140.5.0esr/win64/en-US/Firefox%20Setup%20140.5.0esr.exe
  const m = /\/pub\/firefox\/releases\/([^/]+)\/(win64\/[^/]+\/[^/]+\.exe)$/.exec(new URL(res.url).pathname);
  if (!m) throw new Error(`unexpected download URL ${res.url}`);
  const [, release, file] = m;
  const sums = await (await fetch(`https://archive.mozilla.org/pub/firefox/releases/${release}/SHA512SUMS`)).text();
  // "<sha512>  <path>", where the path has spaces ("Firefox Setup ….exe")
  const want = sums.split('\n').map(l => /^([0-9a-f]{128})\s+(.+)$/.exec(l.trim())).find(x => x && x[2] === decodeURIComponent(file));
  const got = crypto.createHash('sha512').update(setup).digest('hex');
  if (!want) throw new Error(`Firefox ${release}: ${file} not in SHA512SUMS`);
  if (want[1] !== got) throw new Error(`checksum mismatch for Firefox ${release}`);

  const tmp = fs.mkdtempSync(path.join(root, 'vendor', '.firefox-'));
  try {
    fs.writeFileSync(path.join(tmp, 'setup.exe'), setup);
    execFileSync(sevenZip(), ['x', path.join(tmp, 'setup.exe'), `-o${path.join(tmp, 'x')}`, '-y'], { stdio: 'ignore' });
    const core = path.join(tmp, 'x', 'core');
    if (!fs.existsSync(path.join(core, 'firefox.exe'))) throw new Error('no core/firefox.exe in the installer');
    fs.mkdirSync(path.join(core, 'distribution'), { recursive: true });
    fs.writeFileSync(path.join(core, 'distribution', 'policies.json'), JSON.stringify(POLICIES, null, 2) + '\n');
    fs.rmSync(out, { recursive: true, force: true });
    fs.renameSync(core, out);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`Firefox ${version(out)} (checksum verified) in ${path.relative(root, out)}`);
}

fs.mkdirSync(path.join(root, 'vendor'), { recursive: true });
main().catch(err => { console.error(`fetch-firefox: ${err.message}`); process.exit(1); });
