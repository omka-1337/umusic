# Ytmusium (Electron)

YouTube Music as a standalone app on Linux: a frameless, translucent window
with rounded corners, the track you are listening to in Discord, and ad
blocking. Successor to the Chromium-extension Ytmusium in `../Ytmusium`.

## Set up

```sh
npm install
node node_modules/electron/install.js   # npm 12 does not run Electron's own download script
npm run install-desktop                 # "YouTube Music" in the menu
npm start                               # or run it from the terminal
```

To keep the sign-in from the Chromium Ytmusium, close the app and run
`node_modules/electron/dist/electron scripts/import-chromium-login.js` once:
it decrypts the YouTube and Google cookies of the old profile (key from
KWallet or the Secret Service) and stores them in this app's session.

`npm run uninstall-desktop` removes the menu entry. Data (login, settings,
log) lives in `~/.config/ytmusium`.

## Windows build

```sh
WINEPREFIX=~/.cache/ytmusium-wine WINEDLLOVERRIDES="mscoree,mshtml=" npm run dist:win
```

first fetches Firefox ESR for Windows into `vendor/firefox-win` (checked
against Mozilla's SHA512SUMS, unpacked with 7-Zip, updates and telemetry off
through `policies.json`; `npm run fetch-firefox -- --force` refreshes it), then
gives `dist/Ytmusium-Setup-<version>.exe`: a one-click NSIS installer into the
user's profile (no admin rights), with a "Ytmusium (YouTube Music)" shortcut
and an uninstaller. electron-builder runs `rcedit` under Wine to put the icon
in the `.exe`; the prefix above keeps that away from `~/.wine`. The build is
not code-signed, so SmartScreen warns on first start ("More info" → "Run
anyway"). Data lives in `%APPDATA%\ytmusium`.

On Windows, Discord is reached through its named pipes and Windows 11 22H2+
draws the blur itself (`backgroundMaterial: 'acrylic'`); older Windows gets
the translucent window without blur. The Linux menu entry, the login import
and the KDE blur setup are Linux-only.

## How it works

- **Window** (`src/main.js`). A transparent `BaseWindow` without a frame holds
  YouTube Music in a `WebContentsView` whose corners Electron rounds
  (`setBorderRadius`), so the page itself is never clipped. The page's nav bar
  is the title bar (`-webkit-app-region: drag`); the window controls sit in
  it. Maximised or full screen, the corners go square.
- **Layout.** The search box sits in the middle of the top bar (the preload
  shifts it there, as far as the buttons on the right leave room; not on the
  search page). The player bar has the track on the left and the playback
  controls in the middle (style.css swaps YouTube Music's grid areas).
- **Shelf edges.** Shelves and the mood chips fade out at an edge with more
  behind it (a mask on the scrolling box, marked by the preload as it
  scrolls) instead of cutting covers off.
- **Tray** (`src/tray.js`). Closing the window (its button, Alt+F4, the
  taskbar) only hides it: the music plays on and Discord keeps the status.
  The tray icon shows or hides the window on a click; its menu names the
  track and has play/pause, next, previous, show/hide and Quit, the only way
  to close the app for good. Starting the app again shows the running one.
  Tests get no tray unless `YTMUSIUM_TRAY=1`.
- **Look** (`src/ytm/style.css`). The page draws a dark tint over the desktop
  and its panels turn see-through; the tint's opacity comes from the
  transparency setting. "Transparent background" off makes the window solid
  like YouTube Music's own; "Blur" off gives solid bars instead of blurred
  ones (and, on Windows, no Acrylic).
- **Preload** (`src/ytm/preload.js`). Window controls, the hairline frame,
  **Налаштування** below Library (full and collapsed sidebar) and the settings
  page: a page of YouTube Music's own kind (its fonts and margins) in the
  content area, in sections (General, Appearance, Playback, Integrations),
  that hides the page under it and goes away when YouTube Music navigates
  anywhere, on a sidebar entry, on Esc or on its own entry. Google's pages enforce Trusted Types, so the DOM is built with
  `createElement`, never `innerHTML`.
- **Player** (`src/ytm/page.js`). Once a second the main process evaluates it
  in the page's own world: it reads the track from the player API, whose
  title, id, position and length always agree (the media session lags behind
  around a track change and gives only the album and cover), and marks the
  sidebar's Library entries for the preload.
- **Discord** (`src/presence.js`, `src/discord.js`). "Listening to" with the
  cover, artist, a progress bar and a "Слухати в YouTube Music" button. A new
  track counts once two reports agree; ads and pauses over 5 minutes clear it.
  The client talks to Discord's local IPC socket and reconnects on its own.
  The "Статус у Discord" setting turns it off (the status clears at once)
  and back on (the current track shows at once).
- **Ad blocking** (`src/adblock.js`). Ghostery's adblocker with the prebuilt
  ads-and-tracking lists (EasyList and uBlock Origin's, YouTube scriptlets
  included), cached in `adblock-engine.bin` and refreshed every 3 days.
  Network blocking switches at once; the in-page filters apply from the
  page's next load, which the panel offers.
- **Synced lyrics** (`src/lyrics.js`, preload). YouTube Music gives
  time-synced lyrics only to its mobile apps; the web player shows plain text.
  For the song playing, the main process looks it up on
  [LRCLIB](https://lrclib.net) (title, artist, album and length are sent:
  exact match, then the title without "(Official Video)" and the like, then a
  search within ±3 s of the length) and the Lyrics tab shows the lines
  instead: the current one lit and kept in the middle, a click on a line
  seeks there, scrolling by hand pauses the following for a few seconds.
  Without synced lyrics the tab keeps YouTube Music's text. A setting turns
  it off.
- **Language** (`src/i18n.js`, `src/language.js`). The app's own words
  (settings, sign-in card, window controls, hints) come in Ukrainian,
  English, Russian and Polish. The language setting is either "Automatic"
  (YouTube Music keeps its own choice and the app follows the language the
  page shows, English when it doesn't speak it) or one of those four: then
  the app puts it into YouTube's PREF cookie (`hl`), where YouTube Music's
  own language menu keeps it, and reloads. The language YouTube Music had
  before is saved and goes back when "Automatic" is chosen again.
- **Sign-in through Firefox** (`src/firefoxlogin.js`). Google refuses
  sign-in in embedded browsers, Electron included, and tells them apart from
  Chrome by more than the user agent. So a sign-in link opens a real Firefox
  instead, with a fresh throwaway profile, on Google's sign-in page; a card in
  the window says so and can cancel. Once YouTube's sign-in cookie shows up in
  that profile, the app closes Firefox, copies the YouTube and Google cookies
  (Firefox keeps them unencrypted and not tied to the browser) into its
  session, deletes the profile and reloads. The Windows build carries its own
  Firefox ESR; on Linux any installed Firefox, LibreWolf, Zen, Waterfox or
  Floorp does (`YTMUSIUM_FIREFOX` picks one).
- **Links** outside YouTube and Google sign-in open in the default browser.

## Blur behind the window

Blur is the compositor's job, and no standard way to ask for it reaches
Electron, so the app only makes itself recognisable (window class / app id
`ytmusium-electron`) and the settings panel says how to get blur on the
desktop at hand (`src/desktop.js`):

- **KDE Plasma** — the [Better Blur DX](https://github.com/xarblu/kwin-effects-better-blur-dx)
  effect (AUR `kwin-effects-better-blur-dx`). It replaces KWin's own Blur, so
  turn that off. In `~/.config/kwinrc`:

  ```ini
  [Plugins]
  blurEnabled=false
  better_blur_dxEnabled=true

  [Effect-better-blur-dx]
  WindowClasses=ytmusium-electron
  BlurMatching=true
  BlurNonMatching=false
  CornerRadius=12
  ```

  It only loads with the exact KWin it was built for: rebuild it after
  Plasma updates.
- **GNOME** — the Blur my Shell extension, *Applications* blur, with the
  window `ytmusium-electron` added.
- **Hyprland** — blurs translucent windows when `decoration:blur:enabled` is on.
- **SwayFX** — `blur enable` and a rule for app_id `ytmusium-electron`
  (plain Sway has no blur).

Without blur, lower the transparency in the settings so text stays readable.

## Tests

```sh
npm test
```

`YTMUSIUM_TEST=1` opens the DevTools protocol on port 9555 (or
`YTMUSIUM_DEBUG_PORT`) and leaves Discord alone (`YTMUSIUM_DISCORD=1` to
show statuses anyway); `YTMUSIUM_DATA=<dir>` keeps a test's data elsewhere; `YTMUSIUM_HIDDEN=1`
never shows the window and `YTMUSIUM_OFFSCREEN=1` draws it off screen, so it
can still be clicked and photographed over the DevTools protocol.
