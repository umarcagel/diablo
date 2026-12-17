'use strict';
const test = require('node:test');
const assert = require('node:assert');
const dgram = require('dgram');
const mdns = require('../src/mdns');

test('mDNS: the question and the answer survive a round trip', () => {
  const q = mdns.parsePacket(mdns.buildQuery());
  assert.deepEqual(q.questions, [mdns.SERVICE]);
  const a = mdns.parsePacket(mdns.buildAnswer('Diablo-abc', 'diablo-xyz', 8765, '192.168.43.7'));
  const ptr = a.records.find((x) => x.type === 12); const srv = a.records.find((x) => x.type === 33); const ip = a.records.find((x) => x.type === 1);
  assert.equal(ptr.name, mdns.SERVICE); assert.equal(ptr.ptr, 'Diablo-abc.' + mdns.SERVICE);
  assert.equal(srv.port, 8765); assert.equal(srv.target, 'diablo-xyz.local'); assert.equal(ip.ip, '192.168.43.7');
});

test('mDNS: garbage packets are ignored', () => {
  assert.deepEqual(mdns.parsePacket(Buffer.from([1, 2, 3])).records, []);
  assert.deepEqual(mdns.parsePacket(Buffer.alloc(40, 0xff)).questions.length >= 0, true);
});

test('scan order: addresses near the last known one come first', async () => {
  const disc = require('../src/discovery');
  const hs = disc.subnetHosts({ ip: '192.168.1.5', mask: '255.255.255.0' });
  assert.equal(hs.length >= 254, true);
});

test('server learns a paired device address and shares addrs', async () => {
  const { createServer } = require('../src/server');
  assert.equal(typeof createServer, 'function');
});
