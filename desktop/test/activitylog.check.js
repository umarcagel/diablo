const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createLog, parseClear, parseShow, alertFor, BIG_BYTES, DAY_MS } = require('../src/activitylog');

const NOW = Date.parse('2026-12-21T12:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'alog-'));
const ago = (d) => NOW - d * DAY_MS;

test('keeps every entry with no limit, until cleared', () => {
  const log = createLog(tmp(), () => NOW);
  for (let i = 0; i < 3000; i++) log.append({ at: ago(i % 4), dir: 'in', name: 'f' + i, ok: true });
  assert.strictEqual(log.size().entries, 3000);
  assert.strictEqual(log.days().length, 4);
  assert.strictEqual(log.recent(5).length, 5);
});

test('clear keeps the last N days, or nothing', () => {
  const log = createLog(tmp(), () => NOW);
  for (const d of [0, 1, 6, 7, 20, 40]) log.append({ at: ago(d), summary: 'day ' + d, ok: true });
  assert.strictEqual(log.clear(7), 3, 'removes the days older than the newest 7');
  assert.strictEqual(log.size().entries, 3);
  assert.strictEqual(log.clear(0), 3);
  assert.strictEqual(log.size().entries, 0);
});

test('a damaged last line never stops the log', () => {
  const dir = tmp(); const log = createLog(dir, () => NOW);
  log.append({ at: ago(0), summary: 'good', ok: true });
  fs.appendFileSync(path.join(dir, '2026-12-21.jsonl'), '{"broken');
  log.append({ at: ago(0), summary: 'after', ok: true });
  assert.ok(log.recent(10).some((e) => e.summary === 'after'));
});

test('since() reads only the days asked for', () => {
  const log = createLog(tmp(), () => NOW);
  for (const d of [0, 1, 2, 5]) log.append({ at: ago(d), summary: 'x' + d, ok: true });
  assert.strictEqual(log.since(1).total, 1);
  assert.strictEqual(log.since(3).total, 3);
});

test('commands', () => {
  assert.deepStrictEqual(parseClear('clear activity except the last 7 days'), { keep: 7 });
  assert.deepStrictEqual(parseClear('keep only the last 30 days of activity'), { keep: 30 });
  assert.deepStrictEqual(parseClear('clear all activity'), { keep: 0 });
  assert.strictEqual(parseClear('clear my downloads'), null);
  assert.strictEqual(parseClear('what is the activity'), null);
  assert.deepStrictEqual(parseShow('show activity'), { days: 1 });
  assert.deepStrictEqual(parseShow('show my activity for the last 3 days'), { days: 3 });
  assert.strictEqual(parseShow('show me the weather'), null);
});

test('size alert', () => {
  const base = { loadMs: 10, entries: 9000, now: NOW };
  assert.strictEqual(alertFor({ ...base, bytes: 1e6, last: null }), null);
  assert.strictEqual(alertFor({ ...base, bytes: BIG_BYTES + 1, last: null }).reason, 'big');
  assert.strictEqual(alertFor({ ...base, bytes: 1e6, loadMs: 3000, last: null }).reason, 'slow');
  assert.strictEqual(alertFor({ ...base, bytes: BIG_BYTES + 1, last: { at: NOW - 3600000, bytes: BIG_BYTES } }), null);
  assert.strictEqual(alertFor({ ...base, bytes: BIG_BYTES + 1, last: { at: NOW - 2 * DAY_MS, bytes: BIG_BYTES } }), null);
  assert.strictEqual(alertFor({ ...base, bytes: BIG_BYTES * 2, last: { at: NOW - 2 * DAY_MS, bytes: BIG_BYTES } }).reason, 'big');
  assert.strictEqual(alertFor({ ...base, bytes: BIG_BYTES + 1, last: { at: NOW - 4 * DAY_MS, bytes: BIG_BYTES } }).reason, 'big');
});
