const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stale, survey, prune, due } = require('../src/backup-prune');

test('keeps the newest three and only touches backup names', () => {
  const names = [];
  for (let d = 1; d <= 10; d++) names.push(`Diablo memory backup 2026-12-${String(d).padStart(2, '0')}.dmem`);
  names.push('holiday.jpg', 'Diablo memory backup copy.dmem');
  const old = stale(names);
  assert.strictEqual(old.length, 7);
  assert.ok(!old.includes('Diablo memory backup 2026-12-10.dmem') && !old.includes('Diablo memory backup 2026-12-08.dmem'));
});

test('prune goes through From folders and uses the trash', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-'));
  const sub = path.join(root, 'From A13'); fs.mkdirSync(sub);
  for (let d = 1; d <= 9; d++) fs.writeFileSync(path.join(sub, `Diablo memory backup 2026-12-0${d}.dmem`), 'x');
  fs.writeFileSync(path.join(sub, 'keep.txt'), 'x');
  const gone = [];
  const r = await prune({ root, trash: async (p) => { gone.push(path.basename(p)); fs.unlinkSync(p); } });
  assert.strictEqual(r.removed, 6);
  assert.ok(gone.includes('Diablo memory backup 2026-12-01.dmem') && !gone.includes('Diablo memory backup 2026-12-09.dmem'));
  assert.ok(fs.existsSync(path.join(sub, 'keep.txt')));
});

test('names with a time are recognised and sorted by time', () => {
  const names = ['Diablo memory backup 2026-12-27 0800.dmem', 'Diablo memory backup 2026-12-27 2000.dmem', 'Diablo memory backup 2026-12-26.dmem', 'Diablo memory backup 2026-12-28 0100.dmem', 'Diablo memory backup 2026-12-25.dmem'];
  assert.deepStrictEqual(stale(names).sort(), ['Diablo memory backup 2026-12-25.dmem', 'Diablo memory backup 2026-12-26.dmem']);
});

test('survey counts what would go and asks only once a week', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'survey-'));
  for (let d = 1; d <= 5; d++) fs.writeFileSync(path.join(root, `Diablo memory backup 2026-12-0${d} 0900.dmem`), 'xx');
  const s = survey({ root });
  assert.strictEqual(s.all, 5);
  assert.strictEqual(s.old.length, 2);
  assert.strictEqual(s.bytes, 4);
  assert.strictEqual(due(8 * 86400000, 0), true);
  assert.strictEqual(due(3 * 86400000, 1), false);
});
