'use strict';
// A small mDNS (Bonjour-style) helper with no extra package: announces this PC as "_diablo._tcp" and looks for phones doing the same.
// It is a backup for networks where the plain UDP question is blocked. Nothing here carries a name, only a port.
const dgram = require('dgram');
const os = require('os');
const crypto = require('crypto');

const GROUP = '224.0.0.251';
const MPORT = 5353;
const SERVICE = '_diablo._tcp.local';

const nameBuf = (name) => Buffer.concat([...name.split('.').filter(Boolean).map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])), Buffer.from([0])]);

function buildQuery() {
  const h = Buffer.alloc(12); h.writeUInt16BE(1, 4);
  const q = Buffer.alloc(4); q.writeUInt16BE(12, 0); q.writeUInt16BE(1, 2);
  return Buffer.concat([h, nameBuf(SERVICE), q]);
}

function rr(name, type, data, ttl = 120) {
  const f = Buffer.alloc(10); f.writeUInt16BE(type, 0); f.writeUInt16BE(0x8001, 2); f.writeUInt32BE(ttl, 4); f.writeUInt16BE(data.length, 8);
  return Buffer.concat([nameBuf(name), f, data]);
}

/** The answer to a "who is _diablo._tcp?" question: pointer, service (port) and address records. */
function buildAnswer(instance, host, port, ip) {
  const h = Buffer.alloc(12); h.writeUInt16BE(0x8400, 2); h.writeUInt16BE(3, 6);
  const srv = Buffer.alloc(6); srv.writeUInt16BE(0, 0); srv.writeUInt16BE(0, 2); srv.writeUInt16BE(port, 4);
  const inst = `${instance}.${SERVICE}`; const target = `${host}.local`;
  return Buffer.concat([h, rr(SERVICE, 12, nameBuf(inst)), rr(inst, 33, Buffer.concat([srv, nameBuf(target)])), rr(target, 1, Buffer.from(ip.split('.').map(Number)))]);
}

function readName(buf, off) {
  const labels = []; let jumped = false; let end = off; let guard = 0;
  for (;;) {
    if (off >= buf.length || guard++ > 40) throw new Error('bad name');
    const len = buf[off];
    if (len === 0) { if (!jumped) end = off + 1; break; }
    if ((len & 0xc0) === 0xc0) { if (!jumped) end = off + 2; off = ((len & 0x3f) << 8) | buf[off + 1]; jumped = true; continue; }
    labels.push(buf.toString('utf8', off + 1, off + 1 + len)); off += 1 + len; if (!jumped) end = off;
  }
  return { name: labels.join('.'), end };
}

/** Pulls the records of a DNS packet apart: [{name, type, port?, target?, ip?, ptr?}]. */
function parsePacket(buf) {
  const out = [];
  try {
    const qd = buf.readUInt16BE(4); const total = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10);
    let off = 12;
    const questions = [];
    for (let i = 0; i < qd; i++) { const n = readName(buf, off); off = n.end + 4; questions.push(n.name); }
    for (let i = 0; i < total; i++) {
      const n = readName(buf, off); off = n.end;
      const type = buf.readUInt16BE(off); const len = buf.readUInt16BE(off + 8); const d = off + 10; off = d + len;
      const rec = { name: n.name, type };
      if (type === 12) rec.ptr = readName(buf, d).name;
      else if (type === 33) { rec.port = buf.readUInt16BE(d + 4); rec.target = readName(buf, d + 6).name; }
      else if (type === 1 && len === 4) rec.ip = [...buf.subarray(d, d + 4)].join('.');
      out.push(rec);
    }
    return { questions, records: out };
  } catch (e) { return { questions: [], records: out }; }
}

const lanIps = () => { const o = []; const ifs = os.networkInterfaces(); for (const k of Object.keys(ifs)) for (const a of ifs[k] || []) if (a.family === 'IPv4' && !a.internal) o.push(a.address); return o; };

/** Looks for announcements for a couple of seconds. Resolves to [{host, port}] (never this PC). */
function find(ms = 2200) {
  return new Promise((resolve) => {
    const mine = new Set(lanIps()); const found = new Map(); let done = false;
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const finish = () => { if (done) return; done = true; try { s.close(); } catch (e) { /* ignore */ } resolve([...found.values()]); };
    s.on('error', finish);
    s.on('message', (msg, rinfo) => {
      if (mine.has(rinfo.address)) return;
      const { records } = parsePacket(msg);
      const ptr = records.find((x) => x.type === 12 && x.name.toLowerCase() === SERVICE);
      if (!ptr) return;
      const srv = records.find((x) => x.type === 33);
      found.set(rinfo.address, { host: rinfo.address, port: srv ? srv.port : 8765 });
    });
    s.bind(0, () => {
      const q = buildQuery();
      const send = () => { for (const ip of lanIps()) { try { s.setMulticastInterface(ip); s.send(q, MPORT, GROUP); } catch (e) { /* ignore */ } } };
      try { s.setMulticastTTL(255); } catch (e) { /* ignore */ }
      send(); const t = setInterval(send, 700); setTimeout(() => { clearInterval(t); finish(); }, ms);
    });
  });
}

/** Answers mDNS questions for _diablo._tcp so phones can find this PC too. getPort() gives the TCP port. */
function advertise(getPort) {
  const instance = 'Diablo-' + crypto.randomBytes(3).toString('hex');
  const host = 'diablo-' + crypto.randomBytes(3).toString('hex');
  const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  s.on('error', () => { /* port 5353 busy: the other ways still work */ });
  s.on('message', (msg, rinfo) => {
    const { questions } = parsePacket(msg);
    if (!questions.some((q) => q.toLowerCase() === SERVICE)) return;
    const mineFor = lanIps().find((ip) => ip.split('.').slice(0, 3).join('.') === rinfo.address.split('.').slice(0, 3).join('.')) || lanIps()[0];
    if (!mineFor) return;
    try { s.send(buildAnswer(instance, host, getPort(), mineFor), MPORT, GROUP); s.send(buildAnswer(instance, host, getPort(), mineFor), rinfo.port, rinfo.address); } catch (e) { /* ignore */ }
  });
  try {
    s.bind(MPORT, () => { for (const ip of lanIps()) { try { s.addMembership(GROUP, ip); } catch (e) { /* ignore */ } } });
  } catch (e) { /* ignore */ }
  return { close: () => { try { s.close(); } catch (e) { /* ignore */ } } };
}

module.exports = { find, advertise, buildQuery, buildAnswer, parsePacket, SERVICE };
