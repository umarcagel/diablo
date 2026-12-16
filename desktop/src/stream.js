'use strict';
// A tiny web address that only this PC can reach. A player (VLC, Windows Media Player, the browser) opens it, and the
// file is read from the phone piece by piece as it plays, so you can jump around in a video without downloading it.
const http = require('http');
const crypto = require('crypto');
const path = require('path');

const TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.mov': 'video/quicktime', '.avi': 'video/x-msvideo', '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg' };
const MEDIA = new Set(Object.keys(TYPES));
const isMedia = (name) => MEDIA.has(path.extname(String(name)).toLowerCase());

/** "bytes=100-" / "bytes=100-199" / "bytes=-500" -> {start, end} inclusive, or null when it cannot be met. */
function parseRange(h, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(h || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start; let end;
  if (m[1] === '') { const n = Number(m[2]); start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start > end || start >= size) return null;
  return { start, end };
}

/** range(pid, remote, from, len, sink) is how bytes are read from the phone (see phones.range). */
function createStream({ range }) {
  const items = new Map();
  let server = null; let port = 0;

  function handler(req, res) {
    const m = /^\/s\/([a-f0-9]{32})\//.exec(req.url || '');
    const it = m && items.get(m[1]);
    if (!it || Date.now() > it.until || (req.headers.host || '').split(':')[0] !== '127.0.0.1') { res.writeHead(404); return res.end(); }
    const type = TYPES[path.extname(it.name).toLowerCase()] || 'application/octet-stream';
    const rg = req.headers.range ? parseRange(req.headers.range, it.size) : { start: 0, end: it.size - 1 };
    if (!rg) { res.writeHead(416, { 'Content-Range': 'bytes */' + it.size }); return res.end(); }
    const len = rg.end - rg.start + 1;
    res.writeHead(req.headers.range ? 206 : 200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': len, ...(req.headers.range ? { 'Content-Range': `bytes ${rg.start}-${rg.end}/${it.size}` } : {}) });
    if (req.method === 'HEAD') return res.end();
    let open = true; res.on('close', () => { open = false; });
    range(it.pid, it.remote, rg.start, len, async (chunk) => {
      if (!open) return false;
      if (!res.write(chunk)) await new Promise((r) => { res.once('drain', r); res.once('close', r); });
      return open;
    }).then(() => { if (open) res.end(); }).catch(() => { try { res.destroy(); } catch (e) { /* gone */ } });
  }

  async function start() {
    if (server) return port;
    server = http.createServer(handler);
    await new Promise((res, rej) => { server.once('error', rej); server.listen(0, '127.0.0.1', res); });
    port = server.address().port; server.unref();
    return port;
  }

  /** Gives back the address a player can open. */
  async function add({ pid, remote, name, size }) {
    await start();
    const t = crypto.randomBytes(16).toString('hex');
    for (const [k, v] of items) if (Date.now() > v.until) items.delete(k);
    items.set(t, { pid, remote, name, size, until: Date.now() + 6 * 3600 * 1000 });
    return `http://127.0.0.1:${port}/s/${t}/${encodeURIComponent(name)}`;
  }

  return { add, start, close: () => { if (server) { server.close(); server = null; } }, handler };
}

module.exports = { createStream, parseRange, isMedia };
