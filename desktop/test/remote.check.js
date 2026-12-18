'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createRemote, lineFor, HELPER } = require('../src/remote');

test('every action becomes one safe line, unknown ones are refused', () => {
  assert.equal(lineFor({ k: 'move', dx: 5.4, dy: -3 }), 'm 5 -3');
  assert.equal(lineFor({ k: 'move', dx: 999999, dy: 0 }), 'm 3000 0');
  assert.equal(lineFor({ k: 'abs', x: 0.5, y: 2 }), 'a 5000 10000');
  assert.equal(lineFor({ k: 'click', b: 'r' }), 'c r');
  assert.equal(lineFor({ k: 'click', b: 'x; rm' }), 'c l');
  assert.equal(lineFor({ k: 'scroll', dy: -3 }), 'w -3');
  assert.equal(lineFor({ k: 'text', text: 'héllo\nworld' }), 't ' + Buffer.from('héllo\nworld').toString('base64'));
  assert.equal(lineFor({ k: 'text', text: '' }), null);
  assert.equal(lineFor({ k: 'key', key: 'Alt+Tab' }), 'k 18,9');
  assert.equal(lineFor({ k: 'key', key: 'playpause' }), 'k 179');
  assert.equal(lineFor({ k: 'key', key: 'format c' }), null);
  assert.equal(lineFor({ k: 'shell', cmd: 'calc' }), null);
  assert.equal(lineFor(null), null);
  assert.ok(HELPER.includes('SendInput') && HELPER.includes('SetProcessDPIAware'));
  assert.ok(HELPER.includes('SystemParametersInfo(0x57') && HELPER.includes('mouse_event(1, 1, 0'), 'wakes a hidden cursor');
});

test('input starts the helper once, batches go through, idle stops it, screens are cached briefly', async () => {
  const written = []; let spawns = 0; let killed = 0; const actives = [];
  const r = createRemote({
    spawnHelper: () => { spawns++; return { stdin: { write: (s) => written.push(s), end() {} }, kill: () => { killed++; } }; },
    capture: async (w) => ({ jpeg: Buffer.from('JPEG' + w), w, h: 9 }),
    onActive: (on) => actives.push(on), idleMs: 60,
  });
  assert.deepEqual(r.input({ batch: [{ k: 'move', dx: 1, dy: 2 }, { k: 'click' }, { k: 'bogus' }] }), { ok: true });
  assert.deepEqual(r.input({ k: 'key', key: 'enter' }), { ok: true });
  assert.equal(spawns, 1);
  assert.deepEqual(written, ['m 1 2\nc l\n', 'k 13\n']);
  assert.equal(r.input({ batch: [{ k: 'nope' }] }).ok, false);
  const a = await r.screen({ w: 500 }); const b = await r.screen({ w: 500 });
  assert.equal(a.ok, true); assert.equal(Buffer.from(a.img, 'base64').toString(), 'JPEG500'); assert.equal(a, b);
  await new Promise((res) => setTimeout(res, 150));
  assert.equal(r.active(), false); assert.equal(killed, 1); assert.deepEqual(actives, [true, false]);
});
