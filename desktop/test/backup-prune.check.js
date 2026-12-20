const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stale, prune } = require('../src/backup-prune');

test('keeps the newest seven and only touches backup names', () => {
  const names = [];
  for (let d = 1; d <= 10; d++) names.push(`Diablo memory backup 2026-12-${String(d).padStart(2, '0')}.dmem`);
  names.push('holiday.jpg', 'Diablo memory backup copy.dmem');
  const old = stale(names);
  assert.deepStrictEqual(old.sort(), ['Diablo memory backup 2026-12-01.dmem', 'Diablo memory backup 2026-12-02.dmem', 'Diablo memory backup 2026-12-03.dmem']);
});

test('prune goes through From folders and uses the trash', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-'));
  const sub = path.join(root, 'From A13'); fs.mkdirSync(sub);
  for (let d = 1; d <= 9; d++) fs.writeFileSync(path.join(sub, `Diablo memory backup 2026-12-0${d}.dmem`), 'x');
  fs.writeFileSync(path.join(sub, 'keep.txt'), 'x');
  const gone = [];
  const r = await prune({ root, trash: async (p) => { gone.push(path.basename(p)); fs.unlinkSync(p); } });
  assert.strictEqual(r.removed, 2);
  assert.deepStrictEqual(gone.sort(), ['Diablo memory backup 2026-12-01.dmem', 'Diablo memory backup 2026-12-02.dmem']);
  assert.ok(fs.existsSync(path.join(sub, 'keep.txt')));
});
