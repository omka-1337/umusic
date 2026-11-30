'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Presence, activity, artURL, text } = require('../src/presence');

const COVER = 'https://lh3.googleusercontent.com/abc=w544-h544-l90-rj';
const track = (over = {}) => ({ id: 'dQw4w9WgXcQ', title: 'Never  Gonna Give You Up', artist: 'Rick Astley',
  album: 'Whenever You Need Somebody', art: COVER, playing: true, position: 1, duration: 213, ...over });

test('a new track counts once two reports agree', () => {
  const p = new Presence();
  assert.strictEqual(p.update(track(), 10_000), undefined);
  const s = p.update(track({ position: 2 }), 11_000);
  assert.strictEqual(s.state, 'playing');
  assert.strictEqual(s.start, 9_000);
  assert.strictEqual(s.end, 9_000 + 213_000);
  assert.strictEqual(p.update(track({ position: 3 }), 12_000), undefined, 'no change, no update');
});

test('a seek moves the start; a pause and a long pause', () => {
  const p = new Presence();
  p.update(track(), 0); p.update(track(), 1000);
  assert.strictEqual(p.update(track({ position: 100 }), 2000).start, 2000 - 100_000);
  assert.strictEqual(p.update(track({ playing: false }), 3000).state, 'paused');
  assert.strictEqual(p.update(track({ playing: false }), 3000 + 5 * 60 * 1000).state, 'idle');
});

test('a half-switched player never reaches Discord', () => {
  const p = new Presence();
  p.update(track(), 0); p.update(track(), 1000);
  // New id with the old position for one report, then the real start.
  assert.strictEqual(p.update(track({ id: 'yPYZpwSpKmA', title: 'Together Forever', position: 212 }), 2000), undefined);
  const s = p.update(track({ id: 'yPYZpwSpKmA', title: 'Together Forever', position: 0.5 }), 3000);
  assert.strictEqual(s.track.title, 'Together Forever');
  assert.strictEqual(s.start, 2500);
});

test('activity', () => {
  const a = activity({ state: 'playing', track: track(), start: 1000, end: 214_000 });
  assert.strictEqual(a.type, 2);
  assert.strictEqual(a.details, 'Never Gonna Give You Up');
  assert.strictEqual(a.state, 'Rick Astley');
  assert.deepStrictEqual(a.timestamps, { start: 1000, end: 214_000 });
  assert.strictEqual(a.assets.large_image, COVER);
  assert.strictEqual(a.assets.large_text, 'Whenever You Need Somebody');
  assert.strictEqual(a.buttons[0].url, 'https://music.youtube.com/watch?v=dQw4w9WgXcQ');
  const paused = activity({ state: 'paused', track: track() });
  assert.strictEqual(paused.state, 'На паузі · Rick Astley');
  assert.strictEqual(paused.timestamps, undefined);
  assert.strictEqual(activity({ state: 'idle' }), null);
});

test('artURL', () => {
  const long = 'https://lh3.googleusercontent.com/' + 'x'.repeat(210) + '=w544-h544-l90-rj';
  assert.strictEqual(artURL({ art: COVER }), COVER);
  assert.strictEqual(artURL({ art: 'https://evil.example/a.png', id: 'dQw4w9WgXcQ' }), 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.strictEqual(artURL({ art: 'http://lh3.googleusercontent.com/a' }), '');
  assert.strictEqual(artURL({ art: long }), long.slice(0, long.lastIndexOf('=')) + '=w512-h512');
});

test('text', () => {
  assert.strictEqual(text('x'), '«x»');
  assert.strictEqual([...text('я'.repeat(200))].length, 128);
  assert.strictEqual(text('  '), '');
});
