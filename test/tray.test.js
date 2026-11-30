'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { menuTemplate, tooltip } = require('../src/tray');
const { t } = require('../src/i18n');

const act = { toggle() {}, playPause() {}, next() {}, previous() {}, quit() {} };

test('tray menu: the track, the controls, show or hide, quit', () => {
  const m = menuTemplate({ track: { title: 'Take On Me', artist: 'a-ha' }, playing: true, visible: true }, k => t('uk', k), act);
  assert.deepStrictEqual(m.filter(i => i.label).map(i => i.label),
    ['a-ha — Take On Me', 'Пауза', 'Наступний трек', 'Попередній трек', 'Сховати', 'Вийти']);
  assert.strictEqual(m[0].enabled, false, 'the track line is only a label');
  assert.strictEqual(m.find(i => i.label === 'Вийти').click, act.quit);
});

test('tray menu with nothing playing, hidden window, another language', () => {
  const m = menuTemplate({ track: null, playing: false, visible: false }, k => t('pl', k), act);
  const labels = m.filter(i => i.label).map(i => i.label);
  assert.deepStrictEqual(labels, ['Nic nie gra', 'Odtwórz', 'Następny utwór', 'Poprzedni utwór', 'Pokaż', 'Zakończ']);
  assert.ok(m.filter(i => ['Odtwórz', 'Następny utwór', 'Poprzedni utwór'].includes(i.label)).every(i => !i.enabled));
  assert.strictEqual(tooltip({ track: null }), 'YouTube Music');
  assert.strictEqual(tooltip({ track: { title: 'X', artist: '' } }), 'X');
});
