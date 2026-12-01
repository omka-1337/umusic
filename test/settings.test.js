'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Settings, DEFAULTS, clean } = require('../src/settings');

test('defaults, clamping and saving', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umusic-'));
  try {
    const s = new Settings(dir);
    assert.deepStrictEqual(s.get(), DEFAULTS);
    s.update({ adblock: true, transparency: 150, junk: 1 });
    assert.deepStrictEqual(new Settings(dir).get(), { ...DEFAULTS, adblock: true, transparency: 90 });
    assert.deepStrictEqual(clean({ adblock: 'yes', transparency: 'x' }), DEFAULTS);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('automatic updates setting', () => {
  assert.strictEqual(DEFAULTS.autoUpdate, true);
  assert.strictEqual(clean({ autoUpdate: false }).autoUpdate, false);
  assert.strictEqual(clean({ autoUpdate: 'no' }).autoUpdate, true);
});

test('language settings', () => {
  assert.strictEqual(clean({ language: 'pl' }).language, 'pl');
  assert.strictEqual(clean({ language: 'xx' }).language, 'auto');
  assert.strictEqual(clean({ ytmLangBefore: 'uk' }).ytmLangBefore, 'uk');
  assert.strictEqual(clean({ ytmLangBefore: '' }).ytmLangBefore, '');
  assert.strictEqual(clean({ ytmLangBefore: '<script>' }).ytmLangBefore, null);
});
