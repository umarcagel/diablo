'use strict';
// Diablo's own local AI engine for the PC. No Ollama: Diablo fetches the small open-source llama.cpp program and the
// model files itself, only when the person asks, and runs them on this PC. Downloads resume, can be cancelled, and never
// touch a file that Windows may still be scanning (renames are retried).
const fs = require('fs'); const path = require('path'); const os = require('os');
const { execFile } = require('child_process');
const core = require('./engine-core');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function retryFs(fn, tries = 12, gap = 500) { let last; for (let i = 0; i < tries; i++) { try { return fn(); } catch (e) { last = e; if (!['EBUSY', 'EPERM', 'EACCES'].includes(e && e.code)) throw e; await wait(gap); } } throw last; }

/** Downloads url to dest, resuming a half file, retrying dropped connections. Resolves { ok } or { ok:false, error, cancelled }. */
async function download(url, dest, { onProgress, signal, fetchImpl, retries = 4, gap = 1500 } = {}) {
  const f = fetchImpl || fetch; const part = dest + '.part';
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal && signal.aborted) return { ok: false, cancelled: true, error: 'Cancelled.' };
    try {
      const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
      const r = await f(url, { signal, headers: have ? { Range: 'bytes=' + have + '-', 'User-Agent': 'Diablo' } : { 'User-Agent': 'Diablo' }, redirect: 'follow' });
      if (r.status === 416) { await retryFs(() => fs.renameSync(part, dest)); return { ok: true }; }
      if (!r.ok || !r.body) return { ok: false, error: r.status === 404 ? 'That file is no longer at its address (404).' : 'The server said no (' + r.status + ').' };
      const resumed = r.status === 206 && have > 0;
      const len = Number(r.headers.get('content-length')) || 0; const total = len ? len + (resumed ? have : 0) : 0;
      const out = fs.createWriteStream(part, { flags: resumed ? 'a' : 'w' }); let got = resumed ? have : 0;
      try {
        for await (const chunk of r.body) { if (!out.write(chunk)) await new Promise((res) => out.once('drain', res)); got += chunk.length; if (onProgress) onProgress(got, total); }
      } finally { await new Promise((res) => out.end(res)); }
      if (total && got < total) throw new Error('short');
      await retryFs(() => fs.renameSync(part, dest));
      return { ok: true };
    } catch (e) {
      if ((signal && signal.aborted) || (e && e.name === 'AbortError')) return { ok: false, cancelled: true, error: 'Cancelled.' };
      if (attempt === retries) return { ok: false, error: 'The download kept being interrupted. Your progress is saved: press the button again to carry on.' };
      await wait(gap);
    }
  }
  return { ok: false, error: 'The download failed.' };
}

const run = (file, args) => new Promise((res, rej) => execFile(file, args, { windowsHide: true, timeout: 180000 }, (e, so, se) => (e ? rej(Object.assign(e, { stderr: se })) : res(so))));
/** Unzips with the tar that ships with Windows 10, falling back to PowerShell. Retried because virus scanners lock fresh files. */
async function unzip(zip, dest) {
  fs.mkdirSync(dest, { recursive: true }); let last;
  for (let i = 0; i < 4; i++) {
    try { await run('tar', ['-xf', zip, '-C', dest]); return; } catch (e) { last = e; }
    try { await run('powershell', ['-NoProfile', '-Command', 'Expand-Archive -LiteralPath "' + zip + '" -DestinationPath "' + dest + '" -Force']); return; } catch (e) { last = e; }
    await wait(2000);
  }
  throw last || new Error('Could not unzip the engine.');
}
function findFile(dir, name) { try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { const x = findFile(p, name); if (x) return x; } else if (e.name.toLowerCase() === name.toLowerCase()) return p; } } catch (e) { /* none */ } return ''; }

function createEngine({ dir, fetchImpl, unzipImpl, spawnImpl, infoImpl, port, exeName, idleMs } = {}) {
  const f = fetchImpl || fetch; const PORT = port || 11435; const EXE = exeName || 'llama-server.exe';
  const spawn = spawnImpl || require('child_process').spawn; const unz = unzipImpl || unzip;
  const binDir = path.join(dir, 'bin'); const modelDir = path.join(dir, 'models'); const stateFile = path.join(dir, 'engine.json');
  let job = null; let abort = null; let child = null; let loaded = ''; let idle = null; let infoCache = null;
  const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (e) { return {}; } };
  const writeState = (o) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify({ ...readState(), ...o })); };
  const exePath = () => { const s = readState(); return s.exe && fs.existsSync(s.exe) ? s.exe : ''; };
  const installedModels = () => core.CATALOG.filter((m) => fs.existsSync(path.join(modelDir, m.file)));
  const info = async () => { if (infoCache && Date.now() - infoCache.at < 30000) return infoCache.v; const v = infoImpl ? await infoImpl() : { cpuModel: (os.cpus()[0] || {}).model, cores: os.cpus().length, totalRamGB: os.totalmem() / 2 ** 30, freeRamGB: os.freemem() / 2 ** 30 }; infoCache = { at: Date.now(), v }; return v; };

  async function overview() {
    const i = await info(); const have = installedModels().map((m) => m.id);
    return { engine: { installed: !!exePath(), version: readState().version || '' }, check: core.pcCheck(i), models: core.describeCatalog(i, have), job: job ? { ...job } : null, running: !!child, loaded };
  }
  const setJob = (what, pct, msg) => { job = { what, pct: pct || 0, msg: msg || '' }; };

  /** Gets the llama.cpp program (about 25 MB) once. */
  async function installEngine() {
    if (job) return { ok: false, error: 'Something is already downloading.' };
    abort = new AbortController(); setJob('engine', 0, 'Finding the engine…');
    try {
      let tag = ''; let url = '';
      const rel = await f('https://api.github.com/repos/ggml-org/llama.cpp/releases/latest', { headers: { 'User-Agent': 'Diablo', Accept: 'application/vnd.github+json' }, signal: abort.signal });
      if (!rel.ok) throw new Error('Could not look up the engine (' + rel.status + ').');
      const j = await rel.json(); tag = j.tag_name || '';
      const a = (j.assets || []).find((x) => /^llama-b\d+-bin-win-cpu-x64\.zip$/.test(x.name));
      if (!a) throw new Error('The engine download for Windows was not found in the newest release.');
      url = a.browser_download_url;
      const zip = path.join(dir, 'engine.zip');
      const r = await download(url, zip, { signal: abort.signal, fetchImpl: f, onProgress: (g, t) => setJob('engine', t ? Math.round(g / t * 100) : 0, 'Downloading the engine…') });
      if (!r.ok) throw Object.assign(new Error(r.error), { cancelled: r.cancelled });
      setJob('engine', 100, 'Unpacking…');
      try { fs.rmSync(binDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
      await unz(zip, binDir);
      const exe = findFile(binDir, EXE); if (!exe) throw new Error('The engine program was not in the download.');
      writeState({ exe, version: tag }); try { fs.rmSync(zip, { force: true }); } catch (e) { /* ignore */ }
      return { ok: true };
    } catch (e) { return { ok: false, cancelled: !!(e && e.cancelled), error: e && e.cancelled ? 'Cancelled. Your progress is saved.' : String((e && e.message) || e) }; } finally { job = null; abort = null; }
  }

  async function getModel(id) {
    const m = core.CATALOG.find((x) => x.id === id); if (!m) return { ok: false, error: 'Unknown model.' };
    if (job) return { ok: false, error: 'Something is already downloading.' };
    abort = new AbortController(); setJob('model:' + id, 0, 'Downloading ' + m.name + '…');
    try {
      const r = await download(m.url, path.join(modelDir, m.file), { signal: abort.signal, fetchImpl: f, onProgress: (g, t) => setJob('model:' + id, t ? Math.round(g / t * 100) : Math.min(99, Math.round(g / (m.sizeMB * 1048576) * 100)), 'Downloading ' + m.name + '…') });
      return r.ok ? { ok: true } : { ok: false, cancelled: !!r.cancelled, error: r.cancelled ? 'Cancelled. Your progress is saved.' : r.error };
    } finally { job = null; abort = null; }
  }
  const cancel = () => { if (abort) { abort.abort(); return true; } return false; };
  async function removeModel(id) {
    const m = core.CATALOG.find((x) => x.id === id); if (!m) return false;
    if (loaded === id) stop();
    for (const p of [path.join(modelDir, m.file), path.join(modelDir, m.file + '.part')]) { try { await retryFs(() => fs.rmSync(p, { force: true })); } catch (e) { /* ignore */ } }
    return true;
  }

  function stop() { if (idle) clearTimeout(idle); idle = null; if (child) { try { child.kill(); } catch (e) { /* gone */ } } child = null; loaded = ''; }
  async function healthy() { try { const r = await f('http://127.0.0.1:' + PORT + '/health', { signal: AbortSignal.timeout(1500) }); return r.ok; } catch (e) { return false; } }
  async function ensure(m) {
    if (child && loaded === m.id && await healthy()) return { ok: true };
    stop();
    const exe = exePath(); if (!exe) return { ok: false, error: 'The local AI engine is not installed yet.' };
    const threads = Math.max(1, Math.min(8, (os.cpus().length || 2) - (os.cpus().length > 2 ? 1 : 0)));
    let err = ''; let dead = false;
    child = spawn(exe, ['-m', path.join(modelDir, m.file), '--host', '127.0.0.1', '--port', String(PORT), '-c', '2048', '-t', String(threads), '--no-webui'], { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    if (child.stderr && child.stderr.on) child.stderr.on('data', (d) => { err = (err + d).slice(-600); });
    child.on('exit', () => { dead = true; });
    child.on('error', (e) => { dead = true; err = String(e && e.message || e); });
    for (let i = 0; i < 240; i++) { // a hard disk can take minutes to load a model
      if (dead) { child = null; return { ok: false, error: 'The engine stopped while loading (' + (err.split('\n').filter(Boolean).pop() || 'no details') + '). This PC may be too old or short of memory for this model.' }; }
      if (await healthy()) { loaded = m.id; return { ok: true }; }
      await wait(i < 20 ? 250 : 1000);
    }
    stop(); return { ok: false, error: 'The model took too long to load on this PC.' };
  }

  /** messages: [{role, content}]. Chooses the model by how hard the question is. Resolves like the online providers. */
  async function ask(messages, system) {
    const have = installedModels(); if (!exePath()) return { ok: false, error: 'The local AI engine is not installed on this PC.' };
    if (!have.length) return { ok: false, error: 'The local AI has no model yet.' };
    const msgs = (messages || []).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
    const last = [...msgs].reverse().find((m) => m.role === 'user');
    const m = core.pickModel(last ? last.content : '', have, await info());
    const up = await ensure(m); if (!up.ok) return up;
    if (idle) clearTimeout(idle); idle = setTimeout(stop, idleMs || 10 * 60 * 1000); if (idle.unref) idle.unref();
    try {
      const r = await f('http://127.0.0.1:' + PORT + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(300000), body: JSON.stringify({ messages: [{ role: 'system', content: system || core.SYSTEM }, ...msgs], max_tokens: 500, stream: false }) });
      const j = await r.json().catch(() => ({})); const text = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      return r.ok && text ? { ok: true, text: String(text).trim(), provider: 'Local AI (' + m.name + ')' } : { ok: false, error: (j && j.error && j.error.message) || 'The local AI gave no answer.' };
    } catch (e) { return { ok: false, error: e && e.name === 'TimeoutError' ? 'The local AI took too long.' : 'The local AI could not be reached.' }; }
  }
  /** The old shape the rest of the app uses. */
  async function status() { const have = installedModels(); return { running: !!exePath(), ready: !!exePath() && have.length > 0, models: have.map((m) => m.id) }; }
  return { overview, installEngine, getModel, cancel, removeModel, ask, status, stop };
}
module.exports = { createEngine, download, unzip, retryFs };
