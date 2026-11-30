// Ad blocking with Ghostery's adblocker, which reads the same filter lists as
// uBlock Origin (EasyList and uBlock's own, YouTube scriptlets included). The
// engine is cached on disk and rebuilt from the latest lists every few days;
// turning it on or off takes effect at once, no restart.
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const REFRESH_MS = 3 * 24 * 60 * 60 * 1000;

class Adblock {
  constructor({ dir, log = () => {}, debug = false }) {
    this.cache = path.join(dir, 'adblock-engine.bin');
    this.log = log;
    this.debug = debug;
    this.blocker = null;
    this.loading = null;
  }

  // load builds the engine once: from the cache while it is fresh, else from
  // the lists online (falling back to a stale cache when offline).
  load() {
    if (!this.loading) {
      this.loading = this.build().catch(err => { this.loading = null; throw err; });
    }
    return this.loading;
  }

  async build() {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron');
    let fresh = false;
    try {
      const st = await fs.stat(this.cache);
      fresh = Date.now() - st.mtimeMs < REFRESH_MS;
    } catch (_) {}
    if (!fresh) {
      try {
        // No cache passed: always fetch, then save it ourselves.
        const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
        await fs.mkdir(path.dirname(this.cache), { recursive: true });
        await fs.writeFile(this.cache, blocker.serialize());
        this.log('adblock: filter lists updated');
        return (this.blocker = blocker);
      } catch (err) {
        this.log(`adblock: update failed, using the cached lists: ${err.message}`);
      }
    }
    const blocker = ElectronBlocker.deserialize(await fs.readFile(this.cache));
    return (this.blocker = blocker);
  }

  // watch logs what the engine does, ten seconds at a time (tests only).
  watch(blocker) {
    const counts = {};
    for (const ev of ['request-blocked', 'request-redirected', 'script-injected', 'style-injected']) {
      blocker.on(ev, () => { counts[ev] = (counts[ev] || 0) + 1; });
    }
    setInterval(() => {
      if (Object.keys(counts).length) this.log(`adblock events: ${JSON.stringify(counts)}`);
      for (const k of Object.keys(counts)) delete counts[k];
    }, 10000).unref();
  }

  // set turns blocking on or off for session.
  async set(session, on) {
    if (on) {
      const blocker = await this.load();
      if (this.debug && !this.watched) { this.watched = true; this.watch(blocker); }
      if (!blocker.isBlockingEnabled(session)) blocker.enableBlockingInSession(session);
    } else if (this.blocker && this.blocker.isBlockingEnabled(session)) {
      this.blocker.disableBlockingInSession(session);
    }
  }
}

module.exports = { Adblock };
