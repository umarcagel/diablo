'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createMeter, parseNetstat, fmtBytes } = require('../src/netmeter');
test('parses netstat in any language', () => {
  assert.deepStrictEqual(parseNetstat('Interface Statistics\r\n\r\n                           Received            Sent\r\n\r\nBytes                  123456          7890\r\n'), { rx: 123456, tx: 7890 });
  assert.deepStrictEqual(parseNetstat('Octets   5   6'), { rx: 5, tx: 6 });
  assert.strictEqual(parseNetstat('nothing'), null);
});
test('formats sizes', () => { assert.strictEqual(fmtBytes(0), '0 B'); assert.strictEqual(fmtBytes(1536), '1.5 KB'); assert.strictEqual(fmtBytes(5 * 1073741824), '5.00 GB'); });
test('counts, survives counter reset, plan alerts once', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nm-')), 'm.json');
  const seq = [{ rx: 100, tx: 10 }, { rx: 1100, tx: 210 }, { rx: 50, tx: 5 }];
  let i = 0; let t = Date.parse('2026-12-23T10:00:00');
  const m = createMeter(f, { read: async () => seq[i++], now: () => new Date(t) });
  await m.tick(); t += 3000; await m.tick(); t += 3000; await m.tick();
  const s = m.summary();
  assert.strictEqual(s.today.down, 1050); assert.strictEqual(s.today.up, 205);
  m.setPlan({ limit: 1000, period: 'month', day: 1 });
  const a = m.alertDue(); assert.strictEqual(a.level, 100); assert.strictEqual(m.alertDue(), null);
  m.flush(); assert.ok(JSON.parse(fs.readFileSync(f, 'utf8')).days['2026-12-23']);
});
test('tray speed icon', () => {
  const { short, bitmap } = require('../src/neticon');
  assert.deepStrictEqual(short(0), { v: '0', u: 'B' });
  assert.deepStrictEqual(short(850), { v: '850', u: 'B' });
  assert.deepStrictEqual(short(1536), { v: '1.5', u: 'K' });
  assert.strictEqual(short(2.6 * 1048576).u, 'M');
  const b = bitmap(1234567);
  assert.strictEqual(b.buffer.length, 32 * 32 * 4);
  assert.ok(b.buffer.some((x, i) => i % 4 === 0 && x === 255), 'has white pixels');
});
