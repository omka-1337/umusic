// The tray icon: closing the window only hides it, the music plays on, and
// the tray is where the app shows again or quits for good. Its menu names
// the track playing and controls the player.
'use strict';

const { Tray, Menu, nativeImage } = require('electron');

// menuTemplate is the tray menu for a state; pure, so it can be tested.
// state: { track: {title, artist} | null, playing, visible }, tr: (key) => text,
// act: { toggle, playPause, next, previous, quit }.
function menuTemplate(state, tr, act) {
  const t = state.track;
  return [
    { label: t ? `${t.artist ? `${t.artist} — ` : ''}${t.title}` : tr('tray.nothing'), enabled: false },
    { type: 'separator' },
    { label: tr(state.playing ? 'tray.pause' : 'tray.play'), enabled: Boolean(t), click: act.playPause },
    { label: tr('tray.next'), enabled: Boolean(t), click: act.next },
    { label: tr('tray.previous'), enabled: Boolean(t), click: act.previous },
    { type: 'separator' },
    { label: tr(state.visible ? 'tray.hide' : 'tray.show'), click: act.toggle },
    { label: tr('tray.quit'), click: act.quit },
  ];
}

// tooltip names the track, or just the app.
const tooltip = state => (state.track ? `${state.track.artist ? `${state.track.artist} — ` : ''}${state.track.title}` : 'YouTube Music');

class AppTray {
  constructor({ icon, tr, act }) {
    this.tr = tr;
    this.act = act;
    this.state = { track: null, playing: false, visible: true };
    this.key = '';
    const image = nativeImage.createFromPath(icon).resize({ width: 32, height: 32 });
    this.tray = new Tray(image);
    // A click on the icon shows or hides the window; the menu has the rest.
    this.tray.on('click', () => act.toggle());
    this.render();
  }

  // update merges state in and redraws when anything shown changed.
  update(patch) {
    this.state = { ...this.state, ...patch };
    this.render();
  }

  // render redraws the menu and tooltip; force after a language change.
  render(force = false) {
    const key = JSON.stringify([this.state, this.tr('tray.quit')]);
    if (key === this.key && !force) return;
    this.key = key;
    this.tray.setContextMenu(Menu.buildFromTemplate(menuTemplate(this.state, this.tr, this.act)));
    this.tray.setToolTip(tooltip(this.state));
  }

  destroy() { this.tray.destroy(); }
}

module.exports = { AppTray, menuTemplate, tooltip };
