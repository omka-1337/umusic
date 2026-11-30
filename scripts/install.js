#!/usr/bin/env node
// Adds "YouTube Music" to the menu, running Electron from this
// project folder; `node scripts/install.js --uninstall` removes it again.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

if (process.platform !== 'linux') {
  console.error('This adds a Linux menu entry; on Windows use the installer from `npm run dist:win`.');
  process.exit(1);
}

const ID = 'ytmusium-electron';
const root = path.resolve(__dirname, '..');
const share = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share');
const entry = path.join(share, 'applications', `${ID}.desktop`);
const iconTheme = path.join(share, 'icons/hicolor');
const icon = path.join(iconTheme, '512x512/apps', `${ID}.png`);
const electron = path.join(root, 'node_modules/electron/dist/electron');

// Quotes one argument for a desktop entry Exec line.
const quote = s => '"' + s.replace(/[\\"`$]/g, c => '\\\\' + c).replace(/%/g, '%%') + '"';

function refresh() {
  for (const [cmd, ...args] of [['gtk-update-icon-cache', '-f', '-t', iconTheme], ['update-desktop-database', path.dirname(entry)], ['kbuildsycoca6']]) {
    try { execFileSync(cmd, args, { stdio: 'ignore' }); } catch (_) {}
  }
}

if (process.argv.includes('--uninstall')) {
  for (const f of [entry, icon]) fs.rmSync(f, { force: true });
  refresh();
  console.log('Removed.');
  process.exit(0);
}

if (!fs.existsSync(electron)) {
  console.error(`Electron is not downloaded yet (${electron}); run: node node_modules/electron/install.js`);
  process.exit(1);
}
fs.mkdirSync(path.dirname(icon), { recursive: true });
fs.copyFileSync(path.join(root, 'assets/youtube-music.png'), icon);
fs.mkdirSync(path.dirname(entry), { recursive: true });
fs.writeFileSync(entry, [
  '[Desktop Entry]',
  'Type=Application',
  'Name=YouTube Music',
  'Comment=YouTube Music з Discord Rich Presence',
  `Exec=${quote(electron)} ${quote(root)}`,
  `Icon=${ID}`,
  'Categories=AudioVideo;Audio;Player;',
  `StartupWMClass=${ID}`,
  'Terminal=false',
  '',
].join('\n'));
refresh();
console.log(`Installed ${entry}`);
