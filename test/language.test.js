'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withHl, sync } = require('../src/language');

test('withHl changes hl and keeps the rest of PREF', () => {
  assert.strictEqual(withHl('f6=40000000&hl=uk&gl=UA', 'pl'), 'f6=40000000&hl=pl&gl=UA');
  assert.strictEqual(withHl('f6=40000000&gl=UA', 'en'), 'f6=40000000&gl=UA&hl=en');
  assert.strictEqual(withHl('f6=40000000&hl=uk&gl=UA', null), 'f6=40000000&gl=UA');
  assert.strictEqual(withHl(undefined, 'ru'), 'hl=ru');
});

// A session with just a cookie jar for PREF.
function fakeSession(pref) {
  let cookie = pref == null ? null : { name: 'PREF', domain: '.youtube.com', value: pref };
  return {
    cookies: {
      get: async () => (cookie ? [cookie] : []),
      set: async c => { cookie = { name: c.name, domain: c.domain, value: c.value }; },
    },
    value: () => cookie && cookie.value,
  };
}
function fakeSettings(s) {
  let v = { language: 'auto', ytmLangBefore: null, ...s };
  return { get: () => ({ ...v }), update: p => { v = { ...v, ...p }; return { ...v }; } };
}

test('sync: a chosen language goes into PREF, auto puts the old one back', async () => {
  const ses = fakeSession('f6=1&hl=uk&gl=PL');
  const settings = fakeSettings({ language: 'pl' });
  assert.strictEqual(await sync(settings, ses), true);
  assert.strictEqual(ses.value(), 'f6=1&hl=pl&gl=PL');
  assert.strictEqual(settings.get().ytmLangBefore, 'uk');
  assert.strictEqual(await sync(settings, ses), false, 'already so');
  settings.update({ language: 'auto' });
  assert.strictEqual(await sync(settings, ses), true);
  assert.strictEqual(ses.value(), 'f6=1&hl=uk&gl=PL');
  assert.strictEqual(settings.get().ytmLangBefore, null);
  assert.strictEqual(await sync(settings, ses), false, 'auto leaves YouTube Music alone');
});

test('sync: auto after a language when YouTube Music had none takes hl out', async () => {
  const ses = fakeSession('f6=1');
  const settings = fakeSettings({ language: 'en' });
  await sync(settings, ses);
  assert.strictEqual(settings.get().ytmLangBefore, '');
  settings.update({ language: 'auto' });
  await sync(settings, ses);
  assert.strictEqual(ses.value(), 'f6=1');
});
