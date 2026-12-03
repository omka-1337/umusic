// Run in the page's own world as it starts, before YouTube Music's scripts
// (the preload hands it over with the styles, boot:get).
//
// Music made for kids: YouTube's player response says the miniplayer may
// only pause it (playabilityStatus.miniplayer.miniplayerRenderer.playbackMode
// PLAYBACK_MODE_PAUSED_ONLY), so minimising the player page stopped the
// song with "Miniplayer is turned off for content made for kids". The
// response is rewritten to allow it, as for any other song.
(() => {
  if (window.__umusicMainWorld) return;
  window.__umusicMainWorld = true;

  const PLAYER = /\/youtubei\/v1\/player(?:\?|$)/;
  const fetch0 = window.fetch;
  window.fetch = async function (input) {
    const res = await fetch0.apply(this, arguments);
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (!PLAYER.test(url) || !res.ok) return res;
    try {
      const body = await res.clone().json();
      const mini = body && body.playabilityStatus && body.playabilityStatus.miniplayer &&
        body.playabilityStatus.miniplayer.miniplayerRenderer;
      if (!mini || mini.playbackMode === 'PLAYBACK_MODE_ALLOW') return res;
      mini.playbackMode = 'PLAYBACK_MODE_ALLOW';
      return new Response(JSON.stringify(body), { status: res.status, statusText: res.statusText, headers: res.headers });
    } catch (_) {
      return res;
    }
  };
})();
