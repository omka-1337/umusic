'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { find, parseLRC, cleanTitle, mainArtist, Lyrics } = require('../src/lyrics');

test('parseLRC', () => {
  const lines = parseLRC('[ar:Rick]\n[00:22.82]You know the rules\n[00:18.83]We\'re no strangers\n[01:02.5][02:03.25]Never gonna\n[00:30.00]<00:30.10>word <00:30.50>sync');
  assert.deepStrictEqual(lines.map(l => [l.t, l.text]), [
    [18.83, "We're no strangers"], [22.82, 'You know the rules'], [30, 'word sync'], [62.5, 'Never gonna'], [123.25, 'Never gonna'],
  ]);
});

test('cleanTitle and mainArtist', () => {
  assert.strictEqual(cleanTitle('Queen - Radio Ga Ga (Official Video)', 'Queen'), 'Radio Ga Ga');
  assert.strictEqual(cleanTitle('Take On Me [Official 4K Music Video] | a-ha', 'a-ha'), 'Take On Me');
  assert.strictEqual(cleanTitle('Song (feat. X)', 'A'), 'Song (feat. X)');
  assert.strictEqual(mainArtist('Otrava & Moira, Someone'), 'Otrava');
  assert.strictEqual(mainArtist('DJ ZUP feat. RAIii'), 'DJ ZUP');
});

// fake LRCLIB: answers by URL
function fakeFetch(routes, calls = []) {
  return async url => {
    calls.push(url);
    for (const [re, body] of routes) if (re.test(url)) return { ok: true, status: 200, json: async () => body };
    return { ok: false, status: 404, json: async () => null };
  };
}

test('exact hit first', async () => {
  const calls = [];
  const r = await find({ title: 'Never Gonna Give You Up', artist: 'Rick Astley', album: 'W', duration: 213.06 },
    fakeFetch([[/api\/get\?.*track_name=Never/, { syncedLyrics: '[00:18.83]We\'re no strangers' }]], calls));
  assert.strictEqual(r.lines[0].text, "We're no strangers");
  assert.match(calls[0], /duration=213/);
});

test('cleaned title, then search with the closest length', async () => {
  const calls = [];
  const r = await find({ title: 'Queen - Radio Ga Ga (Official Video)', artist: 'Queen', duration: 353 },
    fakeFetch([[/api\/search/, [
      { duration: 343, syncedLyrics: '[00:01.00]far' },
      { duration: 351, syncedLyrics: '[00:01.00]close' },
      { duration: 353, syncedLyrics: null },
    ]]], calls));
  assert.strictEqual(r.lines[0].text, 'close');
  assert.ok(calls.some(u => /track_name=Radio\+Ga\+Ga&/.test(u)), 'tried the cleaned title');
});

test('instrumental and misses', async () => {
  const inst = await find({ title: 'X', artist: 'Y', duration: 100 }, fakeFetch([[/api\/get/, { instrumental: true }]]));
  assert.deepStrictEqual(inst, { source: 'LRCLIB', instrumental: true, lines: [] });
  assert.strictEqual(await find({ title: 'X', artist: 'Y', duration: 100 }, fakeFetch([])), null);
});

test('Lyrics caches per video and retries after errors', async () => {
  let n = 0;
  const l = new Lyrics({ fetchImpl: async () => { n++; throw new Error('offline'); } });
  assert.strictEqual(await l.get({ id: 'a', title: 'T', artist: 'A', duration: 1 }), null);
  await l.get({ id: 'a', title: 'T', artist: 'A', duration: 1 });
  assert.strictEqual(n, 2, 'an error is not cached');
});
