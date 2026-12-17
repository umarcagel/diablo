'use strict';
const os = require('os');
/** True when `host` is one of this computer's own addresses. */
function selfAddress(host) {
  const h = String(host || '').replace(/^::ffff:/, '');
  if (!h || h === 'localhost' || h === '::1' || h.startsWith('127.')) return true;
  try { for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.address === h) return true; } catch (e) { /* ignore */ }
  return false;
}
// What the PC does with a paired phone: find it, say hello, send files, look in its shared folders, fetch files.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exchange, pairJoin } = require('./client');
const { discover, scan, localInfo, canConnect, TCP_PORT } = require('./discovery');
const mdns = require('./mdns');

function createPhones(config) {
  async function call(pid, host, port, header, opts) {
    const secret = config.secretFor(pid);
    if (!secret) return { ok: false, error: 'This phone is no longer paired.' };
    return exchange(secret, pid, host, port, header, opts);
  }

  /** A cheap "is it there?" check: the last known address, then one UDP question. No network scan. */
  async function quick(pid) {
    const p = config.peer(pid); if (!p) return null;
    if (p.host) { const r = await call(pid, p.host, p.port || TCP_PORT, { op: 'hello' }); if (r.ok) return { host: p.host, port: p.port || TCP_PORT }; }
    for (const d of await discover(1200)) { const r = await call(pid, d.host, d.port, { op: 'hello' }); if (r.ok) { config.setHost(pid, d.host, d.port); return { host: d.host, port: d.port }; } }
    return null;
  }

  const isSelf = (host) => selfAddress(host);

  /** Finds a paired phone on the network again (its address can change). Resolves to {host, port} or null. */
  async function find(pid) {
    const p = config.peer(pid);
    if (!p) return null;
    const tried = new Set();
    const attempt = async (host, port) => {
      const key = host + ':' + port; if (tried.has(key)) return null; tried.add(key);
      // Never "find" this very PC: its own server would answer with the phone's key and show this PC's folders instead.
      if (isSelf(host)) return null;
      const r = await call(pid, host, port, { op: 'hello', chk: 1 });
      if (r.ok && r.name && config.name && String(r.name).trim().toLowerCase() === String(config.name).trim().toLowerCase() && !(config.peer(pid) && String(config.peer(pid).name || '').trim().toLowerCase() === String(r.name).trim().toLowerCase())) return null;
      if (r.ok) { config.setHost(pid, host, port); return { host, port, hello: r }; }
      return null;
    };
    if (p.host) { const r = await attempt(p.host, p.port || TCP_PORT); if (r) return r; }
    // Quick ways first: the usual router/hotspot address of each network, then what other paired devices last saw.
    for (const i of localInfo()) { const gw = i.base + '.1'; if (gw !== i.ip && await canConnect(gw, TCP_PORT, 600)) { const r = await attempt(gw, TCP_PORT); if (r) return r; } }
    for (const q of config.peerIds()) {
      if (q === pid) continue;
      const qp = config.peer(q); if (!qp || !qp.host) continue;
      const g = await call(q, qp.host, qp.port || TCP_PORT, { op: 'addrs' }).catch(() => null);
      if (!g || !g.ok || !Array.isArray(g.addrs)) continue;
      for (const a of g.addrs) if (a && a.pid === pid && a.host) { const r = await attempt(String(a.host), Number(a.port) || TCP_PORT); if (r) return r; }
    }
    for (const d of await discover()) { const r = await attempt(d.host, d.port); if (r) return r; }
    try { for (const d of await mdns.find()) { const r = await attempt(d.host, d.port); if (r) return r; } } catch (e) { /* ignore */ }
    for (const d of await scan(p.host || '')) { const r = await attempt(d.host, d.port); if (r) return r; }
    return null;
  }

  async function hello(pid) {
    const loc = await find(pid);
    return loc ? { ok: true, host: loc.host, name: loc.hello.name, ver: loc.hello.ver, bat: loc.hello.bat, chg: loc.hello.chg, free: loc.hello.free } : { ok: false };
  }

  /** Sends one file (or a file inside a folder: `rel`). Carries on from where a dropped transfer stopped. */
  async function sendFile(pid, file, opts = {}) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone. Is it on the same Wi-Fi?', unreachable: true };
    const st = fs.statSync(file);
    const tid = opts.tid || crypto.randomBytes(8).toString('hex');
    const name = path.basename(file);
    const base = { name, size: st.size, tid };
    if (opts.rel) base.rel = opts.rel;
    const h = await call(pid, loc.host, loc.port, { op: 'have', ...base });
    let from = h.ok && h.have > 0 && h.have < st.size ? h.have : 0;
    for (let tries = 0; tries < 2; tries++) {
      const r = await call(pid, loc.host, loc.port, { op: 'put', ...base, from }, { bodyPath: file, skip: from, onBytes: opts.onBytes });
      if (r.ok || !r.soft) return r;
      from = 0;
    }
    return { ok: false, error: 'The phone could not take the file.' };
  }


  /** The phone's notes, tasks and alarms (what it chose to share). */
  async function snap(pid) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    // Notes come in pages (a phone with many notes cannot send them in one go).
    const first = await call(pid, loc.host, loc.port, { op: 'snap', noff: 0 });
    if (!first || !first.ok) return first;
    let notes = Array.isArray(first.notes) ? first.notes.slice() : [];
    let next = typeof first.next === 'number' ? first.next : -1;
    for (let guard = 0; next > 0 && guard < 400; guard++) {
      const more = await call(pid, loc.host, loc.port, { op: 'snap', noff: next });
      if (!more || !more.ok) break;
      notes = notes.concat(more.notes || []);
      next = typeof more.next === 'number' && more.next > next ? more.next : -1;
    }
    return { ...first, notes };
  }

  /** Adds or changes a note, task or alarm on the phone. */
  async function change(pid, fields) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    return call(pid, loc.host, loc.port, { ...fields, op: 'change' });
  }

  /** Asks the phone for the AI keys. The phone asks its owner first; nothing moves until they tap Allow. */
  async function requestKeys(pid) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'keyreq' });
  }

  /** A simple command for the phone: say something, or open an app. */
  async function command(pid, cmd, text) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'command', cmd, text });
  }

  /** Lists a shared folder on the phone ('' = the shared folders). */
  /** One folder of the phone. Big folders arrive in pages; this joins them. */
  async function list(pid, p) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    let all = []; let off = 0; let last = null;
    for (let page = 0; page < 400; page++) {
      const r = await call(pid, loc.host, loc.port, off ? { op: 'list', path: p || '', off } : { op: 'list', path: p || '' });
      if (!r.ok) return all.length ? { ...last, entries: all, partial: true } : r;
      last = r; all = all.concat(r.entries || []);
      const next = Number(r.next === undefined ? -1 : r.next);
      if (!(next > off)) break;
      off = next;
    }
    return { ...last, entries: all };
  }

  /** A small JPEG of a picture or video on the phone. Resolves to {ok, data(Buffer)}. */
  async function thumb(pid, remote, px) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'thumb', path: remote, px: px || 192 }, { collect: true, idle: 15000 });
  }

  /** Part of a file, handed to sink(chunk) as it arrives. sink may return false to stop. */
  async function range(pid, remote, from, len, sink) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'range', path: remote, from, len }, { sink, idle: 20000 });
  }

  /** Is the phone there right now? Quick: its last address, then one short UDP question. */
  async function ping(pid) {
    const p = config.peer(pid); if (!p) return false;
    if (p.host && !isSelf(p.host)) { const r = await call(pid, p.host, p.port || TCP_PORT, { op: 'hello' }, { connect: 2500, idle: 3000 }); if (r.ok) return true; }
    for (const d of await discover(900)) {
      if (isSelf(d.host)) continue;
      const r = await call(pid, d.host, d.port, { op: 'hello' }, { connect: 2500, idle: 3000 });
      if (r.ok && !(r.name && config.name && String(r.name).toLowerCase() === String(config.name).toLowerCase())) { config.setHost(pid, d.host, d.port); return true; }
    }
    return false;
  }

  /** Downloads a file from the phone's shared folders into `saveTo`. */
  async function fetchFile(pid, remotePath, saveTo, onBytes) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'get', path: remotePath }, { saveTo, onBytes });
  }

  async function sendText(pid, text, title, kind) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'item', kind: kind || 'text', title: (title || '').slice(0, 120), text });
  }

  async function ring(pid) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'ring' });
  }

  /** "10.13.86.207", "http://10.13.86.207:8780" or "10.13.86.207:8765" -> an IPv4 address, or ''. */
  function parseAddress(a) {
    const m = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/.exec(String(a || ''));
    return m && m[1].split('.').every((n) => Number(n) <= 255) ? m[1] : '';
  }

  /** Looks for a phone that is showing a pairing code, and joins it. `addr` (optional) skips the search. */
  async function pair(rawCode, addr) {
    const code = String(rawCode).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) return { ok: false, error: 'Type the code shown on the phone.' };
    const ip = parseAddress(addr);
    if (String(addr || '').trim() && !ip) return { ok: false, error: 'That address does not look right. It is four numbers with dots, like 10.13.86.207.' };
    let list = []; let how = 'search';
    if (ip) { list = [{ host: ip, port: TCP_PORT, name: 'Phone' }]; how = 'address'; }
    else {
      list = (await discover(2200)).filter((d) => d.pairing);
      if (!list.length) { list = (await scan()).map((d) => ({ ...d, name: 'Phone' })); how = 'scan'; }
    }
    if (!list.length) return { ok: false, error: 'I could not find a phone. Check that the phone is on the same Wi-Fi as this PC and Add a PC is open on it. Or type the address that the phone shows (like 10.13.86.207) in the box below the code, then press Pair again.', nofound: true };
    let last = null;
    for (const d of list) {
      const r = await Promise.race([pairJoin(code, d.host, d.port, config.name, 'pc'), new Promise((res) => setTimeout(() => res({ ok: false, error: 'The phone did not answer in time.', slow: true }), 8000))]);
      if (r.ok) { config.addPeer(r.pid, r.secret, r.name || d.name || 'Phone', d.host, d.port, r.kind === 'pc' ? 'pc' : 'phone'); return { ok: true, pid: r.pid, name: r.name || d.name }; }
      last = r;
    }
    if (last && last.hungup) return { ok: false, error: how === 'scan' ? 'I found a phone with Diablo, but it is not showing a code. On the phone open Diablo → Devices → Add a PC, keep that screen open, and type the code shown there.' : 'The phone is showing a code, but it did not match. Check the code on the phone (it lasts three minutes, then it needs a new one).' };
    return { ok: false, error: (last && last.error) || 'Could not pair.' };
  }

  /** Measures the real link, both ways, with throw-away data (needs Diablo 3.19 or newer on the phone). */
  async function speedTest(pid, mb = 24) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone. Is it on the same Wi-Fi?' };
    let t = Date.now();
    const down = await call(pid, loc.host, loc.port, { op: 'speed', mb }, { discard: true });
    const dms = Date.now() - t;
    if (!down.ok) return { ok: false, error: /Unknown request/i.test(down.error || '') ? 'The phone needs the newest Diablo (3.19.0) for the speed test.' : (down.error || 'The test failed.') };
    t = Date.now();
    const up = await call(pid, loc.host, loc.port, { op: 'speed', mb, up: true }, { bodyZeros: mb * 1048576 });
    const ums = Date.now() - t;
    const mbps = (bytes, ms) => (ms > 0 ? bytes / 1048576 / (ms / 1000) : 0);
    return { ok: true, fromPhone: mbps(down.got || 0, dms), toPhone: up.ok ? mbps(mb * 1048576, ums) : 0 };
  }

  return { parseAddress, speedTest, quick, requestKeys, command, snap, change, find, hello, sendFile, list, thumb, range, ping, fetchFile, sendText, ring, pair };
}

module.exports = { selfAddress, createPhones };
