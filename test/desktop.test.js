'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { desktop, hint, windowsAcrylic } = require('../src/desktop');

test('desktop detection', () => {
  assert.strictEqual(desktop({ XDG_CURRENT_DESKTOP: 'KDE' }), 'kde');
  assert.strictEqual(desktop({ XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }), 'gnome');
  assert.strictEqual(desktop({ HYPRLAND_INSTANCE_SIGNATURE: 'x' }), 'hyprland');
  assert.strictEqual(desktop({ SWAYSOCK: '/run/sway' }), 'sway');
  assert.strictEqual(desktop({ XDG_CURRENT_DESKTOP: 'XFCE' }), 'other');
});

test('hints name the window class where one is needed', () => {
  assert.match(hint('kde'), /Better Blur DX.*ytmusium-electron/);
  assert.match(hint('gnome'), /Blur my Shell.*ytmusium-electron/);
  assert.strictEqual(hint('kde', true), 'Розмиття фону працює.');
});

test('Windows: Acrylic from 11 22H2', () => {
  assert.strictEqual(desktop({}, 'win32'), 'windows');
  assert.strictEqual(windowsAcrylic('10.0.22621'), true);
  assert.strictEqual(windowsAcrylic('10.0.22000'), false);
  assert.strictEqual(windowsAcrylic('10.0.19045'), false);
});
