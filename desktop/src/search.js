'use strict';
// A small searchable memory of this PC's folders (names and the start of text files) and of the phones' notes.
// Plain JSON on disk, built in the background, nothing leaves the PC.
const fs = require('fs');
const path = require('path');

const TEXT = new Set(['.txt', '.md', '.csv', '.json', '.log', '.html', '.htm', '.xml', '.ini', '.rtf', '.tsv', '.srt', '.vcf']);
const SKIP = new Set(['node_modules', '.git', 'appdata', '$recycle.bin', 'windows', 'program files', 'program files (x86)', 'programdata', 'system volume information']);
const MAX_ENTRIES = 400000;
const MAX_FILE = 25 * 1048576; // an index file bigger than this is ignored and rebuilt small
const SNIPPET = 500;
const tokens = (q) => String(q || '').toLowerCase().split(/[^a-z0-9À-￿]+/).filter((t) => t.length > 0);

function createIndex({ file, folders, docs }) {
  let data = { at: 0, files: [], docs: [] };
  let building = false;
  let ready = Promise.resolve();
  // Loaded in the background so a big or damaged file can never hold up the app starting.
  ready = (async () => {
    try {
      const st = await fs.promises.stat(file);
      if (st.size > MAX_FILE) { await fs.promises.unlink(file).catch(() => {}); return; }
      const j = JSON.parse(await fs.promises.readFile(file, 'utf8'));
      if (j && Array.isArray(j.files) && !data.at) data = { at: j.at || 0, files: j.files, docs: j.docs || [] };
    } catch (e) { /* first run or damaged: it is simply rebuilt */ }
  })();

  async function walk(dir, out, depth, budget) {
    if (depth > 12 || out.length >= MAX_ENTRIES) return;
    let items; try { items = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
    let n = 0;
    for (const it of items) {
      if (out.length >= MAX_ENTRIES) return;
      const low = it.name.toLowerCase();
      if (SKIP.has(low) || (it.name[0] === '.' && low !== '.')) continue;
      const p = path.join(dir, it.name);
      if (it.isDirectory()) { out.push({ p, n: low, d: 1, s: 0, m: 0, t: '' }); await walk(p, out, depth + 1, budget); }
      else if (it.isFile()) {
        let st; try { st = await fs.promises.stat(p); } catch (e) { continue; }
        let t = '';
        if (TEXT.has(path.extname(low)) && st.size > 0 && st.size < 2 * 1048576 && budget.text > 0) {
          try { const fd = await fs.promises.open(p, 'r'); const buf = Buffer.alloc(Math.min(st.size, SNIPPET * 2)); await fd.read(buf, 0, buf.length, 0); await fd.close(); t = buf.toString('utf8').replace(/\s+/g, ' ').toLowerCase().slice(0, SNIPPET); budget.text--; } catch (e) { /* unreadable */ }
        }
        out.push({ p, n: low, d: 0, s: st.size, m: st.mtimeMs, t });
      }
      if (++n % 50 === 0) await new Promise((r) => setImmediate(r)); // let the app breathe
    }
  }

  /** Walks the chosen folders again. Safe to call twice: the second call waits for the first. */
  async function build() {
    if (building) return { ok: false, busy: true };
    building = true;
    try {
      const out = []; const budget = { text: 6000 };
      for (const f of (folders() || [])) { try { if (fs.statSync(f).isDirectory()) await walk(f, out, 0, budget); } catch (e) { /* missing folder */ } }
      const d = []; try { for (const x of (docs ? await docs() : [])) d.push(x); } catch (e) { /* phones asleep */ }
      data = { at: Date.now(), files: out, docs: d };
      try { await fs.promises.mkdir(path.dirname(file), { recursive: true }); await fs.promises.writeFile(file + '.tmp', JSON.stringify(data)); await fs.promises.rename(file + '.tmp', file); } catch (e) { /* keep in memory */ }
      return { ok: true, files: out.length, docs: d.length };
    } finally { building = false; }
  }

  function search(q, limit = 40) {
    const t = tokens(q); if (!t.length) return [];
    const now = Date.now(); const res = [];
    const test = (hay) => t.every((w) => hay.includes(w));
    for (const f of data.files) {
      const inName = test(f.n); const inPath = !inName && test((f.p || '').toLowerCase()); const inText = !inName && !inPath && f.t && test(f.t);
      if (!inName && !inPath && !inText) continue;
      let score = inName ? 100 : inPath ? 50 : 30;
      if (inName && f.n.startsWith(t[0])) score += 15;
      if (f.m) score += Math.max(0, 10 - (now - f.m) / 86400000 / 30);
      if (f.d) score -= 5;
      res.push({ kind: f.d ? 'folder' : 'file', name: path.basename(f.p), path: f.p, size: f.s, mtime: f.m, hit: inName ? 'name' : inPath ? 'folder' : 'text', score });
    }
    for (const x of data.docs) {
      const hay = ((x.title || '') + ' ' + (x.text || '')).toLowerCase();
      if (!test(hay)) continue;
      res.push({ kind: x.kind || 'note', name: x.title || '(untitled)', from: x.from || '', snippet: (x.text || '').slice(0, 160), score: test((x.title || '').toLowerCase()) ? 90 : 35 });
    }
    return res.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  return { build, ready, search, info: () => ({ at: data.at, files: data.files.length, docs: data.docs.length, building }) };
}

module.exports = { createIndex, tokens };
