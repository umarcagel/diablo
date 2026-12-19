'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { Config } = require('../src/config');
test('device names: my nickname wins, then the owner name, then the name at pairing', () => {
  const c = new Config(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nm-')), 'c.json'));
  c.addPeer('a', Buffer.from('s'), 'SM-A135F', '', 0, 'phone');
  assert.strictEqual(c.peerName('a'), 'SM-A135F');
  c.setOwner('a', 'Ada’s phone'); assert.strictEqual(c.peerName('a'), 'Ada’s phone');
  c.setNick('a', 'Kitchen phone'); assert.strictEqual(c.peerName('a'), 'Kitchen phone'); assert.strictEqual(c.peerOwnerName('a'), 'Ada’s phone');
  c.setOwner('a', 'Ada A13'); assert.strictEqual(c.peerName('a'), 'Kitchen phone', 'the owner renaming never beats my own nickname');
  c.setNick('a', '  '); assert.strictEqual(c.peerName('a'), 'Ada A13');
  assert.strictEqual(c.peerNick('a'), '');
  c.setOwner('zzz', 'x'); assert.strictEqual(c.peerName('zzz'), '');
});
