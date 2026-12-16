'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createIndex } = require('../src/search');
const control = require('../src/control');
const jobs = require('../src/jobs');
const pcsec = require('../src/pcsec');

test('search finds files by name, by words inside, and phone notes', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dbl-'));
  fs.mkdirSync(path.join(d, 'Invoices')); fs.mkdirSync(path.join(d, 'node_modules'));
  fs.writeFileSync(path.join(d, 'Invoices', 'October solar invoice.txt'), 'Customer: Ada. Panel 550W, total 1,200,000 naira');
  fs.writeFileSync(path.join(d, 'plan.md'), 'we must buy an inverter cable next week');
  fs.writeFileSync(path.join(d, 'node_modules', 'hidden.txt'), 'inverter');
  const ix = createIndex({ file: path.join(d, 'idx.json'), folders: () => [d], docs: async () => [{ kind: 'note', title: 'Gate code', text: 'the gate code is 4471', from: 'A13' }] });
  const b = await ix.build(); assert.ok(b.ok); assert.equal(b.docs, 1);
  assert.equal(ix.search('october invoice')[0].name, 'October solar invoice.txt');
  assert.equal(ix.search('inverter').filter((r) => r.path && r.path.includes('node_modules')).length, 0, 'skips node_modules');
  const t = ix.search('inverter cable'); assert.equal(t[0].name, 'plan.md'); assert.equal(t[0].hit, 'text');
  assert.equal(ix.search('gate code')[0].kind, 'note');
  assert.deepEqual(ix.search('zzzz'), []);
  const ix2 = createIndex({ file: path.join(d, 'idx.json'), folders: () => [] }); await ix2.ready; assert.ok(ix2.info().files > 0, 'reloads from disk');
  fs.rmSync(d, { recursive: true });
});

test('commands: understood, risky ones need confirmation, nothing is run by typed name', () => {
  assert.equal(control.parse('Open Notepad').kind, 'app');
  assert.equal(control.parse('please lock the pc').kind, 'lock');
  assert.equal(control.parse('shut down').risky, true);
  assert.equal(control.parse('restart the computer').risky, true);
  assert.equal(control.parse('volume down').dir, 'down');
  assert.equal(control.parse('open downloads').kind, 'folder');
  assert.equal(control.parse('find my invoice').q, 'invoice');
  assert.equal(control.parse('open evil.exe & del c:'), null);
  assert.equal(control.parse('what is the capital of France'), null);
  for (const k of ['lock', 'sleep', 'shutdown', 'restart', 'cancel']) assert.ok(control.commandFor({ kind: k }));
  assert.deepEqual(control.commandFor({ kind: 'app', name: 'notepad' })[1], ['/c', 'start', '', 'notepad.exe']);
});

test('night jobs: due once a day, tidy moves old files and never deletes or overwrites', () => {
  const day = new Date(2026, 11, 16, 1).getTime(); const after = new Date(2026, 11, 16, 3).getTime();
  assert.equal(jobs.due(day, 0, 2), false); assert.equal(jobs.due(after, 0, 2), true); assert.equal(jobs.due(after + 1000, after, 2), false);
  assert.equal(jobs.due(new Date(2026, 11, 17, 3).getTime(), after, 2), true);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dbl-'));
  const old = new Date(2026, 10, 1); const mk = (n, when) => { const p = path.join(d, n); fs.writeFileSync(p, n); fs.utimesSync(p, when, when); };
  mk('a.jpg', old); mk('b.pdf', old); mk('new.jpg', new Date()); mk('weird.xyz', old);
  fs.mkdirSync(path.join(d, 'Diablo sorted', 'Pictures'), { recursive: true }); fs.writeFileSync(path.join(d, 'Diablo sorted', 'Pictures', 'a.jpg'), 'keep me');
  const m = jobs.tidy(d, 14, new Date(2026, 11, 16).getTime());
  assert.deepEqual(m.map((x) => x.name).sort(), ['a.jpg', 'b.pdf']);
  assert.equal(fs.readFileSync(path.join(d, 'Diablo sorted', 'Pictures', 'a.jpg'), 'utf8'), 'keep me');
  assert.ok(fs.existsSync(path.join(d, 'Diablo sorted', 'Pictures', 'a (1).jpg')));
  assert.ok(fs.existsSync(path.join(d, 'new.jpg')) && fs.existsSync(path.join(d, 'weird.xyz')));
  const lines = jobs.report({ received: 3, indexFiles: 12000, indexDocs: 2, moved: 2, freeGb: 9, update: '1.9.0', phonesAway: ['A13'] });
  assert.ok(lines.some((l) => /Only 9 GB/.test(l)) && lines.some((l) => /1\.9\.0/.test(l)) && lines.some((l) => /A13/.test(l)));
  fs.rmSync(d, { recursive: true });
});

test('protection summary speaks plainly', () => {
  const good = pcsec.summarize({ av: true, rt: true, sig: 1, fw: [{ n: 'Domain', e: true }, { n: 'Private', e: true }], startup: 8, freeGb: 120 });
  assert.ok(good.every((r) => r.ok));
  const bad = pcsec.summarize({ av: true, rt: false, sig: 30, fw: [{ n: 'Public', e: false }], startup: 40, freeGb: 4 });
  assert.equal(bad.filter((r) => !r.ok).length, 5);
  assert.equal(pcsec.summarize(null)[0].ok, false);
});

test('phone commands: only the fixed list, off unless switched on, risky ones need the PC owner', () => {
  const ok = (t) => control.parse(t) && !control.parse(t).risky;
  assert.ok(ok('lock the pc') && ok('volume up') && ok('open downloads'));
  for (const bad of ['format c:', 'powershell -c calc', 'open cmd', 'delete my files', 'open ../../x']) assert.equal(control.parse(bad), null, bad);
  assert.equal(control.parse('shut down').risky, true);
  assert.equal(control.parse('sleep').risky, true);
});

test('a huge or damaged index file never blocks startup and is rebuilt small', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dbl-'));
  const f = path.join(d, 'idx.json');
  fs.writeFileSync(f, Buffer.alloc(26 * 1048576, 97));
  const t0 = Date.now(); const ix = createIndex({ file: f, folders: () => [d] });
  assert.ok(Date.now() - t0 < 200, 'creating the index does not read the file synchronously');
  await ix.ready; assert.equal(ix.info().files, 0); assert.equal(fs.existsSync(f), false, 'oversized file removed');
  fs.writeFileSync(f, '{not json'); const ix2 = createIndex({ file: f, folders: () => [] }); await ix2.ready; assert.equal(ix2.info().files, 0);
  fs.writeFileSync(path.join(d, 'a.txt'), 'x'.repeat(5000));
  await ix2.build(); const sz = fs.statSync(f).size; assert.ok(sz < 5000, 'snippets are short: ' + sz);
  fs.rmSync(d, { recursive: true });
});

test('this PC is never mistaken for a paired phone', () => {
  const { selfAddress } = require('../src/phones');
  const own = Object.values(os.networkInterfaces()).flat().find((a) => a && !a.internal);
  assert.equal(selfAddress('127.0.0.1'), true); assert.equal(selfAddress('::ffff:127.0.0.1'), true);
  if (own) assert.equal(selfAddress(own.address), true);
  assert.equal(selfAddress('203.0.113.77'), false);
});
