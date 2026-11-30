// Discord Rich Presence through the Discord client's local IPC socket. The
// client keeps one activity set; it connects when there is something to show
// and reconnects on its own when Discord starts or restarts.
'use strict';

const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');

// The Discord application "YouTube Music"; its name is what Discord shows
// after "Listening to".
const APP_ID = '1576041107874127933';

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const RETRY_MS = 15000;

function encode(op, payload) {
  const data = Buffer.from(JSON.stringify(payload));
  const buf = Buffer.alloc(8 + data.length);
  buf.writeUInt32LE(op, 0);
  buf.writeUInt32LE(data.length, 4);
  data.copy(buf, 8);
  return buf;
}

// Splits a byte stream into frames; returns the frames and what is left over.
function decode(buf) {
  const frames = [];
  while (buf.length >= 8) {
    const len = buf.readUInt32LE(4);
    if (len > 1 << 20) throw new Error(`frame too large: ${len}`);
    if (buf.length < 8 + len) break;
    frames.push({ op: buf.readUInt32LE(0), data: JSON.parse(buf.subarray(8, 8 + len).toString()) });
    buf = buf.subarray(8 + len);
  }
  return { frames, rest: buf };
}

function socketPaths(env = process.env, platform = process.platform) {
  // On Windows Discord listens on named pipes, not Unix sockets.
  if (platform === 'win32') return Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`);
  const dirs = ['XDG_RUNTIME_DIR', 'TMPDIR', 'TMP', 'TEMP'].map(k => env[k]).filter(Boolean);
  dirs.push('/tmp');
  const out = [];
  for (const dir of dirs) {
    for (const sub of ['', 'app/com.discordapp.Discord', 'snap.discord', '.flatpak/dev.vencord.Vesktop/xdg-run']) {
      for (let i = 0; i < 10; i++) out.push(path.join(dir, sub, `discord-ipc-${i}`));
    }
  }
  return out;
}

class Discord {
  constructor({ appId = APP_ID, log = () => {}, paths = socketPaths } = {}) {
    this.appId = appId;
    this.log = log;
    this.paths = paths;
    this.sock = null;
    this.connecting = null;
    this.want = null; // the activity to show; null clears it
    this.timer = setInterval(() => this.sync(), RETRY_MS);
    this.timer.unref();
  }

  // Replaces the shown activity; null clears it. Never blocks on Discord.
  set(activity) {
    this.want = activity;
    this.sync();
  }

  async sync() {
    if (!this.sock) {
      if (!this.want) return; // nothing to show, no need to connect
      if (!this.connecting) this.connecting = this.connect().finally(() => { this.connecting = null; });
      await this.connecting;
      if (!this.sock) return;
    }
    this.send(this.want);
  }

  send(activity) {
    try {
      this.sock.write(encode(OP_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity },
        nonce: crypto.randomUUID(),
      }));
    } catch (err) {
      this.log(`discord: ${err.message}`);
      this.drop();
    }
  }

  async connect() {
    for (const p of this.paths()) {
      const sock = await this.tryPath(p);
      if (sock) {
        this.log(`discord: connected via ${p}`);
        this.sock = sock;
        return;
      }
    }
  }

  // Connects to one socket and completes the handshake, or resolves null.
  tryPath(p) {
    return new Promise(resolve => {
      const sock = net.createConnection(p);
      let buf = Buffer.alloc(0);
      let ready = false;
      const fail = () => { if (!ready) { sock.destroy(); resolve(null); } };
      const timeout = setTimeout(fail, 3000);
      sock.on('error', fail);
      sock.on('connect', () => sock.write(encode(OP_HANDSHAKE, { v: 1, client_id: this.appId })));
      sock.on('data', chunk => {
        let frames;
        try {
          ({ frames, rest: buf } = decode(Buffer.concat([buf, chunk])));
        } catch (err) {
          this.log(`discord: ${err.message}`);
          return sock.destroy();
        }
        for (const { op, data } of frames) {
          if (!ready) {
            if (op === OP_CLOSE || data.evt !== 'READY') {
              this.log(`discord: handshake refused: ${data.message} (code ${data.code})`);
              clearTimeout(timeout);
              return fail();
            }
            ready = true;
            clearTimeout(timeout);
            resolve(sock);
          } else if (data.evt === 'ERROR') {
            this.log(`discord error: ${JSON.stringify(data.data)}`);
          }
        }
      });
      sock.on('close', () => { if (ready && this.sock === sock) this.drop(); });
    });
  }

  drop() {
    if (this.sock) this.sock.destroy();
    this.sock = null;
  }

  // Clears the activity and disconnects.
  close() {
    clearInterval(this.timer);
    if (this.sock) {
      try { this.sock.write(encode(OP_FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid }, nonce: crypto.randomUUID() })); } catch (_) {}
      this.sock.end();
      this.sock = null;
    }
  }
}

// DiscordSwitch passes activities on to a client while on. It remembers the
// latest one, so turning it on shows the current track at once; turning it
// off clears the status.
class DiscordSwitch {
  constructor(client, on = true) {
    this.client = client;
    this.on = on;
    this.last = null;
  }

  set(activity) {
    this.last = activity;
    if (this.on) this.client.set(activity);
  }

  enable(on) {
    if (on === this.on) return;
    this.on = on;
    this.client.set(on ? this.last : null);
  }
}

module.exports = { Discord, DiscordSwitch, APP_ID, encode, decode, socketPaths };
