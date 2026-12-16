'use strict';
// Talks to a paired phone: one request, one answer, optionally a file each way.
const net = require('net');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { FRAME, deriveKey, SocketReader, FrameWriter, FrameReader } = require('./crypto');

const ZERO = '0000000000000000';

/**
 * header: {op, ...}. opts: {bodyPath, skip, saveTo, onBytes, signal}.
 * Resolves to the answer ({ok, ...}); problems come back as {ok:false, error, unreachable?, hungup?}.
 */
async function exchange(secret, pidHex, host, port, header, opts = {}) {
  const sock = new net.Socket({ highWaterMark: 1 << 20 });
  const onBytes = opts.onBytes || (() => {});
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => { sock.destroy(); const e = new Error('timed out'); e.code = 'ETIMEDOUT'; rej(e); }, opts.connect || 6000);
      sock.once('error', (e) => { clearTimeout(t); rej(e); });
      sock.connect(port, host, () => { clearTimeout(t); res(); });
    });
    sock.setTimeout(opts.idle || 60000, () => sock.destroy(new Error('The other side did not answer.')));
    sock.setNoDelay(true);
    const salt = crypto.randomBytes(16);
    sock.write(Buffer.concat([Buffer.from(pidHex, 'hex'), salt]));
    const key = deriveKey(secret, salt);
    const w = new FrameWriter(sock, key, 0);
    const r = new FrameReader(new SocketReader(sock), key, 1);
    const h = { ...header, ts: Date.now() };

    // Carrying on a download that was cut off.
    let partFile = null; let infoFile = null;
    if (opts.saveTo && (h.op === 'get' || h.op === 'pull')) {
      partFile = opts.saveTo + '.part'; infoFile = opts.saveTo + '.part.info';
      try {
        const bits = fs.readFileSync(infoFile, 'utf8').split(':');
        const st = fs.statSync(partFile);
        if (bits.length === 2 && /^\d+$/.test(bits[0]) && /^\d+$/.test(bits[1])) { h.from = st.size; h.xs = Number(bits[0]); h.xm = Number(bits[1]); }
        else throw new Error('x');
      } catch (e) { try { fs.rmSync(partFile, { force: true }); fs.rmSync(infoFile, { force: true }); } catch (e2) { /* ignore */ } }
    }

    await w.json(h);
    if (opts.bodyPath) {
      const fd = fs.createReadStream(opts.bodyPath, { start: Math.max(0, opts.skip || 0), highWaterMark: 1 << 20 });
      for await (const chunk of fd) {
        for (let o = 0; o < chunk.length; o += FRAME) { const piece = chunk.subarray(o, o + FRAME); await w.write(piece); onBytes(piece.length); }
      }
    }
    if (opts.bodyZeros) { // speed test: throw-away data
      const z = Buffer.alloc(FRAME);
      for (let left = opts.bodyZeros; left > 0; left -= FRAME) await w.write(left >= FRAME ? z : z.subarray(0, left));
    }
    await w.end();
    const resp = await r.json();
    if (opts.discard && resp.ok) { // speed test: count what arrives
      let n = 0; for (;;) { const b = await r.read(); if (b.length === 0) break; n += b.length; }
      resp.got = n; return resp;
    }

    if (resp.ok && (opts.collect || opts.sink)) {
      // Small pictures (collect) or part of a file handed on piece by piece (sink returns false to stop early).
      const parts = [];
      for (;;) {
        const b = await r.read(); if (b.length === 0) break;
        if (opts.sink) { if ((await opts.sink(b)) === false) return resp; } else parts.push(b);
      }
      if (opts.collect) resp.data = Buffer.concat(parts);
    } else if (opts.saveTo && resp.ok) {
      const dest = opts.saveTo;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const part = dest + '.part';
      const from = resp.from || 0;
      let append = false;
      try { append = from > 0 && fs.statSync(part).size === from; } catch (e) { append = false; }
      if (!append) fs.rmSync(part, { force: true });
      try { fs.writeFileSync(dest + '.part.info', `${resp.size || 0}:${resp.mt || 0}`); } catch (e) { /* ignore */ }
      if (append) onBytes(from);
      const fo = fs.createWriteStream(part, { flags: append ? 'a' : 'w' });
      try {
        for (;;) {
          const b = await r.read();
          if (b.length === 0) break;
          if (!fo.write(b)) await new Promise((res) => fo.once('drain', res));
          onBytes(b.length);
        }
      } finally { await new Promise((res) => fo.end(res)); }
      if (resp.size > 0 && fs.statSync(part).size !== resp.size) return { ok: false, error: 'The file did not arrive completely.', unreachable: true };
      fs.rmSync(dest + '.part.info', { force: true });
      fs.rmSync(dest, { force: true });
      fs.renameSync(part, dest);
      resp.path = dest;
    } else if (resp.ok && resp.item) {
      // A text item pulled from the phone: collect it in memory.
      const parts = [];
      for (;;) { const b = await r.read(); if (b.length === 0) break; parts.push(b); }
      resp.text = Buffer.concat(parts).toString('utf8');
    } else {
      await r.drain();
    }
    return resp;
  } catch (e) {
    if (/Unsupported state|auth/i.test(String(e.message))) return { ok: false, error: 'The phone did not accept this connection. Pair again.', hungup: true };
    if (e.code === 'ECONNREFUSED' || e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH') return { ok: false, error: 'Could not reach the phone. Check that it is on the same Wi-Fi.', unreachable: true };
    if (e.code === 'ETIMEDOUT') return { ok: false, error: 'The phone did not answer.', unreachable: true };
    if (e.code === 'EOF') return { ok: false, error: 'The phone closed the connection.', unreachable: true, hungup: true };
    return { ok: false, error: e.message || 'The connection failed.', unreachable: true };
  } finally { sock.destroy(); }
}

/** Joins a phone that is showing a pairing code. Resolves to {ok, pid, secret(Buffer), name}. */
async function pairJoin(code, host, port, myName, kind) {
  const { codeSecret } = require('./crypto');
  const r = await exchange(codeSecret(code), ZERO, host, port, { op: 'pair', name: String(myName).slice(0, 40), kind: kind === 'pc' ? 'pc' : 'phone' });
  if (r.ok) r.secret = Buffer.from(r.secret, 'base64');
  return r;
}

module.exports = { exchange, pairJoin, ZERO };
