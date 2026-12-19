'use strict';
// Settings kept in one small JSON file. Secrets are locked to the Windows account when `protect` is given.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class Config {
  constructor(file, opts = {}) {
    this.file = file;
    this.protect = opts.protect || ((s) => s);
    this.unprotect = opts.unprotect || ((s) => s);
    this.data = { name: opts.name || 'My PC', receiveDir: opts.receiveDir || '', peers: {}, autoOpen: false, sort: false };
    try { Object.assign(this.data, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { /* first run */ }
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
  get name() { return this.data.name; }
  get receiveDir() { return this.data.receiveDir; }
  set(k, v) { this.data[k] = v; this.save(); }
  addPeer(pid, secret, name, host, port, kind) {
    this.data.peers[pid] = { secret: this.protect(secret.toString('base64')), name, host: host || '', port: port || 0, kind: kind === 'pc' ? 'pc' : 'phone' };
    this.save();
  }
  removePeer(pid) { delete this.data.peers[pid]; this.save(); }
  setHost(pid, host, port) { const p = this.data.peers[pid]; if (p) { p.host = host; p.port = port; this.save(); } }
  secretFor(pid) { const p = this.data.peers[pid]; if (!p) return null; try { return Buffer.from(this.unprotect(p.secret), 'base64'); } catch (e) { return null; } }
  peerKind(pid) { const p = this.data.peers[pid]; return p && p.kind === 'pc' ? 'pc' : 'phone'; }
  /** What this PC shows for a device: my own nickname for it first, then the name its owner chose, then the name it had when it paired. */
  peerName(pid) { const p = this.data.peers[pid]; return p ? (p.nick || p.owner || p.name) : ''; }
  peerNick(pid) { const p = this.data.peers[pid]; return p ? p.nick || '' : ''; }
  peerOwnerName(pid) { const p = this.data.peers[pid]; return p ? p.owner || p.name : ''; }
  setNick(pid, nick) { const p = this.data.peers[pid]; if (!p) return; const n = String(nick || '').trim().slice(0, 40); if (n) p.nick = n; else delete p.nick; this.save(); }
  /** The device told us its own name: keep it (only saves when it changed). */
  setOwner(pid, name) { const p = this.data.peers[pid]; const n = String(name || '').trim().slice(0, 40); if (!p || !n || p.owner === n) return; p.owner = n; this.save(); }
  /** The AI keys handed over by the phone, locked to the Windows account. */
  setAi(list) { this.data.ai = { at: Date.now(), providers: list.map((k) => ({ id: k.id, model: k.model || '', key: this.protect(k.apiKey) })) }; this.save(); }
  getAi() { const a = this.data.ai; if (!a) return []; const out = []; for (const k of a.providers || []) { try { out.push({ id: k.id, model: k.model, apiKey: this.unprotect(k.key) }); } catch (e) { /* skip */ } } return out; }
  clearAi() { delete this.data.ai; this.save(); }
  peerIds() { return Object.keys(this.data.peers); }
  peer(pid) { return this.data.peers[pid] || null; }
}

function randomHex(n) { return crypto.randomBytes(n).toString('hex'); }
module.exports = { Config, randomHex };
