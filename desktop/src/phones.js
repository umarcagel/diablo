'use strict';
// What the PC does with a paired phone: find it, say hello, send files, look in its shared folders, fetch files.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exchange, pairJoin } = require('./client');
const { discover, scan, TCP_PORT } = require('./discovery');

function createPhones(config) {
  async function call(pid, host, port, header, opts) {
    const secret = config.secretFor(pid);
    if (!secret) return { ok: false, error: 'This phone is no longer paired.' };
    return exchange(secret, pid, host, port, header, opts);
  }

  /** Finds a paired phone on the network again (its address can change). Resolves to {host, port} or null. */
  async function find(pid) {
    const p = config.peer(pid);
    if (!p) return null;
    const tried = new Set();
    const attempt = async (host, port) => {
      const key = host + ':' + port; if (tried.has(key)) return null; tried.add(key);
      const r = await call(pid, host, port, { op: 'hello', chk: 1 });
      if (r.ok) { config.setHost(pid, host, port); return { host, port, hello: r }; }
      return null;
    };
    if (p.host) { const r = await attempt(p.host, p.port || TCP_PORT); if (r) return r; }
    for (const d of await discover()) { const r = await attempt(d.host, d.port); if (r) return r; }
    for (const d of await scan()) { const r = await attempt(d.host, d.port); if (r) return r; }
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

  /** Lists a shared folder on the phone ('' = the shared folders). */
  async function list(pid, p) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone.', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'list', path: p || '' });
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

  /** Looks for a phone that is showing a pairing code, and joins it. */
  async function pair(code) {
    let list = (await discover(2200)).filter((d) => d.pairing);
    if (!list.length) list = (await scan()).map((d) => ({ ...d, name: 'Phone' }));
    if (!list.length) return { ok: false, error: 'No phone is waiting for a code. On the phone open Diablo, My other phone, Add a phone, and keep that screen open.' };
    let last = null;
    for (const d of list) {
      const r = await pairJoin(code, d.host, d.port, config.name);
      if (r.ok) { config.addPeer(r.pid, r.secret, r.name || d.name || 'Phone', d.host, d.port); return { ok: true, pid: r.pid, name: r.name || d.name }; }
      last = r;
    }
    return { ok: false, error: last && last.hungup ? 'The code was not accepted. Check the code on the phone.' : (last && last.error) || 'Could not pair.' };
  }

  /** The phone's notes, tasks and alarms as Diablo last saved them for computers. */
  async function snap(pid) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone. Is it on the same Wi-Fi?', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'snap' });
  }

  /** A change for the phone: note, noteedit, task, taskdone, alarm, alarmdel. */
  async function change(pid, payload) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone. Is it on the same Wi-Fi?', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'change', ...payload });
  }

  /** Asks the phone for the AI keys. The phone only sends them after the person taps Allow there. */
  async function requestKeys(pid) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone. Is it on the same Wi-Fi?', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'keyreq' });
  }

  /** A simple command: cmd is 'say' or 'openapp'. Needs the switch on the phone. */
  async function command(pid, cmd, text) {
    const loc = await find(pid);
    if (!loc) return { ok: false, error: 'Could not find that phone. Is it on the same Wi-Fi?', unreachable: true };
    return call(pid, loc.host, loc.port, { op: 'command', cmd, text: String(text || '').slice(0, 500) });
  }

  return { requestKeys, command, snap, change, find, hello, sendFile, list, fetchFile, sendText, ring, pair };
}

module.exports = { createPhones };
