'use strict';
// Keeps the newest few locked memory backups from each phone and moves older ones to the Recycle Bin.
// Only files named exactly "Diablo memory backup YYYY-MM-DD.dmem" are ever touched.
const fs = require('fs');
const path = require('path');

const NAME = /^Diablo memory backup (\d{4}-\d{2}-\d{2})\.dmem$/;
const KEEP = 7;

function stale(names, keep = KEEP) {
  const mine = names.filter((n) => NAME.test(n)).sort((a, b) => NAME.exec(b)[1].localeCompare(NAME.exec(a)[1]));
  return mine.slice(keep);
}

// Looks in the receive folder and one level down (From <phone> folders).
async function prune({ root, trash, keep = KEEP }) {
  const dirs = [root];
  try { for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory()) dirs.push(path.join(root, e.name)); } catch (e) { return { removed: 0 }; }
  let removed = 0;
  for (const d of dirs) {
    let names = [];
    try { names = fs.readdirSync(d); } catch (e) { continue; }
    for (const n of stale(names, keep)) {
      try { await trash(path.join(d, n)); removed++; } catch (e) { /* in use: next time */ }
    }
  }
  return { removed };
}

module.exports = { stale, prune, KEEP, NAME };
