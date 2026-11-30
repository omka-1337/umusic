'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { isSignInURL, findFirefox, readCookies, signedIn, youTubeSignedIn, usable, summary, toElectron } = require('../src/firefoxlogin');

test('sign-in URLs, not sign-out or cookie rotation', () => {
  assert.ok(isSignInURL('https://accounts.google.com/ServiceLogin?service=youtube'));
  assert.ok(isSignInURL('https://accounts.google.com/v3/signin/identifier?x=1'));
  assert.ok(!isSignInURL('https://accounts.google.com/Logout'));
  assert.ok(isSignInURL('https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=x'), "YouTube's own sign-in link");
  assert.ok(!isSignInURL('https://accounts.google.com/RotateCookiesPage'));
  assert.ok(!isSignInURL('https://music.youtube.com/'));
});

test('findFirefox looks through PATH for the Firefox family', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-'));
  try {
    assert.strictEqual(findFirefox({ env: { PATH: dir }, platform: 'linux' }), null);
    const zen = path.join(dir, 'zen-browser');
    fs.writeFileSync(zen, '#!/bin/sh\n', { mode: 0o755 });
    assert.strictEqual(findFirefox({ env: { PATH: dir }, platform: 'linux' }), zen);
    assert.strictEqual(findFirefox({ env: { YTMUSIUM_FIREFOX: '/x/ff' } }), '/x/ff');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('readCookies: YouTube and Google cookies of a Firefox profile', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-'));
  const profile = path.join(dir, 'profile');
  fs.mkdirSync(profile);
  try {
    const db = new DatabaseSync(path.join(profile, 'cookies.sqlite'));
    db.exec(`create table moz_cookies (id integer primary key, originAttributes text not null default '', name text, value text,
      host text, path text, expiry integer, lastAccessed integer, creationTime integer, isSecure integer, isHttpOnly integer,
      inBrowserElement integer default 0, sameSite integer default 0, rawSameSite integer default 0, schemeMap integer default 0)`);
    const add = db.prepare('insert into moz_cookies (originAttributes, name, value, host, path, expiry, isSecure, isHttpOnly, sameSite) values (?,?,?,?,?,?,?,?,?)');
    add.run('', 'SAPISID', 'SECRET-1', '.youtube.com', '/', 2000000000, 1, 0, 0);
    add.run('', '__Host-GAPS', 'SECRET-2', 'accounts.google.com', '/', 2000000000000, 1, 1, 1);
    add.run('', 'other', 'z', '.example.com', '/', 2000000000, 1, 0, 0);
    add.run('^userContextId=1', 'SID', 'SECRET-3', '.google.com', '/', 2000000000, 1, 1, 0);
    add.run('^partitionKey=%28https%2Cexample.com%29', 'NID', 'SECRET-4', '.google.com', '/', 2000000000, 1, 1, 0);
    db.close();
    const rows = await readCookies(profile);
    assert.deepStrictEqual(rows.map(r => r.name).sort(), ['NID', 'SAPISID', 'SID', '__Host-GAPS'], 'only YouTube/Google');
    assert.deepStrictEqual(rows.filter(usable).map(r => r.name).sort(), ['SAPISID', 'SID', '__Host-GAPS'], 'containers yes, partitioned no');
    assert.ok(youTubeSignedIn(rows));
    assert.ok(!youTubeSignedIn(rows.filter(r => r.name !== 'SAPISID')));
    assert.ok(signedIn(rows), 'the Google session (SID in a container)');
    assert.match(summary(rows), /\.youtube\.com: SAPISID/);
    assert.ok(!summary(rows).includes('SECRET'), 'no values in the summary');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('toElectron: domains, host-only cookies, expiry in s or ms, SameSite', () => {
  const dom = toElectron({ name: 'SAPISID', value: 'x', host: '.youtube.com', path: '/', expiry: 2000000000, isSecure: 1, isHttpOnly: 0, sameSite: 0 }, 1e9);
  assert.deepStrictEqual(dom, { url: 'https://youtube.com/', name: 'SAPISID', value: 'x', path: '/', secure: true, httpOnly: false, sameSite: 'no_restriction', domain: '.youtube.com', expirationDate: 2000000000 });
  const host = toElectron({ name: '__Host-GAPS', value: 'y', host: 'accounts.google.com', path: '/', expiry: 2000000000000, isSecure: 1, isHttpOnly: 1, sameSite: 1 }, 1e9);
  assert.strictEqual(host.domain, undefined);
  assert.strictEqual(host.expirationDate, 2000000000);
  assert.strictEqual(host.sameSite, 'lax');
  assert.strictEqual(toElectron({ name: 'old', value: '', host: '.google.com', path: '/', expiry: 5, isSecure: 1 }, 1e9), null);
});

test('signed in: the Google account, even before YouTube has its cookies', () => {
  // What Zen held after a real sign-in that ended on myaccount.google.com.
  const rows = [
    ...['SID', 'SAPISID', '__Secure-1PSID', 'NID'].map(name => ({ host: '.google.com', name, originAttributes: '' })),
    ...['SOCS', 'VISITOR_PRIVACY_METADATA'].map(name => ({ host: '.youtube.com', name, originAttributes: '' })),
  ];
  assert.ok(signedIn(rows));
  assert.ok(!youTubeSignedIn(rows));
  assert.ok(signedIn([{ host: '.google.com', name: 'SID', originAttributes: '^userContextId=2' }]), 'Zen container');
  assert.ok(!signedIn([{ host: '.google.com', name: 'SID', originAttributes: '^partitionKey=x' }]));
  assert.ok(!signedIn([{ host: '.google.com', name: 'NID', originAttributes: '' }]));
});

test('profileInUse: the lock Firefox holds, whichever process has it', () => {
  const { profileInUse } = require('../src/firefoxlogin');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-'));
  try {
    assert.strictEqual(profileInUse(dir, 'linux'), false, 'no lock');
    fs.symlinkSync(`127.0.0.1:+${process.pid}`, path.join(dir, 'lock'));
    assert.strictEqual(profileInUse(dir, 'linux'), true, 'lock of a live process');
    fs.unlinkSync(path.join(dir, 'lock'));
    fs.symlinkSync('127.0.0.1:+999999999', path.join(dir, 'lock'));
    assert.strictEqual(profileInUse(dir, 'linux'), false, 'stale lock');
    assert.strictEqual(profileInUse(dir, 'win32'), false, 'no parent.lock');
    fs.writeFileSync(path.join(dir, 'parent.lock'), '');
    assert.strictEqual(profileInUse(dir, 'win32'), false, 'parent.lock nobody holds');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
