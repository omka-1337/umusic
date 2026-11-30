// Evaluated in YouTube Music's own world once a second by the main process
// (webContents.executeJavaScript); the value of the last expression is the
// result. It reads the player and marks the sidebar's Library entries, whose
// data only this world can see, for the preload to put Settings below them.
//
// Everything about the track comes from the player API, whose title, id,
// position and length always agree. The <video> element and the media session
// do not: around a track change they show the old title with the new position
// for a moment, and during an ad the ad's length. The media session gives
// only the album and the cover, and only once its title matches.
(() => {
  const PLAYING = 1, PAUSED = 2, BUFFERING = 3;

  for (const e of document.querySelectorAll('ytmusic-guide-entry-renderer')) {
    let id = null;
    try { id = e.data.navigationEndpoint.browseEndpoint.browseId; } catch (_) {}
    e.toggleAttribute('ytmusium-library', id === 'FEmusic_library_landing');
  }

  // { track } with a track, or null for nothing to show (or an ad);
  // { skip: true } for a moment of change that should not be reported.
  // meta (id, title, artist, album, duration) comes along whenever the player
  // knows the song, playing or not, for looking up its lyrics; sure says the
  // media session agrees on it, so the artist is the artist and not the
  // uploading channel.
  const read = () => {
    const player = document.getElementById('movie_player');
    if (!player || typeof player.getVideoData !== 'function') return { track: null };
    if (player.classList.contains('ad-showing')) return { track: null };
    const vd = player.getVideoData() || {};
    const duration = player.getDuration();
    const known = vd.video_id && vd.title && duration > 0;
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    const sameTrack = known && md && md.title === vd.title;
    const meta = known ? {
      id: vd.video_id, title: vd.title, duration,
      artist: (sameTrack && md.artist) || vd.author || '',
      album: (sameTrack && md.album) || '',
      sure: Boolean(sameTrack),
    } : undefined;
    const state = player.getPlayerState();
    if (!known || (state !== PLAYING && state !== PAUSED && state !== BUFFERING)) return { skip: true, meta };
    const width = a => parseInt(String(a.sizes || '').split('x')[0], 10) || 0;
    const art = sameTrack ? [...(md.artwork || [])].sort((a, b) => width(b) - width(a))[0] : null;
    return {
      meta,
      track: {
        id: meta.id, title: meta.title, artist: meta.artist, album: meta.album, duration,
        art: art ? art.src : '', playing: state !== PAUSED, position: player.getCurrentTime(),
      },
    };
  };
  try { return read(); } catch (_) { return { track: null }; }
})()
