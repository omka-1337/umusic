# UMusic

YouTube Music as a standalone app for Linux and Windows: a frameless,
translucent window with rounded corners, the track you are listening to in
Discord, ad blocking, synced lyrics, a tray icon and its own settings page.
Built on Electron; formerly called Ytmusium.

## Set up

```sh
npm install
node node_modules/electron/install.js   # npm 12 does not run Electron's own download script
npm run install-desktop                 # "UMusic" in the menu
npm start                               # or run it from the terminal
```

`npm run uninstall-desktop` removes the menu entry. Data (sign-in, settings,
log) lives in `~/.config/umusic` (`%APPDATA%\umusic` on Windows); the first
start moves it over from the old `ytmusium` folder.

## Builds

```sh
npm run dist:linux   # dist/UMusic-<version>-x86_64.AppImage
WINEPREFIX=~/.cache/umusic-wine WINEDLLOVERRIDES="mscoree,mshtml=" npm run dist:win
```

**AppImage.** Runs as is (`chmod +x`, then start it). Its desktop entry has
the window class `umusic`, so taskbars match the window once it is
integrated (AppImageLauncher, Gear Lever). Chromium's sandbox stays on: the
AppImage's launcher adds `--no-sandbox` only where unprivileged user
namespaces are missing (Ubuntu 24.04 and later). Sign-in uses an installed
Firefox-family browser, or fetches Firefox for the moment (see below).

**Windows installer.** `dist:win` gives `dist/UMusic-Setup-<version>.exe`: a
one-click NSIS installer into the user's profile (no admin rights). On Linux electron-builder runs `rcedit` under Wine
to put the icon in the `.exe`; the prefix above keeps that away from
`~/.wine`. The build is not code-signed, so SmartScreen warns on first start
("More info" → "Run anyway"). The installer id stays `io.github.ytmusium`
(the app's old name), so new versions install over old ones.

On Windows, Discord is reached through its named pipes and Windows 11 22H2+
draws the blur itself (`backgroundMaterial: 'acrylic'`); older Windows gets
the translucent window without blur.

**GitHub.** The Build workflow (`.github/workflows/build.yml`) tests, then
builds the AppImage on Ubuntu and the installer on Windows. Run it by hand
(Actions → Build → Run workflow) to get both as artifacts; push a tag
`v<version>` matching package.json to also publish them as a release:

```sh
npm version 0.3.0 --no-git-tag-version   # then commit
git tag v0.3.0 && git push origin main v0.3.0
```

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
  Tests get no tray unless `UMUSIC_TRAY=1`.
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
  session, deletes the profile and reloads. It uses an installed Firefox, LibreWolf,
  Zen, Waterfox or Floorp (`UMUSIC_FIREFOX` picks one); with none, it fetches
  Firefox ESR from Mozilla into a temporary folder (`src/firefoxfetch.js`:
  checked against Mozilla's SHA512SUMS, unpacked by the installer's own
  `/ExtractDir` on Windows and by tar on Linux, updates and telemetry off
  through `policies.json`), shows the download in the card, and deletes it
  when the sign-in is over.
- **Links** outside YouTube and Google sign-in open in the default browser.

## Blur behind the window

Blur is the compositor's job, and no standard way to ask for it reaches
Electron, so the app only makes itself recognisable (window class / app id
`umusic`) and the settings panel says how to get blur on the
desktop at hand (`src/desktop.js`):

- **KDE Plasma** — the [Better Blur DX](https://github.com/xarblu/kwin-effects-better-blur-dx)
  effect (AUR `kwin-effects-better-blur-dx`). It replaces KWin's own Blur, so
  turn that off. In `~/.config/kwinrc`:

  ```ini
  [Plugins]
  blurEnabled=false
  better_blur_dxEnabled=true

  [Effect-better-blur-dx]
  WindowClasses=umusic
  BlurMatching=true
  BlurNonMatching=false
  CornerRadius=12
  ```

  It only loads with the exact KWin it was built for: rebuild it after
  Plasma updates.
- **GNOME** — the Blur my Shell extension, *Applications* blur, with the
  window `umusic` added.
- **Hyprland** — blurs translucent windows when `decoration:blur:enabled` is on.
- **SwayFX** — `blur enable` and a rule for app_id `umusic`
  (plain Sway has no blur).

Without blur, lower the transparency in the settings so text stays readable.

## Tests

```sh
npm test
```

`UMUSIC_TEST=1` opens the DevTools protocol on port 9555 (or
`UMUSIC_DEBUG_PORT`) and leaves Discord alone (`UMUSIC_DISCORD=1` to
show statuses anyway); `UMUSIC_DATA=<dir>` keeps a test's data elsewhere; `UMUSIC_HIDDEN=1`
never shows the window and `UMUSIC_OFFSCREEN=1` draws it off screen, so it
can still be clicked and photographed over the DevTools protocol.
