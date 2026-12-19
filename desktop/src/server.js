'use strict';
const battery = require('./battery');
// Listens for the user's paired phones. Unknown phones, wrong keys and replayed requests are dropped silently.
const net = require('net');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { FRAME, deriveKey, SocketReader, FrameWriter, FrameReader } = require('./crypto');
const { safeName, safeRel } = require('./names');
const { TCP_PORT } = require('./discovery');

const SKEW_MS = 15 * 60 * 1000;
const PC_VERSION_CODE = 9999999; // never older than a phone's Diablo, so phones do not offer this PC an APK
const TID = /^[0-9a-f]{8,32}$/;

function uniqueFile(dir, name) {
  let f = path.join(dir, name);
  if (!fs.existsSync(f)) return f;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 1; ; i++) { f = path.join(dir, `${base} (${i})${ext}`); if (!fs.existsSync(f)) return f; }
}

const IMAGES = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'bmp']);
const VIDEOS = new Set(['mp4', 'mkv', 'mov', 'avi', '3gp', 'webm']);
const AUDIO = new Set(['mp3', 'm4a', 'wav', 'ogg', 'flac', 'aac', 'opus']);

/**
 * ctx: {config, version, onReceived(info), onItem(info), onBusy(state), outbox: {pending(pid), entry(pid,id), complete(pid,id)}, roots()}
 */
function createServer(ctx) {
  const seen = new Map();
  let server = null;
  let port = 0;

  function receiveDirFor(name, rel) {
    const base = ctx.config.receiveDir;
    let dir = base;
    if (ctx.config.data.sort && safeRel(rel).length === 0) {
      const ext = name.split('.').pop().toLowerCase();
      dir = path.join(base, IMAGES.has(ext) ? 'Pictures' : VIDEOS.has(ext) ? 'Videos' : AUDIO.has(ext) ? 'Music' : 'Other');
    }
    const parts = safeRel(rel);
    if (parts.length) dir = path.join(base, ...parts);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  function allowedPath(p) {
    try {
      const real = fs.realpathSync(p);
      for (const root of ctx.roots()) {
        let rr; try { rr = fs.realpathSync(root); } catch (e) { continue; }
        const rel = path.relative(rr, real);
        if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return real;
      }
    } catch (e) { /* not there */ }
    return null;
  }

  async function handle(sock) {
    sock.setNoDelay(true);
    sock.setTimeout(60000, () => sock.destroy());
    const reader = new SocketReader(sock);
    let w = null; let pairSock = false;
    try {
      const head = await reader.readN(24);
      const pid = head.subarray(0, 8).toString('hex');
      const salt = head.subarray(8);
      const isPair = pid === '0000000000000000';
      const secret = isPair ? (ctx.pairingSecret ? ctx.pairingSecret() : null) : ctx.config.secretFor(pid);
      if (!secret) { sock.destroy(); return; }
      pairSock = isPair;
      const key = deriveKey(secret, salt);
      const r = new FrameReader(reader, key, 0);
      w = new FrameWriter(sock, key, 1);
      const h = await r.json();
      const now = Date.now();
      const skew = now - (h.ts || 0);
      const reply = async (o) => { await w.json(o); await w.end(); };
      if (Math.abs(skew) > SKEW_MS) { await r.drain().catch(() => {}); await reply({ ok: false, soft: true, error: `The clocks differ by ${Math.round(Math.abs(skew) / 60000)} minutes. Set both to automatic date and time.` }); return; }
      const sid = salt.toString('hex');
      for (const [k, t] of seen) if (now - t > 2 * SKEW_MS + 60000) seen.delete(k);
      if (seen.has(sid)) { sock.destroy(); return; }
      seen.set(sid, now);
      const from = isPair ? '' : ctx.config.peerName(pid);
      if (!isPair && ctx.onContact) ctx.onContact(pid);
      // Every contact from a paired device tells us where it is right now.
      if (!isPair) { try { const ra = String(sock.remoteAddress || '').replace(/^::ffff:/, ''); const pe = ctx.config.peer(pid); if (pe && /^\d{1,3}(\.\d{1,3}){3}$/.test(ra) && !ra.startsWith('127.') && pe.host !== ra) ctx.config.setHost(pid, ra, pe.port || 8765); } catch (e) { /* ignore */ } }
      if (isPair && h.op !== 'pair') { await r.drain().catch(() => {}); await reply({ ok: false, error: 'Not in pairing mode.' }); return; }
      const fail = (why, soft) => reply({ ok: false, error: why, soft: !!soft });
      switch (h.op) {
        case 'pair': {
          await r.drain();
          const newPid = crypto.randomBytes(8).toString('hex');
          const sec = crypto.randomBytes(32);
          const name = String(h.name || 'Phone').slice(0, 40) || 'Phone';
          const kind = h.kind === 'pc' ? 'pc' : 'phone';
          ctx.config.addPeer(newPid, sec, name, sock.remoteAddress ? sock.remoteAddress.replace(/^::ffff:/, '') : '', 0, kind);
          await reply({ ok: true, name: ctx.config.name, pid: newPid, secret: sec.toString('base64'), kind: 'pc' });
          if (ctx.onPaired) ctx.onPaired({ pid: newPid, name, kind });
          break;
        }
        case 'addrs': {
          await r.drain();
          const list = ctx.config.peerIds().map((id) => { const p = ctx.config.peer(id); return p && p.host ? { pid: id, host: p.host, port: p.port || 8765, at: 0 } : null; }).filter(Boolean);
          await reply({ ok: true, addrs: list });
          break;
        }
        case 'hello': {
          await r.drain();
          let free = -1; try { const s = fs.statfsSync(ctx.config.receiveDir || '.'); free = Number(s.bavail) * Number(s.bsize); } catch (e) { /* ignore */ }
          const bt = await battery.read().catch(() => ({ bat: -1, chg: false }));
          await reply({ ok: true, name: ctx.config.name, v: PC_VERSION_CODE, ver: 'Windows ' + ctx.version, free, bat: bt.bat, chg: bt.chg, kind: 'pc' });
          break;
        }
        case 'item': {
          await r.drain();
          if (ctx.onItem) ctx.onItem({ from, pid, kind: String(h.kind || 'text').slice(0, 12), title: String(h.title || '').slice(0, 200), text: String(h.text || '').slice(0, 200000) });
          await reply({ ok: true });
          break;
        }
        case 'command': {
          await r.drain();
          const out = ctx.onCommand ? await ctx.onCommand({ from, pid, text: String(h.text || '').slice(0, 300) }) : { ok: false, error: 'This PC cannot take commands.' };
          await reply(out);
          break;
        }
        case 'rinput': case 'rscreen': {
          await r.drain();
          await reply(ctx.onRemote ? await ctx.onRemote({ from, pid, op: h.op, h }) : { ok: false, error: 'This PC cannot be used like that.' });
          break;
        }
        case 'psearch': case 'nsinfo': case 'llm': {
          await r.drain();
          await reply(ctx.onAsk ? await ctx.onAsk({ from, pid, op: h.op, h }) : { ok: false, error: 'This PC cannot do that.' });
          break;
        }
        case 'ring': { await r.drain(); if (ctx.onRing) ctx.onRing({ from, pid }); await reply({ ok: true }); break; }
        case 'have': {
          await r.drain();
          const clean = safeName(h.name || 'file');
          const dir = receiveDirFor(clean, h.rel);
          const p = TID.test(h.tid || '') ? path.join(dir, `.dl-${h.tid}.part`) : null;
          let have = 0; try { if (p) have = fs.statSync(p).size; } catch (e) { have = 0; }
          await reply({ ok: true, have });
          break;
        }
        case 'put': {
          if (!ctx.config.receiveDir) { await r.drain().catch(() => {}); await fail('This PC has no folder for received files yet. Choose one in Diablo on the PC.', true); return; }
          const clean = safeName(h.name || 'file');
          const dir = receiveDirFor(clean, h.rel);
          const dest = uniqueFile(dir, clean);
          const tid = TID.test(h.tid || '') ? h.tid : null;
          const part = tid ? path.join(dir, `.dl-${tid}.part`) : dest + '.part';
          const declared = Number(h.size) || 0;
          const resumeAt = Number(h.from) || 0;
          let partSize = -1; try { partSize = fs.statSync(part).size; } catch (e) { partSize = -1; }
          const append = !!tid && resumeAt > 0 && partSize === resumeAt;
          if (declared > 0) {
            try { const s = fs.statfsSync(dir); const free = Number(s.bavail) * Number(s.bsize); if (free < declared - (append ? resumeAt : 0) + 10 * 1048576) { await r.drain().catch(() => {}); await fail(`${ctx.config.name} has only ${Math.floor(free / 1048576)} MB free.`, true); return; } } catch (e) { /* cannot tell: carry on */ }
          }
          let fo; try { fo = fs.createWriteStream(part, { flags: append ? 'a' : 'w' }); } catch (e) { await r.drain().catch(() => {}); await fail('This PC cannot save files in that folder.', true); return; }
          let ioErr = null; fo.on('error', (e) => { ioErr = e.message; });
          let written = append ? resumeAt : 0; const t0 = Date.now(); const startAt = written;
          if (ctx.onBusy) ctx.onBusy({ state: 'receiving', name: dest ? path.basename(dest) : clean, from, size: declared, done: written });
          try {
            for (;;) {
              const b = await r.read();
              if (b.length === 0) break;
              written += b.length;
              if (!ioErr) { if (!fo.write(b)) await new Promise((res) => fo.once('drain', res)); }
              if (ctx.onBusy) ctx.onBusy({ state: 'receiving', name: path.basename(dest), from, size: declared, done: written });
            }
          } finally { await new Promise((res) => fo.end(res)); if (ctx.onBusy) ctx.onBusy({ state: 'idle' }); }
          if (ioErr && ctx.onFailed) ctx.onFailed({ name: path.basename(dest), from, error: ioErr });
          if (ioErr) { await reply({ ok: false, soft: true, error: `${ctx.config.name} could not write the file (${ioErr}).` }); return; }
          if (declared > 0 && written !== declared && ctx.onFailed) ctx.onFailed({ name: path.basename(dest), from, error: 'The transfer stopped part way. It carries on when the phone tries again.' });
          if (declared > 0 && written !== declared) { if (!tid) fs.rmSync(part, { force: true }); await reply({ ok: false, soft: true, error: 'The file did not arrive completely.' }); return; }
          try { fs.renameSync(part, dest); } catch (e) { fs.rmSync(part, { force: true }); await reply({ ok: false, soft: true, error: 'Could not save the finished file.' }); return; }
          if (ctx.onReceived) ctx.onReceived({ path: dest, name: path.basename(dest), size: written, from, pid, ms: Date.now() - t0, bytes: written - startAt });
          await reply({ ok: true, path: dest });
          break;
        }
        case 'pending': {
          await r.drain();
          await reply({ ok: true, items: ctx.outbox ? ctx.outbox.pending(pid) : [] });
          break;
        }
        case 'pull': {
          await r.drain();
          const e = ctx.outbox ? ctx.outbox.entry(pid, String(h.id)) : null;
          if (!e) { await fail('That item is no longer waiting.'); return; }
          if (e.kind === 'item') {
            const bytes = Buffer.from(e.text || '', 'utf8');
            await w.json({ ok: true, item: true, kind: e.ikind || 'text', title: e.title || '', size: bytes.length, from: 0 });
            for (let o = 0; o < bytes.length; o += FRAME) await w.write(bytes.subarray(o, o + FRAME));
            await w.end();
            return;
          }
          let st; try { st = fs.statSync(e.path); } catch (x) { st = null; }
          if (!st || !st.isFile()) { await fail('The file is no longer on this PC.'); return; }
          await sendFile(w, e.path, st, h, e.name || path.basename(e.path));
          break;
        }
        case 'done': { await r.drain(); if (ctx.outbox) ctx.outbox.complete(pid, String(h.id)); await reply({ ok: true }); break; }
        case 'list': {
          await r.drain();
          const p = String(h.path || '');
          const arr = [];
          if (!p) {
            for (const root of ctx.roots()) { try { if (fs.statSync(root).isDirectory()) arr.push({ n: path.basename(root) || root, d: true, s: 0, p: root }); } catch (e) { /* skip */ } }
            await reply({ ok: true, path: '', entries: arr });
          } else {
            const dir = allowedPath(p);
            if (!dir || !fs.statSync(dir).isDirectory()) { await fail('That folder is not shared.'); return; }
            const kids = [];
            for (const n of fs.readdirSync(dir)) {
              if (n.startsWith('.')) continue;
              try { const s = fs.statSync(path.join(dir, n)); kids.push({ n, d: s.isDirectory(), s: s.isFile() ? s.size : 0, p: path.join(dir, n) }); } catch (e) { /* locked file */ }
            }
            kids.sort((a, b) => (a.d === b.d ? a.n.toLowerCase().localeCompare(b.n.toLowerCase()) : a.d ? -1 : 1));
            await reply({ ok: true, path: dir, entries: kids.slice(0, 1000) });
          }
          break;
        }
        case 'get': {
          await r.drain();
          const f = allowedPath(String(h.path || ''));
          let st = null; try { st = f ? fs.statSync(f) : null; } catch (e) { st = null; }
          if (!f || !st || !st.isFile()) { await fail('That file is not shared.'); return; }
          await sendFile(w, f, st, h, path.basename(f));
          break;
        }
        default: { await r.drain(); await fail('Unknown request.'); }
      }
    } catch (e) {
      if (pairSock && /Unsupported state|auth/i.test(String(e.message)) && ctx.onPairFail) ctx.onPairFail();
      try { if (w && !sock.destroyed && e.code !== 'EOF' && !/Unsupported state|auth/i.test(String(e.message))) { await w.json({ ok: false, soft: true, error: `${ctx.config.name} had a problem: ${String(e.message).slice(0, 80)}` }); await w.end(); } } catch (x) { /* ignore */ }
    } finally { sock.end(); setTimeout(() => sock.destroy(), 2000).unref(); }
  }

  async function sendFile(w, file, st, h, name) {
    const want = Number(h.from) || 0;
    const mt = Math.floor(st.mtimeMs);
    const from = want > 0 && want < st.size && Number(h.xs) === st.size && Number(h.xm) === mt ? want : 0;
    await w.json({ ok: true, size: st.size, mt, from, name });
    if (ctx.onBusy) ctx.onBusy({ state: 'sending', name, size: st.size, done: from });
    let done = from;
    try {
      for await (const chunk of fs.createReadStream(file, { start: from, highWaterMark: 1 << 20 })) {
        for (let o = 0; o < chunk.length; o += FRAME) { const piece = chunk.subarray(o, o + FRAME); await w.write(piece); done += piece.length; if (ctx.onBusy) ctx.onBusy({ state: 'sending', name, size: st.size, done }); }
      }
    } finally { if (ctx.onBusy) ctx.onBusy({ state: 'idle' }); }
    await w.end();
  }

  return {
    start() {
      return new Promise((resolve) => {
        const tryPort = (p, last) => {
          const s = net.createServer({ highWaterMark: 1 << 20 }, (sock) => { handle(sock); });
          s.once('error', (e) => { if (!last) tryPort(0, true); else resolve(0); });
          s.listen(p, () => { server = s; port = s.address().port; resolve(port); });
        };
        tryPort(TCP_PORT, false);
      });
    },
    port() { return port; },
    stop() { try { server && server.close(); } catch (e) { /* ignore */ } },
  };
}

module.exports = { createServer, PC_VERSION_CODE, uniqueFile };
