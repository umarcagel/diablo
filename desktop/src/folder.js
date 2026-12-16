'use strict';
// Downloads a whole folder from a phone, keeping its structure. Skips files that are already here with the same size.
const fs = require('fs');
const path = require('path');

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
/** One file or folder name made safe for Windows. */
function safe(name) {
  let n = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '');
  if (!n || n === '.' || n === '..') n = '_';
  if (RESERVED.test(n.split('.')[0])) n = '_' + n;
  return n.slice(0, 120);
}

/**
 * api: { list(path) -> {ok, entries:[{n,d,s,p}]}, fetch(remote, dest, onBytes) -> {ok} }
 * Resolves to { ok, files, skipped, failed, bytes, cancelled }.
 */
async function downloadFolder({ api, remote, name, destRoot, onProgress = () => {}, cancelled = () => false }) {
  const files = []; const queue = [{ p: remote, rel: safe(name) }];
  let scanned = 0;
  while (queue.length) {
    if (cancelled()) return { ok: false, cancelled: true, files: 0, skipped: 0, failed: 0, bytes: 0 };
    const cur = queue.shift(); const r = await api.list(cur.p);
    if (!r.ok) { if (cur.p === remote) return { ok: false, error: r.error || 'Could not open the folder.', files: 0, skipped: 0, failed: 0, bytes: 0 }; continue; }
    for (const e of r.entries || []) {
      if (e.d) queue.push({ p: e.p, rel: path.join(cur.rel, safe(e.n)) });
      else files.push({ p: e.p, rel: path.join(cur.rel, safe(e.n)), s: e.s || 0 });
    }
    onProgress({ phase: 'counting', found: files.length, folders: ++scanned });
  }
  const total = files.length; const totalBytes = files.reduce((a, f) => a + f.s, 0);
  let done = 0; let skipped = 0; let failed = 0; let bytes = 0;
  for (const f of files) {
    if (cancelled()) return { ok: false, cancelled: true, files: done, skipped, failed, bytes, total };
    const dest = path.join(destRoot, f.rel);
    let have = -1; try { have = fs.statSync(dest).size; } catch (e) { /* not here yet */ }
    if (have === f.s && have >= 0) { skipped++; bytes += f.s; }
    else {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const r = await api.fetch(f.p, dest, (n) => { bytes += n; onProgress({ phase: 'files', done, total, bytes, totalBytes, name: path.basename(dest) }); });
      if (r.ok) done++; else failed++;
    }
    onProgress({ phase: 'files', done: done + skipped, total, bytes, totalBytes, name: path.basename(dest) });
  }
  return { ok: failed === 0, files: done, skipped, failed, bytes, total, dest: path.join(destRoot, safe(name)) };
}

module.exports = { downloadFolder, safe };
