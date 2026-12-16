'use strict';
// Overnight work and the morning report. Pure helpers so they can be tested anywhere.
const fs = require('fs');
const path = require('path');

const KINDS = {
  Pictures: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic'],
  Videos: ['.mp4', '.mkv', '.mov', '.avi', '.webm', '.3gp'],
  Music: ['.mp3', '.m4a', '.wav', '.flac', '.aac', '.ogg'],
  Documents: ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.csv'],
  Archives: ['.zip', '.rar', '.7z'],
  Programs: ['.exe', '.msi', '.apk'],
};
const kindOf = (name) => { const e = path.extname(name).toLowerCase(); for (const k of Object.keys(KINDS)) if (KINDS[k].includes(e)) return k; return ''; };

/** True when the nightly run should happen now: after `hour`, and not yet today. */
function due(now, lastRun, hour) {
  const d = new Date(now); const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour).getTime();
  return now >= start && (!lastRun || lastRun < start);
}

/** Moves loose files older than `days` days into "Diablo sorted/<type>" inside the folder. Never deletes, never overwrites. */
function tidy(dir, days, now = Date.now()) {
  const moved = []; let items;
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return moved; }
  for (const it of items) {
    if (!it.isFile()) continue;
    const kind = kindOf(it.name); if (!kind) continue;
    const from = path.join(dir, it.name);
    let st; try { st = fs.statSync(from); } catch (e) { continue; }
    if (now - st.mtimeMs < days * 86400000) continue;
    const to = path.join(dir, 'Diablo sorted', kind);
    try {
      fs.mkdirSync(to, { recursive: true });
      let target = path.join(to, it.name); let n = 1;
      while (fs.existsSync(target)) { const e = path.extname(it.name); target = path.join(to, path.basename(it.name, e) + ' (' + n++ + ')' + e); }
      fs.renameSync(from, target); moved.push({ name: it.name, kind });
    } catch (e) { /* in use: leave it */ }
  }
  return moved;
}

const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

/** Plain-words report. facts: { received, indexFiles, indexDocs, moved, freeGb, update, phonesAway } */
function report(f) {
  const lines = [];
  lines.push(f.received ? plural(f.received, 'file') + ' arrived from your devices since the last report.' : 'No new files from your devices.');
  if (f.moved) lines.push('Tidied ' + plural(f.moved, 'old download') + ' into “Diablo sorted”. Nothing was deleted.');
  lines.push('Your search memory now knows ' + f.indexFiles.toLocaleString('en-US') + ' files' + (f.indexDocs ? ' and ' + plural(f.indexDocs, 'phone note') : '') + '.');
  if (typeof f.freeGb === 'number') lines.push(f.freeGb < 15 ? 'Only ' + f.freeGb + ' GB free on this PC. Time to clear some space.' : f.freeGb + ' GB free on this PC.');
  if (f.update) lines.push('A new Diablo (' + f.update + ') is ready. Restart Diablo to update.');
  if (f.phonesAway && f.phonesAway.length) lines.push('Not seen lately: ' + f.phonesAway.join(', ') + '.');
  return lines;
}

module.exports = { due, tidy, report, kindOf };
