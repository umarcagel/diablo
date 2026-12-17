'use strict';
// Phones find this PC by a UDP "DLQ" question; this PC finds phones the same way, or by scanning the local network.
const dgram = require('dgram');
const net = require('net');
const os = require('os');

const TCP_PORT = 8765;
const UDP_PORT = 8766;

function localInfo() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) for (const a of ifs[name] || []) {
    if (a.family !== 'IPv4' || a.internal) continue;
    const ip = a.address.split('.').map(Number);
    const mask = a.netmask.split('.').map(Number);
    const bcast = ip.map((x, i) => (x | (~mask[i] & 255))).join('.');
    out.push({ ip: a.address, bcast, mask: a.netmask, base: a.address.split('.').slice(0, 3).join('.') });
  }
  return out;
}

/** Answers "DLQ" questions so phones can find this PC. */
function startResponder(getInfo) {
  const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  s.on('error', () => { /* port busy: phones can still find us by scanning */ });
  s.on('message', (msg, rinfo) => {
    if (!msg.toString().startsWith('DLQ')) return;
    const { name, port, pairing } = getInfo();
    const reply = Buffer.from(`DLR|${String(name).replace(/\|/g, ' ')}|${port}|${pairing ? 1 : 0}`);
    s.send(reply, rinfo.port, rinfo.address);
  });
  try { s.bind(UDP_PORT); } catch (e) { /* ignore */ }
  return { close: () => { try { s.close(); } catch (e) { /* ignore */ } } };
}

/** Asks the network who is listening. Resolves to [{host, port, name, pairing}]. */
function discover(ms = 1800) {
  return new Promise((resolve) => {
    const mine = new Set(localInfo().map((i) => i.ip));
    const found = new Map();
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const q = Buffer.from('DLQ');
    const targets = new Set(['255.255.255.255']);
    localInfo().forEach((i) => targets.add(i.bcast));
    let round = 0;
    const send = () => { if (round++ < 3) targets.forEach((t) => { try { s.send(q, UDP_PORT, t); } catch (e) { /* ignore */ } }); };
    s.on('error', () => finish());
    s.on('message', (msg, rinfo) => {
      const m = msg.toString();
      if (mine.has(rinfo.address) || !m.startsWith('DLR|')) return;
      const p = m.split('|');
      if (p.length < 4) return;
      found.set(rinfo.address, { host: rinfo.address, port: parseInt(p[2], 10) || TCP_PORT, name: p[1], pairing: p[3] === '1' });
    });
    let done = false;
    function finish() { if (done) return; done = true; try { s.close(); } catch (e) { /* ignore */ } resolve([...found.values()]); }
    s.bind(0, () => { try { s.setBroadcast(true); } catch (e) { /* ignore */ } send(); const t = setInterval(send, 500); setTimeout(() => { clearInterval(t); finish(); }, ms); });
  });
}

/** Fallback where broadcasts are blocked: try the TCP port on every address of each local /24. */
function subnetHosts(info) {
  const toInt = (s) => s.split('.').reduce((n, x) => (n * 256) + Number(x), 0);
  const fromInt = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  const ip = toInt(info.ip); let mask = toInt(info.mask || '255.255.255.0');
  let size = (~mask >>> 0) + 1;
  if (size > 1024) { mask = (0xFFFFFC00 >>> 0); size = 1024; }   // never scan more than a /22
  const net0 = (ip & mask) >>> 0;
  const out = [];
  const own24 = ip - (ip % 256);
  for (let n = 1; n < 255; n++) out.push(own24 + n);              // the PC's own /24 first
  for (let n = net0 + 1; n < net0 + size - 1; n++) if (!out.includes(n)) out.push(n);
  return out.map(fromInt);
}

async function scan(near) {
  const infos = localInfo().slice(0, 3);
  const nearBase = near ? String(near).split('.').slice(0, 3).join('.') : '';
  const nearLast = near ? Number(String(near).split('.')[3]) : -1;
  infos.sort((a, b) => (b.base === nearBase) - (a.base === nearBase));
  const mine = new Set(infos.map((i) => i.ip));
  const hosts = [];
  for (const i of infos) {
    let hs = subnetHosts(i);
    // Addresses closest to where the device was last seen come first.
    if (i.base === nearBase && nearLast > 0) hs = hs.slice().sort((x, y) => (x.startsWith(nearBase + '.') ? Math.abs(Number(x.split('.')[3]) - nearLast) : 999) - (y.startsWith(nearBase + '.') ? Math.abs(Number(y.split('.')[3]) - nearLast) : 999));
    for (const h of hs) if (!mine.has(h)) hosts.push(h);
  }
  const hits = [];
  let idx = 0;
  const probe = (h) => new Promise((res) => {
    const s = net.connect({ host: h, port: TCP_PORT, timeout: 500 });
    s.on('connect', () => { hits.push({ host: h, port: TCP_PORT }); s.destroy(); res(); });
    s.on('timeout', () => { s.destroy(); res(); });
    s.on('error', () => res());
  });
  const worker = async () => { while (idx < hosts.length) await probe(hosts[idx++]); };
  await Promise.all(Array.from({ length: 64 }, worker));
  return hits;
}

/** Can we open a TCP connection to this address at all? Resolves true/false. */
function canConnect(host, port = TCP_PORT, ms = 1500) {
  return new Promise((res) => { const s = net.connect({ host, port, timeout: ms }); s.on('connect', () => { s.destroy(); res(true); }); s.on('timeout', () => { s.destroy(); res(false); }); s.on('error', () => res(false)); });
}

module.exports = { canConnect, subnetHosts, TCP_PORT, UDP_PORT, startResponder, discover, scan, localInfo };
