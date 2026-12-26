'use strict';
// Run by .github/workflows/share-lessons.yml for each new issue. Reads the report from the issue body (event payload file),
// updates votes.json and lessons.json. Anything that does not pass validation is ignored.
const fs = require('fs');
const path = require('path');
const { parseReport, tally, collect } = require('./validate');

const read = (f, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8')); } catch (e) { return fallback; } };
const write = (f, v) => fs.writeFileSync(path.join(__dirname, f), JSON.stringify(v, null, 1) + '\n');

function main() {
  const ev = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const report = parseReport(ev.issue && ev.issue.body);
  if (!report) { console.log('ignored'); return; }
  const lessons = read('lessons.json', { v: 1, lessons: [] });
  const r = tally(read('votes.json', { _by: {}, lessons: {} }), lessons.lessons, read('blocked.json', []), report);
  write('votes.json', r.votes);
  if (r.added.length) { write('lessons.json', { v: 1, lessons: r.shared }); console.log('shared', r.added.map((x) => x.t).join(' | ')); }
  // Phrasings and skills: shared as soon as one Diablo reports them (pioneering stage). Each phone re-checks them before use.
  const c = collect({ phrases: read('phrases.json', { v: 1, phrases: [] }).phrases, skills: read('skills.json', { v: 1, skills: [] }).skills }, read('blocked.json', []), report);
  if (c.addedP.length) { write('phrases.json', { v: 1, phrases: c.phrases }); console.log('phrases', c.addedP.length); }
  if (c.addedS.length) { write('skills.json', { v: 1, skills: c.skills }); console.log('skills', c.addedS.length); }
}
if (require.main === module) main();
