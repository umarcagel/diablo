'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { createPowers } = require('../src/pcpowers');
const doctext = require('../src/doctext');

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dpow-'));
  const dirs = {}; for (const n of ['downloads', 'documents', 'desktop', 'pictures', 'videos', 'music']) { dirs[n] = path.join(home, n); fs.mkdirSync(dirs[n]); }
  let log = []; const calls = []; const trashed = [];
  const old = Date.now() - 7200000;
  const mk = (dir, name, body = 'x') => { const f = path.join(dir, name); fs.writeFileSync(f, body); fs.utimesSync(f, old / 1000, old / 1000); return f; };
  const P = createPowers({
    home, dirs, caseless: false, run: async (c, a) => { calls.push([c, a]); return { e: null, out: '' }; }, shellOpen: async (p) => { calls.push(['open', p]); return true; }, showInFolder() {}, openExternal: (u) => calls.push(['url', u]),
    sleep: async () => {}, hideWindow() {}, keys: (k) => calls.push(['keys', k]), typeText: (t) => calls.push(['type', t]), findShortcut: (n) => (n === 'word' ? 'C:\\Start\\Word.lnk' : null),
    search: (q) => fs.readdirSync(dirs.documents).filter((n) => n.includes(q)).map((n) => ({ name: n, path: path.join(dirs.documents, n) })), indexReady: () => true,
    systemInfo: async () => 'info', screenshot: async () => 'C:\\shot.png', clipboardRead: () => 'clip', clipboardWrite() {}, readText: (p) => doctext.readText(p), summarize: async (t) => 'SUM:' + t.slice(0, 5),
    trash: async (p) => { trashed.push(p); fs.rmSync(p); }, journal: { read: () => log, write: (l) => { log = l; } },
  });
  return { P, home, dirs, mk, calls, trashed, get log() { return log; } };
}

test('places: only the user\'s own folders are allowed', () => {
  const { P, home } = setup();
  assert.ok(P.place('downloads')); assert.ok(P.place('My Documents folder'));
  assert.equal(P.place('C:\\Windows\\System32'), null); assert.equal(P.place('/etc'), null);
  assert.equal(P.place(path.join(home, 'AppData', 'Roaming')), null);
  assert.ok(P.place(path.join(home, 'downloads', 'sub')));
});

test('organize sorts by type, skips fresh files, and undo puts everything back', async () => {
  const { P, dirs, mk } = setup();
  mk(dirs.downloads, 'a.jpg'); mk(dirs.downloads, 'b.pdf'); mk(dirs.downloads, 'c.xyz');
  fs.writeFileSync(path.join(dirs.downloads, 'fresh.jpg'), 'new');
  const r = await P.execute([{ tool: 'organize_folder', args: { folder: 'downloads' } }]);
  assert.match(r.text, /Sorted 3 files/); assert.match(r.text, /undo/);
  assert.ok(fs.existsSync(path.join(dirs.downloads, 'Pictures', 'a.jpg'))); assert.ok(fs.existsSync(path.join(dirs.downloads, 'Documents', 'b.pdf'))); assert.ok(fs.existsSync(path.join(dirs.downloads, 'Other', 'c.xyz')));
  assert.ok(fs.existsSync(path.join(dirs.downloads, 'fresh.jpg')));
  assert.match(P.history().text, /Sorted 3/);
  assert.match(P.undoLast().text, /Put 3 files back/);
  assert.ok(fs.existsSync(path.join(dirs.downloads, 'a.jpg'))); assert.match(P.undoLast().text, /nothing to undo/i);
});

test('find then move and zip use "$last"; delete needs a yes and goes to the bin', async () => {
  const { P, dirs, mk, trashed, calls } = setup();
  mk(dirs.documents, 'invoice-1.txt'); mk(dirs.documents, 'invoice-2.txt'); mk(dirs.documents, 'other.txt');
  const plan = [{ tool: 'find_files', args: { query: 'invoice' } }, { tool: 'move_files', args: { paths: '$last', to: 'desktop' } }];
  assert.equal(P.needsOk(plan), false);
  const r = await P.execute(plan);
  assert.match(r.text, /Moved 2 files/); assert.ok(fs.existsSync(path.join(dirs.desktop, 'invoice-1.txt'))); assert.ok(fs.existsSync(path.join(dirs.documents, 'other.txt')));
  const del = [{ tool: 'find_files', args: { query: 'other' } }, { tool: 'delete_to_bin', args: { paths: '$last' } }];
  assert.equal(P.needsOk(del), true); assert.match(P.describe(del), /Recycle Bin/);
  const d = await P.execute(del); assert.match(d.text, /Recycle Bin/); assert.equal(trashed.length, 1);
  await P.execute([{ tool: 'zip_folder', args: { folder: 'desktop' } }]);
  assert.ok(calls.some((c) => c[0] === 'powershell.exe' && /^Compress-Archive -LiteralPath '.*desktop' -DestinationPath '.*desktop\.zip'$/.test(c[1][3])));
});

test('anything outside the user\'s folders or unknown is refused', async () => {
  const { P, dirs } = setup();
  const r = await P.execute([{ tool: 'move_files', args: { paths: ['C:\\Windows\\notepad.exe'], to: 'desktop' } }, { tool: 'organize_folder', args: { folder: 'C:\\Windows' } }, { tool: 'close_app', args: { name: 'explorer' } }]);
  assert.match(r.text, /do not have any files/); assert.match(r.text, /only sort your own folders/); assert.match(r.text, /will not close/);
  assert.deepEqual(fs.readdirSync(dirs.desktop), []);
});

test('rename: prefix, replace, number; bad characters refused', async () => {
  const { P, dirs, mk } = setup();
  mk(dirs.pictures, 'a.jpg'); mk(dirs.pictures, 'b.jpg');
  await P.execute([{ tool: 'rename_files', args: { folder: 'pictures', mode: 'prefix', a: 'Trip ' } }]);
  assert.deepEqual(fs.readdirSync(dirs.pictures).sort(), ['Trip a.jpg', 'Trip b.jpg']);
  await P.execute([{ tool: 'rename_files', args: { folder: 'pictures', mode: 'number', a: 'Holiday' } }]);
  assert.deepEqual(fs.readdirSync(dirs.pictures).sort(), ['Holiday 001.jpg', 'Holiday 002.jpg']);
  assert.match((await P.execute([{ tool: 'rename_files', args: { folder: 'pictures', mode: 'prefix', a: 'a/b' } }])).text, /cannot be used/);
});

test('the AI answer: JSON is parsed, fences and chatter tolerated, unknown powers dropped, plain text is a normal answer', () => {
  const { P } = setup();
  const p = P.parsePlan('Sure!\n```json\n{"reply":"On it","steps":[{"tool":"open_app","args":{"name":"word"}},{"tool":"format_disk","args":{}}]}\n```');
  assert.equal(p.reply, 'On it'); assert.deepEqual(p.steps.map((x) => x.tool), ['open_app']);
  assert.deepEqual(P.parsePlan('Paris is the capital of France.'), { reply: 'Paris is the capital of France.', steps: [] });
  assert.equal(P.parsePlan('{"reply":"x","steps":' + JSON.stringify(Array(20).fill({ tool: 'lock_pc' })) + '}').steps.length, 8);
  assert.match(P.toolPrompt(), /organize_folder/); assert.match(P.toolPrompt(), /never invent powers/i);
});

test('apps, windows, typing, web and system powers', async () => {
  const { P, calls } = setup();
  const r = await P.execute([{ tool: 'open_app', args: { name: 'word' } }, { tool: 'window', args: { action: 'snap_left' } }, { tool: 'type_text', args: { text: 'hello' } }, { tool: 'open_site', args: { name_or_url: 'javascript:alert(1)' } }, { tool: 'web_search', args: { query: 'a b' } }, { tool: 'system_info', args: {} }]);
  assert.deepEqual(calls.filter((c) => ['open', 'keys', 'type', 'url'].includes(c[0])), [['open', 'C:\\Start\\Word.lnk'], ['keys', 'win+left'], ['type', 'hello'], ['url', 'https://www.google.com/search?q=a%20b']]);
  assert.match(r.text, /only open sites by their link/); assert.match(r.text, /info/);
});

test('help, undo and log phrases are recognised', () => {
  const { P } = setup();
  for (const t of ['what can you do on my pc', 'What can you do?', 'help', 'what are your features']) assert.ok(P.isHelp(t), t);
  assert.ok(!P.isHelp('help me find my invoice')); assert.ok(P.isUndo('undo')); assert.ok(P.isLog('what did you do'));
  assert.match(P.capabilities(), /Recycle Bin/);
});

test('summarise: reads text, Word and PDF files', async () => {
  const { P, dirs } = setup();
  fs.writeFileSync(path.join(dirs.documents, 'n.txt'), 'Hello notes here');
  // a tiny .docx (stored as a real zip with deflate)
  const xml = '<w:document><w:body><w:p><w:r><w:t>Quarterly report &amp; plans</w:t></w:r></w:p><w:p><w:r><w:t>Second line</w:t></w:r></w:p></w:body></w:document>';
  const data = zlib.deflateRawSync(Buffer.from(xml)); const name = Buffer.from('word/document.xml');
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(xml.length, 22); lh.writeUInt16LE(name.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(xml.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42);
  const eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt16LE(1, 8); eo.writeUInt16LE(1, 10); eo.writeUInt32LE(46 + name.length, 12); eo.writeUInt32LE(30 + name.length + data.length, 16);
  fs.writeFileSync(path.join(dirs.documents, 'r.docx'), Buffer.concat([lh, name, data, cd, name, eo]));
  const content = '(Annual budget summary) Tj\n[(Total ) 10 (income is fine for the year)] TJ';
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj\nstream\n'), zlib.deflateSync(Buffer.from(content)), Buffer.from('\nendstream\nendobj\n')]);
  fs.writeFileSync(path.join(dirs.documents, 'b.pdf'), pdf);
  assert.match((await P.execute([{ tool: 'summarize_file', args: { path: path.join(dirs.documents, 'n.txt') } }])).text, /SUM:Hello/);
  assert.equal(doctext.readText(path.join(dirs.documents, 'r.docx')).text, 'Quarterly report & plans\nSecond line');
  assert.match(doctext.readText(path.join(dirs.documents, 'b.pdf')).text, /Annual budget summary/);
  assert.equal(doctext.readText(path.join(dirs.documents, 'x.exe')).ok, false);
});
