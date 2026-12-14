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
  addPeer(pid, secret, name, host, port) {
    this.data.peers[pid] = { secret: this.protect(secret.toString('base64')), name, host: host || '', port: port || 0 };
    this.save();
  }
  removePeer(pid) { delete this.data.peers[pid]; this.save(); }
  setHost(pid, host, port) { const p = this.data.peers[pid]; if (p) { p.host = host; p.port = port; this.save(); } }
  secretFor(pid) { const p = this.data.peers[pid]; if (!p) return null; try { return Buffer.from(this.unprotect(p.secret), 'base64'); } catch (e) { return null; } }
  peerName(pid) { const p = this.data.peers[pid]; return p ? p.name : ''; }
  peerIds() { return Object.keys(this.data.peers); }
  peer(pid) { return this.data.peers[pid] || null; }
}

function randomHex(n) { return crypto.randomBytes(n).toString('hex'); }
module.exports = { Config, randomHex };
