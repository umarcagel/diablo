'use strict';
// Keeps the newest few locked memory backups from each phone. Older ones go to the Recycle Bin, but only after the person says yes.
// Only files named "Diablo memory backup YYYY-MM-DD.dmem" or "... YYYY-MM-DD HHMM.dmem" are ever touched.
const fs = require('fs');
const path = require('path');

const NAME = /^Diablo memory backup (\d{4}-\d{2}-\d{2})(?: (\d{4}))?\.dmem$/;
const KEEP = 3;
const ASK_DAYS = 7;

const stamp = (n) => { const m = NAME.exec(n); return m[1] + ' ' + (m[2] || '0000'); };

function stale(names, keep = KEEP) {
  const mine = names.filter((n) => NAME.test(n)).sort((a, b) => stamp(b).localeCompare(stamp(a)));
  return mine.slice(keep);
}

// The receive folder and one level down (From <phone> folders).
function folders(root) {
  const dirs = [root];
  try { for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory()) dirs.push(path.join(root, e.name)); } catch (e) { /* nothing yet */ }
  return dirs;
}

// What would be removed: each folder keeps its own newest few.
function survey({ root, keep = KEEP }) {
  const old = [];
  let all = 0;
  let bytes = 0;
  for (const d of folders(root)) {
    let names = [];
    try { names = fs.readdirSync(d); } catch (e) { continue; }
    all += names.filter((n) => NAME.test(n)).length;
    for (const n of stale(names, keep)) {
      const p = path.join(d, n);
      try { bytes += fs.statSync(p).size; old.push(p); } catch (e) { /* gone already */ }
    }
  }
  return { all, old, bytes };
}

async function prune({ root, trash, keep = KEEP }) {
  let removed = 0;
  for (const p of survey({ root, keep }).old) {
    try { await trash(p); removed++; } catch (e) { /* in use: next time */ }
  }
  return { removed };
}

// Ask once a week, and only when there is something to remove.
const due = (now, lastAsked, days = ASK_DAYS) => now - (lastAsked || 0) >= days * 86400000;

module.exports = { stale, survey, prune, due, KEEP, NAME, ASK_DAYS };
