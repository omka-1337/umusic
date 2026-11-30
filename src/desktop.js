// What the desktop does about blur behind translucent windows. Blur is the
// compositor's work, not the app's, so the settings panel only explains how
// to get it on the desktop at hand.
'use strict';

const { execFile } = require('node:child_process');
const os = require('node:os');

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

// hint returns the advice for the desktop; active says the blur already works.
function hint(de, active = false) {
  if (active) return 'Розмиття фону працює.';
  switch (de) {
    case 'windows':
      return 'Розмиття фону (Acrylic) потребує Windows 11 версії 22H2 або новішої. На старішій Windows зменшіть прозорість, щоб текст краще читався.';
    case 'kde':
      return `Розмиття в KDE Plasma дає ефект Better Blur DX. У «Ефектах стільниці» вимкніть «Розмиття», увімкніть Better Blur DX і додайте до нього клас вікна «${CLASS}».`;
    case 'gnome':
      return `Розмиття в GNOME дає розширення Blur my Shell: у розділі «Програми» додайте вікно «${CLASS}».`;
    case 'hyprland':
      return 'Hyprland сам розмиває прозорі вікна, якщо в конфігурації ввімкнено decoration { blur { enabled = true } }.';
    case 'sway':
      return `Звичайний Sway розмиття не вміє, а SwayFX вміє: blur enable і правило для app_id «${CLASS}».`;
    default:
      return 'Розмиття фону за вікном залежить від робочого столу. Якщо його немає, зменшіть прозорість, щоб текст краще читався.';
  }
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

async function blurHint(env = process.env, platform = process.platform) {
  const de = desktop(env, platform);
  const active = de === 'kde' ? await kdeBlurActive() : de === 'windows' ? windowsAcrylic() : false;
  return { desktop: de, active, text: hint(de, active) };
}

module.exports = { desktop, hint, blurHint, windowsAcrylic, CLASS };
