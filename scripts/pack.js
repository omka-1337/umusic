#!/usr/bin/env node
// Packs a release with Velopack: `node scripts/pack.js win` or `... linux`.
//
// electron-builder builds the app folder (dist/<os>-unpacked), then Velopack's
// vpk turns it into what a GitHub release carries in releases/<channel>: the
// Windows installer (UMusic-win-Setup.exe) or the self-updating AppImage,
// the full package and, against the previous release, a delta package, and
// releases.<channel>.json, which installed copies read to find updates. With
// GITHUB_TOKEN set (CI), vpk first fetches the previous release for the delta.
// Needs vpk on PATH (dotnet tool install -g vpk).
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const builder = require('electron-builder');

const root = path.resolve(__dirname, '..');
const REPO = 'https://github.com/omka-1337/umusic';
// packId names the install (%LocalAppData%\UMusic) and, on Linux, the
// desktop entry and its StartupWMClass, which must be the window's class
// (umusic). The Windows shortcuts carry the app's AppUserModelID, so the
// taskbar groups the window with them. Windows gets the installer only, no
// portable zip.
const TARGETS = {
  win: {
    platform: builder.Platform.WINDOWS, dir: 'dist/win-unpacked', id: 'UMusic', exe: 'UMusic.exe', icon: 'assets/umusic.ico',
    extra: ['--aumid', 'io.github.ytmusium', '--noPortable'],
  },
  linux: {
    platform: builder.Platform.LINUX, dir: 'dist/linux-unpacked', id: 'umusic', exe: 'umusic', icon: 'assets/youtube-music.png',
    extra: ['--categories', 'AudioVideo;Audio;Player'],
  },
};

function vpk(args) {
  console.log(`> vpk ${args.join(' ')}`.replace(/--token \S+/, '--token ***'));
  const r = spawnSync('vpk', args, { cwd: root, stdio: 'inherit' });
  if (r.error) throw new Error(`vpk: ${r.error.message} (dotnet tool install -g vpk)`);
  return r.status;
}

async function main() {
  const channel = process.argv[2];
  const t = TARGETS[channel];
  if (!t) throw new Error('usage: node scripts/pack.js win|linux');
  const version = require(path.join(root, 'package.json')).version;
  const out = path.join('releases', channel);

  await builder.build({ targets: t.platform.createTarget('dir', builder.Arch.x64), publish: 'never' });
  fs.mkdirSync(path.join(root, out), { recursive: true });

  const token = process.env.GITHUB_TOKEN;
  if (token) {
    // The previous release's full package, for the delta; the first release
    // has none, which is fine.
    if (vpk(['download', 'github', '--repoUrl', REPO, '--channel', channel, '--outputDir', out, '--token', token]) !== 0) {
      console.log('(no previous release to make a delta against)');
    }
  }
  const status = vpk(['pack',
    '--packId', t.id, '--packVersion', version, '--packTitle', 'UMusic', '--packAuthors', 'Omka',
    '--packDir', t.dir, '--mainExe', t.exe, '--icon', t.icon,
    '--channel', channel, '--outputDir', out, ...t.extra]);
  if (status !== 0) throw new Error(`vpk pack exited with ${status}`);
  console.log(fs.readdirSync(path.join(root, out)).map(f => `  ${out}/${f}`).join('\n'));
}

main().catch(err => { console.error(`pack: ${err.message}`); process.exit(1); });
