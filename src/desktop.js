// What the desktop does about blur behind translucent windows. Blur is the
// compositor's work, not the app's, so the settings panel only explains how
// to get it on the desktop at hand.
'use strict';

const { execFile } = require('node:child_process');
const os = require('node:os');
const { t } = require('./i18n');

const CLASS = 'ytmusium-electron';

function desktop(env = process.env, platform = process.platform) {
  if (platform === 'win32') return 'windows';
  const names = `${env.XDG_CURRENT_DESKTOP || ''}:${env.DESKTOP_SESSION || ''}`.toLowerCase();
  if (env.HYPRLAND_INSTANCE_SIGNATURE || names.includes('hyprland')) return 'hyprland';
  if (env.SWAYSOCK || names.includes('sway')) return 'sway';
  if (names.includes('kde') || names.includes('plasma')) return 'kde';
  if (names.includes('gnome')) return 'gnome';
  return 'other';
}

// hint returns the advice for the desktop in lang; active says the blur
// already works.
function hint(de, active = false, lang = 'uk') {
  if (active) return t(lang, 'blur.active');
  const key = { windows: 'blur.windows', kde: 'blur.kde', gnome: 'blur.gnome', hyprland: 'blur.hyprland', sway: 'blur.sway' }[de] || 'blur.other';
  return t(lang, key, { cls: CLASS });
}

// kdeBlurActive asks KWin whether Better Blur DX is loaded.
function kdeBlurActive() {
  return new Promise(resolve => {
    execFile('busctl', ['--user', 'call', 'org.kde.KWin', '/Effects', 'org.kde.kwin.Effects', 'isEffectLoaded', 's', 'better_blur_dx'],
      { timeout: 2000 }, (err, out) => resolve(!err && /^b true/.test(String(out).trim())));
  });
}

// windowsAcrylic says whether this Windows draws Acrylic (11 22H2, build 22621+).
function windowsAcrylic(release = os.release()) {
  const build = Number(String(release).split('.')[2]);
  return build >= 22621;
}

async function blurHint(env = process.env, platform = process.platform, lang = 'uk') {
  const de = desktop(env, platform);
  const active = de === 'kde' ? await kdeBlurActive() : de === 'windows' ? windowsAcrylic() : false;
  return { desktop: de, active, text: hint(de, active, lang) };
}

module.exports = { desktop, hint, blurHint, windowsAcrylic, CLASS };
