// Run in the page's main world (webContents.executeJavaScript) after the
// language in PREF changed: switches the open YouTube Music page to it
// without a reload, so the music keeps playing. Resolves { hl, replaced };
// throws when any part YouTube Music is built from is not where it was, and
// the app then reloads the page instead.
//
// - Its own words (buttons, tooltips, the search box) come from a message
//   dictionary sent with the page: the page is fetched again in the new
//   language, its dictionary replaces the old, and every text shown from the
//   old one is swapped for the new one's.
// - The sidebar comes from the "guide" request: fetched in the new language,
//   matched entry by entry.
// - Everything else is asked for with the page's language (ytcfg HL and the
//   request context): set to the new one, and the page on show opened again
//   (inside the app, no reload) to come back in it.
(async () => {
  const yt = window.yt;
  const cfg = window.ytcfg;
  if (!yt || !yt.msgs_ || !cfg || !cfg.get('INNERTUBE_CONTEXT')) throw new Error('page not ready');

  // The page in the new language: its language and its message dictionary.
  const html = await (await fetch('/', { credentials: 'include' })).text();
  const hl = (html.match(/"HL":"([^"]+)"/) || [])[1];
  if (!hl) throw new Error('no language in the page');
  const call = html.indexOf('setMessage(');
  if (call < 0) throw new Error('no messages in the page');
  const msgs = JSON.parse(readObject(html, call + 'setMessage('.length));

  // Old text → new text, for what is on show already.
  const swap = new Map();
  for (const [key, text] of Object.entries(msgs)) {
    const old = yt.msgs_[key];
    if (typeof old === 'string' && typeof text === 'string' && old !== text && !old.includes('$') && !swap.has(old)) {
      swap.set(old, text);
    }
  }

  // From now on everything YouTube Music asks for comes in hl.
  Object.assign(yt.msgs_, msgs);
  const context = JSON.parse(JSON.stringify(cfg.get('INNERTUBE_CONTEXT')));
  context.client.hl = hl;
  cfg.set('INNERTUBE_CONTEXT', context);
  cfg.set('HL', hl);
  cfg.set('INNERTUBE_CONTEXT_HL', hl);
  document.documentElement.lang = hl;

  // The sidebar, entry by entry.
  const key = cfg.get('INNERTUBE_API_KEY');
  const res = await fetch(`/youtubei/v1/guide?prettyPrint=false${key ? `&key=${key}` : ''}`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ context }),
  });
  if (res.ok) {
    const guide = await res.json();
    // Side by side with the sidebar on show (the sign-in note and the like),
    // pairing texts only within the same item.
    const app = document.querySelector('ytmusic-app');
    if (app && app.guideData) pairTexts(app.guideData, guide, swap);
    const titles = new Map();
    const walk = o => {
      if (!o || typeof o !== 'object') return;
      const g = o.guideEntryRenderer;
      const id = g && g.navigationEndpoint && g.navigationEndpoint.browseEndpoint && g.navigationEndpoint.browseEndpoint.browseId;
      if (id && g.formattedTitle && g.formattedTitle.runs) titles.set(id, g.formattedTitle.runs.map(r => r.text).join(''));
      for (const k in o) walk(o[k]);
    };
    walk(guide);
    for (const entry of document.querySelectorAll('ytmusic-guide-entry-renderer')) {
      const ep = entry.data && entry.data.navigationEndpoint;
      const id = ep && ep.browseEndpoint && ep.browseEndpoint.browseId;
      const title = entry.querySelector('.title');
      const old = title && title.textContent.trim();
      if (id && old && titles.has(id) && titles.get(id) !== old && !swap.has(old)) swap.set(old, titles.get(id));
    }
  }

  // Swap the texts in the parts that stay: the top bar, the sidebars and the
  // player bar (text, tooltips, labels, the search box's placeholder).
  let replaced = 0;
  const roots = document.querySelectorAll('ytmusic-nav-bar, tp-yt-app-drawer, #mini-guide, ytmusic-guide-renderer, ytmusic-player-bar');
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const s = t.nodeValue.trim();
      if (s && swap.has(s)) { t.nodeValue = t.nodeValue.replace(s, swap.get(s)); replaced++; }
    }
    for (const el of [root, ...root.querySelectorAll('*')]) {
      for (const attr of ['title', 'aria-label', 'placeholder']) {
        const v = el.getAttribute(attr);
        if (v && swap.has(v)) { el.setAttribute(attr, swap.get(v)); replaced++; }
      }
    }
  }

  // The page on show, opened again inside the app to come back in hl.
  const app = document.querySelector('ytmusic-app');
  const main = app && app.navigator && app.navigator.store && app.navigator.store.getState().navigation.mainContent;
  const endpoint = main && main.endpoint;
  const kind = endpoint && { '/browse': 'browseEndpoint', '/search': 'searchEndpoint' }[innertubePath(endpoint)];
  if (kind && endpoint.data) {
    app.dispatchEvent(new CustomEvent('yt-navigate', {
      bubbles: true, composed: true, detail: { endpoint: { [kind]: endpoint.data } },
    }));
  }
  return { hl, replaced };

  // pairTexts walks two responses of the same shape together and adds each
  // text that differs to swap, skipping items that lead somewhere else (a
  // signed-in sidebar has entries a signed-out one has not).
  function pairTexts(a, b, out) {
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return;
    if (a.navigationEndpoint || b.navigationEndpoint) {
      if (endpointKey(a.navigationEndpoint) !== endpointKey(b.navigationEndpoint)) return;
    }
    for (const k of Object.keys(a)) {
      if (!(k in b)) continue;
      const x = a[k];
      const y = b[k];
      if ((k === 'text' || k === 'simpleText' || k === 'label') && typeof x === 'string' && typeof y === 'string') {
        if (x !== y && x.trim() && !out.has(x.trim())) out.set(x.trim(), y.trim());
      } else pairTexts(x, y, out);
    }
  }

  function endpointKey(ep) {
    return JSON.stringify(ep || null, (k, v) => (k === 'clickTrackingParams' ? undefined : v));
  }

  // readObject returns the JSON object starting at i, strings minded.
  function readObject(text, i) {
    if (text[i] !== '{') throw new Error('messages not an object');
    let depth = 0;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (c === '"') {
        for (j++; text[j] !== '"'; j++) if (text[j] === '\\') j++;
      } else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) return text.slice(i, j + 1);
    }
    throw new Error('messages cut short');
  }

  // The endpoint's request path (its property's name is minified and changes
  // between YouTube Music builds).
  function innertubePath(ep) {
    for (const k of Object.keys(ep)) if (/innertubePath$/.test(k) && typeof ep[k] === 'string') return ep[k];
    return '';
  }
})();
