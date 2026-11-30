'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { encode, decode, socketPaths } = require('../src/discord');

test('frames round-trip and split across chunks', () => {
  const a = encode(1, { cmd: 'X' });
  const b = encode(2, { y: 1 });
  const both = Buffer.concat([a, b]);
  const first = decode(both.subarray(0, a.length + 3));
  assert.deepStrictEqual(first.frames, [{ op: 1, data: { cmd: 'X' } }]);
  const second = decode(Buffer.concat([first.rest, both.subarray(a.length + 3)]));
  assert.deepStrictEqual(second.frames, [{ op: 2, data: { y: 1 } }]);
  assert.strictEqual(second.rest.length, 0);
});

test('socket paths start in the runtime dir', () => {
  const p = socketPaths({ XDG_RUNTIME_DIR: '/run/user/1000' });
  assert.strictEqual(p[0], '/run/user/1000/discord-ipc-0');
  assert.ok(p.includes('/run/user/1000/app/com.discordapp.Discord/discord-ipc-0'));
});

test('named pipes on Windows', () => {
  const p = socketPaths({}, 'win32');
  assert.strictEqual(p[0], '\\\\?\\pipe\\discord-ipc-0');
  assert.strictEqual(p.length, 10);
});

test('DiscordSwitch: off clears the status, on brings back the current one', () => {
  const { DiscordSwitch } = require('../src/discord');
  const sent = [];
  const sw = new DiscordSwitch({ set: a => sent.push(a) }, true);
  sw.set({ details: 'A' });
  sw.enable(false);
  sw.set({ details: 'B' }); // remembered, not sent
  sw.enable(false);         // no change, nothing sent
  sw.enable(true);
  assert.deepStrictEqual(sent, [{ details: 'A' }, null, { details: 'B' }]);
  const off = [];
  new DiscordSwitch({ set: a => off.push(a) }, false).set({ details: 'C' });
  assert.deepStrictEqual(off, [], 'starts off: nothing goes out');
});
