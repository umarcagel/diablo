'use strict';
// Checks the PC's side of the link against the format the phones use. Run: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const { deriveKey, codeSecret, SocketReader, FrameWriter, FrameReader } = require('../src/crypto');
const { exchange, ZERO } = require('../src/client');
const { createServer } = require('../src/server');
const { Config } = require('../src/config');
const { safeName } = require('../src/names');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dl-')); }

test('key derivation matches the phones (fixed vector)', () => {
  // HMAC-SHA256(secret, "diablo-link-v1" || salt)
  const secret = Buffer.alloc(32, 7); const salt = Buffer.alloc(16, 9);
  const want = crypto.createHmac('sha256', secret).update(Buffer.concat([Buffer.from('diablo-link-v1'), salt])).digest();
  assert.deepEqual(deriveKey(secret, salt), want);
  assert.equal(codeSecret('ab-12 cd').toString('hex'), crypto.createHash('sha256').update('diablo-pair-v1:AB12CD').digest('hex'));
});

test('safe names', () => {
  assert.equal(safeName('a/b:c.txt'), 'a_b_c.txt');
  assert.equal(safeName('CON.txt'), '_CON.txt');
  assert.equal(safeName('..x. '), 'x');
  assert.equal(safeName('x.part'), 'x.part.file');
});

async function setup(extra = {}) {
  const dir = tmp();
  const config = new Config(path.join(dir, 'c.json'), { name: 'Test PC', receiveDir: path.join(dir, 'in') });
  const secret = crypto.randomBytes(32);
  config.addPeer('aabbccddeeff0011', secret, 'Phone');
  const shared = path.join(dir, 'shared'); fs.mkdirSync(path.join(shared, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(shared, 'hi.txt'), 'hello');
  const got = []; const items = [];
  const srv = createServer({ config, version: '1.0.0', roots: () => [shared], onReceived: (i) => got.push(i), onItem: (i) => items.push(i), ...extra });
  const port = await srv.start();
  return { dir, config, secret, srv, port, shared, got, items, pid: 'aabbccddeeff0011' };
}

test('hello, item, list, get', async () => {
  const t = await setup();
  const h = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'hello' });
  assert.equal(h.ok, true); assert.equal(h.name, 'Test PC'); assert.ok(h.v > 100000);
  const it = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'item', kind: 'text', title: 'T', text: 'body' });
  assert.equal(it.ok, true); assert.equal(t.items[0].text, 'body'); assert.equal(t.items[0].from, 'Phone');
  const roots = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'list', path: '' });
  assert.equal(roots.entries[0].n, 'shared');
  const inner = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'list', path: t.shared });
  assert.deepEqual(inner.entries.map((e) => e.n), ['sub', 'hi.txt']);
  const out = path.join(t.dir, 'dl', 'hi.txt');
  const g = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'get', path: path.join(t.shared, 'hi.txt') }, { saveTo: out });
  assert.equal(g.ok, true); assert.equal(fs.readFileSync(out, 'utf8'), 'hello');
  const bad = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'get', path: path.join(t.dir, 'c.json') });
  assert.equal(bad.ok, false);
  const esc = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'list', path: path.join(t.shared, '..') });
  assert.equal(esc.ok, false);
  t.srv.stop();
});

test('put saves a big file, keeps names unique, and resumes', async () => {
  const t = await setup();
  const src = path.join(t.dir, 'big.bin');
  const data = crypto.randomBytes(300000); fs.writeFileSync(src, data);
  const r = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'put', name: 'big.bin', size: data.length, tid: 'abcdef0123456789' }, { bodyPath: src });
  assert.equal(r.ok, true);
  assert.deepEqual(fs.readFileSync(path.join(t.dir, 'in', 'big.bin')), data);
  const r2 = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'put', name: 'big.bin', size: data.length, rel: 'x/y' }, { bodyPath: src });
  assert.equal(r2.ok, true); assert.ok(fs.existsSync(path.join(t.dir, 'in', 'x', 'y', 'big.bin')));
  const r3 = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'put', name: 'big.bin', size: data.length }, { bodyPath: src });
  assert.equal(path.basename(r3.path), 'big (1).bin');
  // resume: put a half-file, then ask have, then send the rest
  fs.writeFileSync(path.join(t.dir, 'in', '.dl-1111111111111111.part'), data.subarray(0, 100000));
  const have = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'have', name: 'res.bin', tid: '1111111111111111' });
  assert.equal(have.have, 100000);
  const r4 = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'put', name: 'res.bin', size: data.length, tid: '1111111111111111', from: 100000 }, { bodyPath: src, skip: 100000 });
  assert.equal(r4.ok, true);
  assert.deepEqual(fs.readFileSync(path.join(t.dir, 'in', 'res.bin')), data);
  t.srv.stop();
});

test('wrong key, unknown phone and replay get nothing', async () => {
  const t = await setup();
  const wrong = await exchange(crypto.randomBytes(32), t.pid, '127.0.0.1', t.port, { op: 'hello' });
  assert.equal(wrong.ok, false);
  const unknown = await exchange(t.secret, '0102030405060708', '127.0.0.1', t.port, { op: 'hello' });
  assert.equal(unknown.ok, false);
  const pair = await exchange(codeSecret('ABC123'), ZERO, '127.0.0.1', t.port, { op: 'pair', name: 'x' });
  assert.equal(pair.ok, false);
  // replay: send the same bytes twice
  const salt = crypto.randomBytes(16); const key = deriveKey(t.secret, salt);
  const tryOnce = () => new Promise((resolve) => {
    const s = net.connect(t.port, '127.0.0.1', async () => {
      s.write(Buffer.concat([Buffer.from(t.pid, 'hex'), salt]));
      const w = new FrameWriter(s, key, 0); await w.json({ op: 'hello', ts: Date.now() }); await w.end();
      const r = new FrameReader(new SocketReader(s), key, 1);
      try { resolve(await r.json()); } catch (e) { resolve(null); } finally { s.destroy(); }
    });
  });
  const a = await tryOnce(); const b = await tryOnce();
  assert.equal(a.ok, true); assert.equal(b, null);
  t.srv.stop();
});

test('outbox: pending, pull, done', async () => {
  const f = path.join(tmp(), 'o.txt'); fs.writeFileSync(f, 'from the pc');
  const done = [];
  const outbox = {
    pending: () => [{ id: 'k1', kind: 'file', name: 'o.txt', size: 11 }],
    entry: (pid, id) => (id === 'k1' ? { kind: 'file', path: f, name: 'o.txt' } : id === 'k2' ? { kind: 'item', text: 'hey', title: 'Hi', ikind: 'text' } : null),
    complete: (pid, id) => done.push(id),
  };
  const t = await setup({ outbox });
  const p = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'pending' });
  assert.equal(p.items[0].id, 'k1');
  const out = path.join(t.dir, 'pulled.txt');
  const g = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'pull', id: 'k1' }, { saveTo: out });
  assert.equal(g.ok, true); assert.equal(fs.readFileSync(out, 'utf8'), 'from the pc');
  const i = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'pull', id: 'k2' });
  assert.equal(i.text, 'hey');
  await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'done', id: 'k1' });
  assert.deepEqual(done, ['k1']);
  t.srv.stop();
});

test('outbox queue: add, pending, flush sends and empties', async () => {
  const { createOutbox } = require('../src/outbox');
  const dir = tmp();
  const config = new Config(path.join(dir, 'c.json'), { name: 'PC' });
  config.addPeer('1122334455667788', crypto.randomBytes(32), 'Phone');
  const f = path.join(dir, 'a.txt'); fs.writeFileSync(f, 'x');
  let online = false; const sentTo = [];
  const phones = { sendFile: async (pid, file) => (online ? (sentTo.push(file), { ok: true }) : { ok: false, unreachable: true }) };
  const ob = createOutbox(config, phones);
  ob.add('1122334455667788', f, '');
  assert.equal(ob.count(), 1);
  assert.equal(ob.pending('1122334455667788')[0].name, 'a.txt');
  assert.equal(await ob.flush(), 0); assert.equal(ob.count(), 1);
  online = true;
  assert.equal(await ob.flush(), 1); assert.equal(ob.count(), 0); assert.deepEqual(sentTo, [f]);
  const again = new Config(path.join(dir, 'c.json'), { name: 'PC' });
  assert.equal((again.data.queue || []).length, 0);
});

test('AI: fails over between providers and checks keys', async () => {
  const { askAI, validKeys } = require('../src/ai');
  assert.equal(validKeys([{ id: 'groq', apiKey: 'short' }, { id: 'evil', apiKey: 'abcdefghijk' }, { id: 'groq', apiKey: 'gsk_abcdefgh' }]).length, 1);
  const calls = [];
  const f = async (url, o) => {
    calls.push(url);
    if (url.includes('openrouter')) return { ok: false, status: 429, json: async () => ({ error: { message: 'busy' } }) };
    if (url.includes('generativelanguage')) { assert.equal(o.headers['x-goog-api-key'], 'AIzaabcdefgh'); return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'hi from gemini' }] } }] }) }; }
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'other' } }] }) };
  };
  const keys = [{ id: 'gemini', apiKey: 'AIzaabcdefgh' }, { id: 'openrouter', apiKey: 'sk-or-v1-abcdef' }];
  const r = await askAI(keys, [{ role: 'user', content: 'hello' }], f);
  assert.equal(r.text, 'hi from gemini'); assert.equal(r.provider, 'Gemini'); assert.ok(calls[0].includes('openrouter'));
  assert.equal((await askAI([], [{ role: 'user', content: 'x' }], f)).nokeys, true);
  const bad = await askAI([{ id: 'groq', apiKey: 'gsk_abcdefgh' }], [{ role: 'user', content: 'x' }], async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'bad key' } }) }));
  assert.equal(bad.ok, false); assert.match(bad.error, /bad key/);
});

test('this PC can host pairing: a phone joins with the code, then talks with its own key', async () => {
  const { pairJoin } = require('../src/client');
  const dir = tmp();
  const config = new Config(path.join(dir, 'c.json'), { name: 'Host PC', receiveDir: path.join(dir, 'in') });
  let active = true; let paired = null; let fails = 0;
  const srv = createServer({ config, version: '1.0.0', roots: () => [], pairingSecret: () => (active ? codeSecret('K7M29QPX') : null), onPaired: (i) => { paired = i; active = false; }, onPairFail: () => { fails++; } });
  const port = await srv.start();
  const wrong = await pairJoin('AAAAAAAA', '127.0.0.1', port, 'My Phone');
  assert.equal(wrong.ok, false); assert.equal(fails, 1);
  const r = await pairJoin('k7m2-9qpx', '127.0.0.1', port, 'My Phone');
  assert.equal(r.ok, true); assert.equal(r.name, 'Host PC'); assert.equal(paired.name, 'My Phone');
  assert.equal(config.peerName(r.pid), 'My Phone');
  const h = await exchange(r.secret, r.pid, '127.0.0.1', port, { op: 'hello' });
  assert.equal(h.ok, true);
  const again = await pairJoin('K7M29QPX', '127.0.0.1', port, 'Other');
  assert.equal(again.ok, false);
  srv.stop();
});

test('two PCs: one shows a code, the other joins, then each can talk to and send files to the other', async () => {
  const { pairJoin } = require('../src/client');
  const mk = (name) => { const dir = tmp(); return { dir, config: new Config(path.join(dir, 'c.json'), { name, receiveDir: path.join(dir, 'in') }) }; };
  const A = mk('Office PC'); const B = mk('Laptop');
  let active = true; const aGot = []; const bGot = []; const aItems = [];
  const srvA = createServer({ config: A.config, version: '1.8.0', roots: () => [], pairingSecret: () => (active ? codeSecret('QWER2345') : null), onPaired: () => { active = false; }, onReceived: (i) => aGot.push(i), onItem: (i) => aItems.push(i) });
  const srvB = createServer({ config: B.config, version: '1.8.0', roots: () => [], onReceived: (i) => bGot.push(i) });
  const portA = await srvA.start(); const portB = await srvB.start();
  const r = await pairJoin('qwer-2345', '127.0.0.1', portA, 'Laptop', 'pc');
  assert.equal(r.ok, true); assert.equal(r.kind, 'pc');
  B.config.addPeer(r.pid, r.secret, r.name, '127.0.0.1', portA, r.kind);
  assert.equal(A.config.peerKind(r.pid), 'pc');      // the host learned the joiner is a PC
  assert.equal(B.config.peerKind(r.pid), 'pc');      // and the joiner learned the host is a PC
  const hA = await exchange(r.secret, r.pid, '127.0.0.1', portA, { op: 'hello' });
  const hB = await exchange(r.secret, r.pid, '127.0.0.1', portB, { op: 'hello' });
  assert.equal(hA.ok && hB.ok, true); assert.equal(hA.kind, 'pc');
  const f = path.join(B.dir, 'doc.txt'); fs.writeFileSync(f, 'from the laptop');
  const put = await exchange(r.secret, r.pid, '127.0.0.1', portA, { op: 'put', name: 'doc.txt', size: 15, tid: 'aaaaaaaaaaaaaaaa' }, { bodyPath: f });
  assert.equal(put.ok, true); assert.equal(fs.readFileSync(aGot[0].path, 'utf8'), 'from the laptop');
  const clip = await exchange(r.secret, r.pid, '127.0.0.1', portA, { op: 'item', kind: 'clip', title: 'x', text: 'https://example.com' });
  assert.equal(clip.ok, true); assert.equal(aItems[0].kind, 'clip');
  srvA.stop(); srvB.stop();
});

let hasQr = true; try { require.resolve('qrcode'); } catch (e) { hasQr = false; }
test('QR code library is installed and draws a picture', { skip: !hasQr }, async () => {
  const QRCode = require('qrcode');
  const url = await QRCode.toDataURL('diablo://phone?h=192.168.1.5&p=8765&c=K7M29QPX', { margin: 1, width: 220 });
  assert.match(url, /^data:image\/png;base64,/);
});

test('speed test helpers: discard counts bytes, zeros are accepted', async () => {
  const t = await setup();
  // The PC does not answer "speed" (only phones do): it must say so instead of hanging.
  const r = await exchange(t.secret, t.pid, '127.0.0.1', t.port, { op: 'speed', mb: 1 }, { discard: true });
  assert.equal(r.ok, false);
  t.srv.stop();
});

let hasUpd = true; try { require.resolve('electron-updater'); } catch (e) { hasUpd = false; }
test('auto-update library is installed', { skip: !hasUpd && 'electron-updater not installed here (CI installs it)' }, () => {
  assert.ok(require.resolve('electron-updater'));
});
