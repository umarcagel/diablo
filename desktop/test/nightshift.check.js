'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { createNightShift } = require('../src/nightshift');

function setup(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ns-'));
  const phoneFiles = { '/sd/DCIM/Camera': [{ n: 'a.jpg', d: false, s: 6 * 1048576, p: '/sd/DCIM/Camera/a.jpg' }, { n: 'v.mp4', d: false, s: 20, p: '/sd/DCIM/Camera/v.mp4' }, { n: 'dup.mp4', d: false, s: 20, p: '/sd/DCIM/Camera/dup.mp4' }, { n: 'notes.txt', d: false, s: 3, p: '/sd/DCIM/Camera/notes.txt' }] };
  const content = { '/sd/DCIM/Camera/a.jpg': Buffer.alloc(6 * 1048576, 1), '/sd/DCIM/Camera/v.mp4': Buffer.alloc(20, 7), '/sd/DCIM/Camera/dup.mp4': Buffer.alloc(20, 7) };
  let bat = 80; const fetched = [];
  const phones = {
    list: async (pid, p) => (p === '' ? { ok: true, entries: [{ n: 'sd', d: true, s: 0, p: '/sd' }] } : phoneFiles[p] ? { ok: true, entries: phoneFiles[p] } : { ok: false, error: 'not shared' }),
    fetchFile: async (pid, remote, dest) => { fetched.push(remote); if (over.cutShort) { fs.writeFileSync(dest, Buffer.alloc(3)); return { ok: true }; } fs.writeFileSync(dest, content[remote]); return { ok: true }; },
  };
  const ns = createNightShift({ file: path.join(dir, 'ns.json'), phones, peers: () => [{ pid: 'a', name: 'A06', kind: 'phone' }, { pid: 'p', name: 'PC2', kind: 'pc' }], status: () => ({ online: true, bat }), destRoot: () => dir, shrink: async (f) => { fs.writeFileSync(f, Buffer.alloc(1048576)); return { saved: 5 * 1048576 }; }, minBat: 30 });
  return { ns, dir, setBat: (b) => { bat = b; }, fetched };
}

test('copies new media, checks size, removes exact duplicates, shrinks big photos', async () => {
  const { ns, dir, fetched } = setup();
  const r = await ns.run();
  assert.strictEqual(r.copied, 3); assert.strictEqual(r.dups, 1); assert.strictEqual(r.shrunk, 1);
  assert.ok(!fetched.includes('/sd/DCIM/Camera/notes.txt'), 'only photos and videos');
  const v = ns.verified('a');
  assert.strictEqual(v.items.length, 3); assert.ok(v.items.every((i) => fs.existsSync(i.p)));
  assert.strictEqual(v.items.find((i) => i.n === 'dup.mp4').p, v.items.find((i) => i.n === 'v.mp4').p, 'duplicate points at the first copy');
  assert.match(ns.summary(r).join(' '), /copied 3/);
  const again = await ns.run(); assert.strictEqual(again.copied, 0); assert.strictEqual(fetched.length, 3, 'nothing is copied twice');
  assert.deepStrictEqual(ns.verified('a', 0, 2).next, 2);
});

test('a copy of the wrong size is never listed as safe, and a low battery pauses the work', async () => {
  const bad = setup({ cutShort: true }); const r = await bad.ns.run();
  assert.strictEqual(r.copied, 0); assert.ok(r.failed >= 1); assert.strictEqual(bad.ns.verified('a').items.length, 0);
  const low = setup(); low.setBat(20); const r2 = await low.ns.run();
  assert.strictEqual(r2.copied, 0); assert.match(r2.phones[0].state, /low battery/);
});
