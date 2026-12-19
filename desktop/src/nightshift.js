'use strict';
// Night shift: while you sleep the PC copies each paired phone's new photos and videos into its own folder, checks every copy,
// drops exact duplicates and shrinks big photos (the phone's originals are never touched). The list of checked copies is what
// "Free my phone" on the phone uses to know which videos are safely on the PC.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FOLDERS = ['DCIM/Camera', 'DCIM/Screenshots', 'Pictures/Screenshots', 'Movies'];
const PHOTO = /\.(jpe?g|png|webp|heic|heif)$/i;
const MEDIA = /\.(jpe?g|png|webp|heic|heif|gif|bmp|mp4|mkv|mov|avi|webm|3gp|m4v)$/i;
const safe = (s) => String(s || 'phone').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 60) || 'phone';

function sha1(file) {
  return new Promise((res, rej) => { const h = crypto.createHash('sha1'); const s = fs.createReadStream(file); s.on('data', (d) => h.update(d)); s.on('end', () => res(h.digest('hex'))); s.on('error', rej); });
}

function createNightShift(deps) {
  const minBat = deps.minBat || 30;
  let data = { copies: {}, lastRun: 0, last: null };
  try { const j = JSON.parse(fs.readFileSync(deps.file, 'utf8')); if (j && j.copies) data = { copies: j.copies, lastRun: j.lastRun || 0, last: j.last || null }; } catch (e) { /* first run */ }
  let running = false;
  const save = () => { try { fs.mkdirSync(path.dirname(deps.file), { recursive: true }); const t = deps.file + '.tmp'; fs.writeFileSync(t, JSON.stringify(data)); fs.renameSync(t, deps.file); } catch (e) { /* will try again next file */ } };
  const key = (pid, remote) => pid + '|' + remote;

  /** The media files this phone shares in its usual camera folders. */
  async function candidates(pid) {
    const out = []; const root = await deps.phones.list(pid, '');
    if (!root.ok) return { ok: false, error: root.error || 'Could not reach the phone.', unreachable: !!root.unreachable, files: [] };
    const roots = (root.entries || []).filter((e) => e.d).map((e) => e.p);
    let shared = 0;
    for (const R of roots) {
      for (const rel of FOLDERS) {
        const r = await deps.phones.list(pid, R.replace(/\/+$/, '') + '/' + rel);
        if (!r.ok) continue; shared++;
        for (const e of r.entries || []) if (!e.d && MEDIA.test(e.n)) out.push({ remote: e.p, name: e.n, size: Number(e.s) || 0, folder: rel });
      }
    }
    return { ok: true, files: out, shared };
  }

  async function oneFile(pid, phoneName, f, res) {
    const dir = path.join(deps.destRoot(), 'Night shift', safe(phoneName), f.folder.replace(/\//g, ' - '));
    fs.mkdirSync(dir, { recursive: true });
    let dest = path.join(dir, f.name); let n = 1;
    while (fs.existsSync(dest) && fs.statSync(dest).size !== f.size) { const e = path.extname(f.name); dest = path.join(dir, path.basename(f.name, e) + ' (' + n++ + ')' + e); }
    if (!(fs.existsSync(dest) && fs.statSync(dest).size === f.size)) {
      const part = dest + '.part';
      const r = await deps.phones.fetchFile(pid, f.remote, part, () => {});
      let got = -1; try { got = fs.statSync(part).size; } catch (e) { /* missing */ }
      if (!r || !r.ok || got !== f.size) { try { fs.rmSync(part, { force: true }); } catch (e) { /* ignore */ } res.failed++; return r && r.unreachable ? 'away' : 'failed'; }
      fs.renameSync(part, dest);
    }
    let hash = ''; try { hash = await sha1(dest); } catch (e) { /* no hash: still a copy */ }
    const twin = hash && Object.values(data.copies).find((c) => c.hash === hash && c.size === f.size && c.pc !== dest && fs.existsSync(c.pc));
    let pc = dest; let dup = false;
    if (twin) { try { fs.rmSync(dest, { force: true }); pc = twin.pc; dup = true; res.dups++; } catch (e) { /* keep both */ } }
    let shrunk = false;
    if (!dup && PHOTO.test(f.name) && f.size > 4 * 1048576 && deps.shrink) {
      try { const s = await deps.shrink(dest); if (s && s.saved > 0) { shrunk = true; res.shrunk++; res.savedBytes += s.saved; } } catch (e) { /* keep the original copy */ }
    }
    data.copies[key(pid, f.remote)] = { pid, remote: f.remote, name: f.name, size: f.size, pc, hash, dup, shrunk, at: Date.now() };
    res.copied++; res.bytes += f.size; save();
    return 'ok';
  }

  /** One pass over every paired phone. Safe to call again and again: it only copies what is new. */
  async function run(opts = {}) {
    if (running) return { busy: true };
    running = true;
    const res = { copied: 0, bytes: 0, dups: 0, shrunk: 0, savedBytes: 0, failed: 0, phones: [] };
    try {
      for (const p of deps.peers()) {
        if (p.kind === 'pc') continue;
        const st = deps.status(p.pid) || {};
        if (st.online === false && !opts.force) { res.phones.push({ name: p.name, state: 'away' }); continue; }
        if (typeof st.bat === 'number' && st.bat >= 0 && st.bat < minBat) { res.phones.push({ name: p.name, state: 'low battery (' + st.bat + '%)' }); continue; }
        const c = await candidates(p.pid);
        if (!c.ok) { res.phones.push({ name: p.name, state: c.unreachable ? 'away' : 'could not look' }); continue; }
        if (!c.shared) { res.phones.push({ name: p.name, state: 'its camera folders are not shared' }); continue; }
        const fresh = c.files.filter((f) => { const e = data.copies[key(p.pid, f.remote)]; return !(e && e.size === f.size); });
        let state = fresh.length ? 'done' : 'nothing new';
        for (const f of fresh) {
          const s2 = deps.status(p.pid) || {};
          if (typeof s2.bat === 'number' && s2.bat >= 0 && s2.bat < minBat) { state = 'paused: battery below ' + minBat + '%'; break; }
          const r = await oneFile(p.pid, p.name, f, res);
          if (r === 'away') { state = 'phone went away'; break; }
        }
        res.phones.push({ name: p.name, state });
      }
      data.lastRun = Date.now(); data.last = res; save();
    } finally { running = false; }
    return res;
  }

  /** The checked copies of one phone, in pages small enough for one message. Only files still on the PC are listed. */
  function verified(pid, off = 0, limit = 300) {
    const all = Object.values(data.copies).filter((c) => c.pid === pid && fs.existsSync(c.pc)).sort((a, b) => (a.remote < b.remote ? -1 : 1));
    const page = all.slice(off, off + limit);
    return { items: page.map((c) => ({ r: c.remote, s: c.size, n: c.name, t: c.at, p: c.pc })), next: off + limit < all.length ? off + limit : -1, total: all.length };
  }

  const summary = (r) => {
    if (!r || r.busy) return [];
    const mb = (b) => Math.round(b / 1048576);
    const lines = [];
    if (r.copied) lines.push('Night shift copied ' + r.copied + ' photo' + (r.copied === 1 ? '' : 's') + '/videos (' + mb(r.bytes) + ' MB)' + (r.dups ? ', skipped ' + r.dups + ' duplicate' + (r.dups === 1 ? '' : 's') : '') + (r.shrunk ? ', shrank ' + r.shrunk + ' big photo' + (r.shrunk === 1 ? '' : 's') + ' (saved ' + mb(r.savedBytes) + ' MB)' : '') + '.');
    else lines.push('Night shift found nothing new to copy.');
    for (const p of r.phones) if (!['done', 'nothing new'].includes(p.state)) lines.push(p.name + ': ' + p.state + '.');
    if (r.failed) lines.push(r.failed + ' file' + (r.failed === 1 ? '' : 's') + ' could not be copied and will be tried again.');
    return lines;
  };

  return { run, verified, summary, last: () => data.last, lastRun: () => data.lastRun, count: (pid) => Object.values(data.copies).filter((c) => c.pid === pid).length };
}

module.exports = { createNightShift, FOLDERS };
