const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createLog } = require('../src/activitylog');
const D = require('../src/daily');

const NOW = new Date(2026, 11, 26, 13, 0, 0).getTime(); // 26 Dec 2026, 1 pm local
const at = (daysAgo, h) => { const d = new Date(NOW); d.setDate(d.getDate() - daysAgo); d.setHours(h, 5, 0, 0); return d.getTime(); };
const mk = () => createLog(fs.mkdtempSync(path.join(os.tmpdir(), 'dly-')), () => NOW);

test('ready only from noon, once a day', () => {
  assert.strictEqual(D.summaryDue(null, new Date(2026, 11, 26, 11, 59)), false);
  assert.strictEqual(D.summaryDue(null, new Date(2026, 11, 26, 12, 0)), true);
  assert.strictEqual(D.summaryDue('2026-12-26', new Date(2026, 11, 26, 15, 0)), false);
  assert.strictEqual(D.summaryDue('2026-12-25', new Date(2026, 11, 26, 15, 0)), true);
});

test('counts yesterday only, by the local day', () => {
  const log = mk();
  log.append({ at: at(1, 0), cat: 'file', dir: 'in', name: 'a.jpg', from: 'Galaxy A06', size: 2097152, ok: true, summary: 'x' });
  log.append({ at: at(1, 23), cat: 'file', dir: 'out', name: 'b.mp4', to: 'Galaxy A06', size: 1048576, ok: true, summary: 'x' });
  log.append({ at: at(1, 10), cat: 'file', dir: 'in', name: 'c.jpg', from: 'Galaxy A06', ok: false, summary: 'x' });
  log.append({ at: at(0, 9), cat: 'file', dir: 'in', name: 'today.jpg', ok: true, summary: 'x' });
  log.append({ at: at(2, 9), cat: 'file', dir: 'in', name: 'old.jpg', ok: true, summary: 'x' });
  const r = D.summaryFor(log, NOW);
  assert.strictEqual(r.total, 3);
  assert.strictEqual(r.failed, 1);
  const text = r.lines.join('\n');
  assert.match(text, /1 file received \(2\.0 MB\)/); assert.match(text, /1 file sent \(1\.0 MB\)/); assert.match(text, /1 did not finish/);
  assert.match(text, /Galaxy A06/); assert.match(text, /Problems: File transfers 1/);
  assert.doesNotMatch(text, /today\.jpg|a\.jpg/, 'file names are never quoted');
});

test('night shift, actions and an empty day', () => {
  const log = mk();
  log.append({ at: at(1, 2), cat: 'event', summary: 'Night shift: 12 videos on the phone, 12 safely on the PC', ok: true });
  log.append({ at: at(1, 14), cat: 'event', summary: 'Ran on this PC: opened Notepad', ok: true });
  const r = D.summaryFor(log, NOW);
  assert.match(r.lines.join('\n'), /Night shift: 12 videos/); assert.match(r.lines.join('\n'), /Things done on this PC for you: 1/);
  const empty = D.summaryFor(mk(), NOW);
  assert.match(empty.lines[0], /nothing was logged/);
});

test('busier or quieter than usual', () => {
  const log = mk();
  for (let d = 2; d <= 5; d++) for (let i = 0; i < 10; i++) log.append({ at: at(d, 9), cat: 'event', summary: 'e', ok: true });
  for (let i = 0; i < 30; i++) log.append({ at: at(1, 9), cat: 'event', summary: 'e', ok: true });
  assert.match(D.summaryFor(log, NOW).lines[0], /busier than usual/);
});

test('the ask is understood', () => {
  for (const s of ['daily summary', "yesterday's summary", 'what happened yesterday', 'show the daily report']) assert.ok(D.isDailyAsk(s), s);
  for (const s of ['send the summary to my phone and then delete everything from last week', 'open notepad']) assert.ok(!D.isDailyAsk(s), s);
});

test('issues report: groups repeats, blanks private text, reads the error log, recognises the command', () => {
  const day = new Date(2027, 0, 1);
  const at = (h) => new Date(2027, 0, 1, h).getTime();
  const entries = [{ at: at(9), cat: 'file', ok: false, summary: 'Could not send “Secret.docx” to C:\\Users\\me\\Docs\\x.docx' }, { at: at(10), cat: 'file', ok: false, summary: 'Could not send “Other.docx” to C:\\Users\\me\\Docs\\y.docx' }, { at: at(11), cat: 'file', ok: true, summary: 'Sent a file' }];
  const log = new Date(2027, 0, 1, 12).toISOString() + ' daily summary: boom\n    at stack line\n' + new Date(2026, 11, 20).toISOString() + ' old: skip';
  const errs = D.errorsOn(log, day);
  assert.strictEqual(errs.length, 1);
  const r = D.buildIssues(entries, errs, { version: '1.29.57', os: 'Windows 10', pc: 'PC', label: 'Friday 1 January' });
  assert.strictEqual(r.problems, 3);
  assert.ok(r.text.includes('2×') && r.text.includes('daily summary: boom') && r.text.includes('For Claude:'));
  assert.ok(!r.text.includes('Secret') && !r.text.includes('Users'));
  assert.ok(D.buildIssues([{ at: at(9), cat: 'file', ok: true, summary: 'x' }], [], { version: '1', os: 'w', pc: 'p', label: 'l' }).text.includes('No problems'));
  assert.deepStrictEqual(D.isIssuesAsk('issues report'), { daysAgo: 1 });
  assert.strictEqual(D.isIssuesAsk('daily summary'), null);
});
