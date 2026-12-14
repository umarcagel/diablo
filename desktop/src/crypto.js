'use strict';
// Same sealed-frame format as the phones (modules/diablo-link LinkCrypto.kt): AES-256-GCM, 4-byte length + ciphertext||tag.
const crypto = require('crypto');

const FRAME = 65536;
const MAX_FRAME = FRAME + 16;

/** A fresh key per connection: HMAC-SHA256(secret, "diablo-link-v1" || salt). */
function deriveKey(secret, salt) {
  return crypto.createHmac('sha256', secret).update('diablo-link-v1').update(salt).digest();
}

/** The pairing code turns into the temporary shared secret. */
function codeSecret(code) {
  const clean = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update('diablo-pair-v1:' + clean).digest();
}

function nonce(dir, counter) {
  const b = Buffer.alloc(12);
  b.writeInt32BE(dir, 0);
  b.writeBigUInt64BE(counter, 4);
  return b;
}

/** Reads exact byte counts from a socket. */
class SocketReader {
  constructor(sock) {
    this.sock = sock;
    this.ended = false;
    this.err = null;
    this.wake = null;
    sock.on('end', () => { this.ended = true; this._poke(); });
    sock.on('close', () => { this.ended = true; this._poke(); });
    sock.on('error', (e) => { this.err = e; this.ended = true; this._poke(); });
    sock.on('readable', () => this._poke());
  }
  _poke() { const w = this.wake; this.wake = null; if (w) w(); }
  async readN(n) {
    if (n === 0) return Buffer.alloc(0);
    for (;;) {
      const b = this.sock.read(n);
      if (b) return b;
      if (this.err) throw this.err;
      if (this.ended) {
        // read(n) returns null while fewer than n bytes are buffered, even at the end
        const rest = this.sock.read();
        if (rest && rest.length >= n) { this.sock.unshift(rest.subarray(n)); return rest.subarray(0, n); }
        const e = new Error('The other side closed the connection.'); e.code = 'EOF'; throw e;
      }
      await new Promise((res) => { this.wake = res; });
    }
  }
}

class FrameWriter {
  constructor(sock, key, dir) { this.sock = sock; this.key = key; this.dir = dir; this.counter = 0n; }
  async write(data) {
    const c = crypto.createCipheriv('aes-256-gcm', this.key, nonce(this.dir, this.counter++), { authTagLength: 16 });
    const ct = Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
    const head = Buffer.alloc(4);
    head.writeInt32BE(ct.length, 0);
    const ok = this.sock.write(Buffer.concat([head, ct]));
    if (!ok) await new Promise((res, rej) => { const done = () => { this.sock.off('error', fail); res(); }; const fail = (e) => { this.sock.off('drain', done); rej(e); }; this.sock.once('drain', done); this.sock.once('error', fail); });
  }
  async json(o) { await this.write(Buffer.from(JSON.stringify(o), 'utf8')); }
  async end() { await this.write(Buffer.alloc(0)); }
}

class FrameReader {
  constructor(reader, key, dir) { this.r = reader; this.key = key; this.dir = dir; this.counter = 0n; }
  /** The next frame's plain bytes. Empty = message ended. A bad or tampered frame throws. */
  async read() {
    const len = (await this.r.readN(4)).readInt32BE(0);
    if (len < 16 || len > MAX_FRAME) throw new Error('Bad data from the other side.');
    const ct = await this.r.readN(len);
    const d = crypto.createDecipheriv('aes-256-gcm', this.key, nonce(this.dir, this.counter++), { authTagLength: 16 });
    d.setAuthTag(ct.subarray(len - 16));
    return Buffer.concat([d.update(ct.subarray(0, len - 16)), d.final()]);
  }
  async json() { return JSON.parse((await this.read()).toString('utf8')); }
  async drain() { while ((await this.read()).length > 0) { /* skip */ } }
}

module.exports = { FRAME, deriveKey, codeSecret, SocketReader, FrameWriter, FrameReader };
