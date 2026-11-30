// Moves the YouTube Music sign-in over from the Chromium Ytmusium profile, so
// there is no need to sign in again. Run with the app closed:
//
//   node_modules/electron/dist/electron scripts/import-chromium-login.js [profile]
//
// Chromium encrypts cookies ("v11") with a key it keeps in KWallet or the
// Secret Service; this reads that key, decrypts the YouTube and Google
// cookies from a copy of the old database and hands them to this app's
// session, which encrypts them with its own key. Values are never printed.
'use strict';

const { app, session } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const PROFILE = process.argv.find(a => a.includes('/profile')) ||
  path.join(os.homedir(), '.local/share/ytmusium/profile');
const WANTED = /(^|\.)(youtube\.com|google\.com)$/;

app.setName('ytmusium');
app.setPath('userData', path.join(app.getPath('appData'), 'ytmusium'));

// Chromium's password for its cookie key, from KWallet or the Secret Service.
function chromiumPassword() {
  const tries = [
    ['kwallet-query', ['-f', 'Chromium Keys', '-r', 'Chromium Safe Storage', 'kdewallet']],
    ['secret-tool', ['lookup', 'application', 'chromium']],
  ];
  for (const [cmd, args] of tries) {
    try {
      const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (out && !/failed|not found/i.test(out)) return out;
    } catch (_) {}
  }
  throw new Error('Chromium cookie key not found in KWallet or the Secret Service');
}

function decrypter(password, metaVersion) {
  const keys = {
    v11: crypto.pbkdf2Sync(password, 'saltysalt', 1, 16, 'sha1'),
    v10: crypto.pbkdf2Sync('peanuts', 'saltysalt', 1, 16, 'sha1'),
  };
  const iv = Buffer.alloc(16, ' ');
  return blob => {
    const prefix = blob.subarray(0, 3).toString();
    if (!keys[prefix]) return null;
    const d = crypto.createDecipheriv('aes-128-cbc', keys[prefix], iv);
    let plain = Buffer.concat([d.update(blob.subarray(3)), d.final()]);
    // Since database version 24 the value starts with SHA-256 of the host.
    if (metaVersion >= 24) plain = plain.subarray(32);
    return plain.toString('utf8');
  };
}

const SAME_SITE = { '-1': 'unspecified', 0: 'no_restriction', 1: 'lax', 2: 'strict' };
// Chromium counts microseconds from 1601-01-01.
const unixSeconds = t => Number(BigInt(t) / 1000000n) - 11644473600;

async function main() {
  const src = path.join(PROFILE, 'Default', 'Cookies');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ytmusium-import-'));
  try {
    fs.copyFileSync(src, path.join(tmp, 'Cookies'));
    const db = new DatabaseSync(path.join(tmp, 'Cookies'), { readOnly: true });
    const metaVersion = Number(db.prepare("select value from meta where key = 'version'").get().value);
    const decrypt = decrypter(chromiumPassword(), metaVersion);
    const stmt = db.prepare('select host_key, name, path, encrypted_value, value, expires_utc, has_expires, is_secure, is_httponly, samesite from cookies');
    stmt.setReadBigInts(true); // expires_utc does not fit a JavaScript number
    const rows = stmt.all();
    db.close();

    const ses = session.fromPartition('persist:ytmusic');
    const now = Date.now() / 1000;
    let imported = 0, skipped = 0;
    for (const r of rows) {
      const host = r.host_key.replace(/^\./, '');
      if (!WANTED.test(host)) continue;
      const expires = Number(r.has_expires) ? unixSeconds(r.expires_utc) : null;
      if (expires !== null && expires < now) { skipped++; continue; }
      let value;
      try { value = r.encrypted_value && r.encrypted_value.length ? decrypt(Buffer.from(r.encrypted_value)) : r.value; } catch (_) { value = null; }
      if (value === null) { skipped++; continue; }
      const cookie = {
        url: `${Number(r.is_secure) ? 'https' : 'http'}://${host}${r.path}`,
        name: r.name, value, path: r.path,
        secure: Boolean(Number(r.is_secure)), httpOnly: Boolean(Number(r.is_httponly)),
        sameSite: SAME_SITE[String(r.samesite)] || 'unspecified',
      };
      if (r.host_key.startsWith('.')) cookie.domain = r.host_key; // host-only cookies take none
      if (expires !== null) cookie.expirationDate = expires;
      try { await ses.cookies.set(cookie); imported++; } catch (err) { skipped++; console.error(`skipped ${r.name} on ${r.host_key}: ${err.message}`); }
    }
    await ses.cookies.flushStore();
    console.log(`Imported ${imported} cookies for YouTube and Google, skipped ${skipped}.`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

app.whenReady().then(main).then(() => app.quit(), err => { console.error(`Import failed: ${err.message}`); app.exit(1); });
