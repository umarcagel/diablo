'use strict';
const test = require('node:test'); const assert = require('node:assert');
const core = require('../src/engine-core');
const MY_PC = { cpuModel: 'Intel(R) Pentium(R) CPU N3530 @ 2.16GHz', cores: 4, totalRamGB: 8, freeRamGB: 2.5, freeDiskGB: 100, hdd: true };
const GOOD_PC = { cpuModel: 'Intel(R) Core(TM) i7-10700 CPU @ 2.90GHz', cores: 16, totalRamGB: 16, freeRamGB: 10, freeDiskGB: 200, hdd: false };

test('the PC check warns about weak PCs and never says "blocked"', () => {
  const a = core.pcCheck(MY_PC); assert.strictEqual(a.level, 'poor'); assert.match(a.headline, /waste of time/); assert.match(a.headline, /can still download/); assert.ok(a.reasons.length >= 3);
  const b = core.pcCheck(GOOD_PC); assert.strictEqual(b.level, 'good'); assert.deepStrictEqual(b.reasons, []);
  assert.strictEqual(core.pcCheck({ ...GOOD_PC, hdd: true }).level, 'slow');
  assert.strictEqual(core.pcCheck({ ...GOOD_PC, totalRamGB: 3 }).level, 'poor');
  assert.ok(core.oldCpu('Intel(R) Celeron(R) CPU J1900') && core.oldCpu('Intel Pentium Gold G5400') && !core.oldCpu('Intel Core i5-8250U') && !core.oldCpu('AMD Ryzen 5 5600H'));
});
test('every model is described with a size, a purpose and how it fits this PC', () => {
  const l = core.describeCatalog(MY_PC, ['qwen25-05b']);
  assert.strictEqual(l.length, core.CATALOG.length);
  assert.ok(l.every((m) => m.sizeMB > 0 && m.about && m.good && m.url.startsWith('https://') && /\.gguf$/.test(m.file) && m.fit.note));
  assert.strictEqual(l.find((m) => m.id === 'qwen25-05b').installed, true);
  assert.strictEqual(l.find((m) => m.id === 'qwen25-7b').fit.level, 'tight'); assert.strictEqual(core.describeCatalog({ ...MY_PC, totalRamGB: 4 }).find((m) => m.id === 'qwen25-7b').fit.level, 'too-big');
  assert.strictEqual(l[0].fit.level, 'good'); // best fits first
  assert.strictEqual(new Set(core.CATALOG.map((m) => m.id)).size, core.CATALOG.length);
});
test('simple questions use the small model and hard ones the big one that fits', () => {
  const small = core.CATALOG.find((m) => m.id === 'qwen25-05b'); const mid = core.CATALOG.find((m) => m.id === 'qwen25-15b'); const big = core.CATALOG.find((m) => m.id === 'qwen25-3b');
  assert.strictEqual(core.pickModel('what is 2+2', [mid, small], GOOD_PC).id, 'qwen25-05b');
  assert.strictEqual(core.pickModel('Explain why the sky is blue', [mid, small], GOOD_PC).id, 'qwen25-15b');
  assert.strictEqual(core.pickModel('Explain why the sky is blue', [big, small], { ...GOOD_PC, freeRamGB: 1 }).id, 'qwen25-05b', 'too little free memory: stays small');
  assert.strictEqual(core.pickModel('hi', [small], GOOD_PC).id, 'qwen25-05b'); assert.strictEqual(core.pickModel('hi', [], GOOD_PC), null);
});
