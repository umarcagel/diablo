'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { createNightShift } = require('../src/nightshift');

const F = (dir, n, s) => ({ n, d: false, s, p: dir + '/' + n });
const D = (dir, n) => ({ n, d: true, s: 0, p: dir + '/' + n });
function setup(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ns-'));
  const tree = {
    '/storage/emulated/0': [D('/storage/emulated/0', 'DCIM'), D('/storage/emulated/0', 'Android'), D('/storage/emulated/0', 'WhatsApp'), F('/storage/emulated/0', 'root.txt', 4)],
    '/storage/emulated/0/DCIM': [D('/storage/emulated/0/DCIM', 'Camera')],
    '/storage/emulated/0/DCIM/Camera': [F('/storage/emulated/0/DCIM/Camera', 'a.jpg', 6 * 1048576), F('/storage/emulated/0/DCIM/Camera', 'v.mp4', 20), F('/storage/emulated/0/DCIM/Camera', 'dup.mp4', 20), F('/storage/emulated/0/DCIM/Camera', 'notes.txt', 9)],
    '/storage/emulated/0/Android': [F('/storage/emulated/0/Android', 'secret.bin', 5)],
    '/storage/emulated/0/WhatsApp': [D('/storage/emulated/0/WhatsApp', 'Media')],
    '/storage/emulated/0/WhatsApp/Media': [F('/storage/emulated/0/WhatsApp/Media', 'wa.mp4', 30)],
  };
  const content = {};
  for (const l of Object.values(tree)) for (const e of l) if (!e.d) content[e.p] = Buffer.alloc(e.s, e.n === 'dup.mp4' ? 7 : e.n === 'v.mp4' ? 7 : (e.s % 251) + 1);
  let bat = 80; const fetched = []; let free = over.free === undefined ? 100 * 1073741824 : over.free;
  const roots = over.roots || ['/storage/emulated/0', '/storage/emulated/0/DCIM'];
  const phones = {
    list: async (pid, p) => (p === '' ? { ok: true, entries: roots.map((r) => ({ n: path.posix.basename(r), d: true, s: 0, p: r })) } : tree[p] ? { ok: true, entries: tree[p] } : { ok: false, error: 'not shared' }),
    fetchFile: async (pid, remote, dest) => { fetched.push(remote); if (over.cutShort) { fs.writeFileSync(dest, Buffer.alloc(3)); return { ok: true }; } fs.writeFileSync(dest, content[remote]); return { ok: true }; },
  };
  const ns = createNightShift({ file: path.join(dir, 'ns.json'), phones, peers: () => [{ pid: 'a', name: 'A06', kind: 'phone' }, { pid: 'p', name: 'PC2', kind: 'pc' }], status: () => ({ online: true, bat }), destRoot: () => dir, freeBytes: () => free, minBat: 30 });
  return { ns, dir, setBat: (b) => { bat = b; }, fetched, setFree: (f) => { free = f; } };
}

test('copies everything, videos first, exactly as they are, skips Android folder and duplicates', async () => {
  const { ns, fetched } = setup();
  const r = await ns.run();
  assert.ok(!fetched.includes('/storage/emulated/0/Android/secret.bin'), 'system folder skipped');
  assert.ok(fetched.includes('/storage/emulated/0/DCIM/Camera/notes.txt') && fetched.includes('/storage/emulated/0/root.txt') && fetched.includes('/storage/emulated/0/WhatsApp/Media/wa.mp4'), 'every kind of file, in every subfolder');
  assert.strictEqual(fetched.filter((x) => x.includes('/DCIM/Camera/')).length, 4, 'a folder shared inside a bigger one is walked once');
  const firstOther = fetched.findIndex((x) => /\.(jpg|txt)$/.test(x)); const lastVideo = Math.max(...fetched.map((x, i) => (/\.mp4$/.test(x) ? i : -1)));
  assert.ok(lastVideo < firstOther, 'videos come before photos and other files');
  assert.strictEqual(r.shrunk, 0); assert.strictEqual(r.dups, 1);
  const v = ns.verified('a');
  assert.ok(v.items.every((i) => fs.existsSync(i.p)));
  const jpg = v.items.find((i) => i.n === 'a.jpg'); assert.strictEqual(fs.statSync(jpg.p).size, 6 * 1048576, 'photo is not shrunk');
  assert.match(jpg.p, /DCIM - Camera/, 'the old folder naming is kept');
  assert.match(ns.summary(r).join(' '), /3 videos on the phone, 3 safely on the PC/);
  const again = await ns.run(); assert.strictEqual(again.copied, 0); assert.strictEqual(fetched.length, 6, 'nothing is copied twice');
  assert.deepStrictEqual(ns.verified('a', 0, 2).next, 2);
});

test('a copy of the wrong size is never listed as safe, and a low battery pauses the work', async () => {
  const bad = setup({ cutShort: true }); const r = await bad.ns.run();
  assert.strictEqual(r.copied, 0); assert.ok(r.failed >= 1); assert.strictEqual(bad.ns.verified('a').items.length, 0);
  const low = setup(); low.setBat(20); const r2 = await low.ns.run();
  assert.strictEqual(r2.copied, 0); assert.match(r2.phones[0].state, /low battery/);
});

test('a nearly full PC disk pauses the work and says so instead of failing quietly', async () => {
  const t = setup({ free: 1073741824 }); const r = await t.ns.run();
  assert.strictEqual(r.copied, 0); assert.strictEqual(r.diskFull, true); assert.match(t.ns.summary(r).join(' '), /disk is nearly full/);
  t.setFree(100 * 1073741824); const r2 = await t.ns.run(); assert.ok(r2.copied > 0, 'carries on when there is room');
});

test('says what to switch on when the phone shares nothing', async () => {
  const t = setup({ roots: [] }); const r = await t.ns.run();
  assert.match(r.phones[0].state, /Everything on this phone/);
});
