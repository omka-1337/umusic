'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { LANGS, NAMES, STRINGS, pick, t } = require('../src/i18n');

test('every language has every text, with the same placeholders', () => {
  const holes = s => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const lang of LANGS) {
    assert.ok(NAMES[lang], `${lang} has a name`);
    assert.deepStrictEqual(Object.keys(STRINGS[lang]).sort(), Object.keys(STRINGS.uk).sort(), `${lang} keys`);
    for (const key of Object.keys(STRINGS.uk)) assert.strictEqual(holes(STRINGS[lang][key]), holes(STRINGS.uk[key]), `${lang} ${key}`);
  }
});

test('pick and t', () => {
  assert.strictEqual(pick('uk-UA'), 'uk');
  assert.strictEqual(pick('pl'), 'pl');
  assert.strictEqual(pick('de-DE'), 'en');
  assert.strictEqual(pick(''), 'en');
  assert.strictEqual(t('ru', 'lyrics.source', { source: 'LRCLIB' }), 'Синхронизированный текст: LRCLIB');
  assert.strictEqual(t('de', 'controls.close'), 'Close');
});
