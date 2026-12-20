'use strict';
const test = require('node:test'); const assert = require('node:assert'); const http = require('http'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { createEngine, download } = require('../src/engine');
const DATA = Buffer.alloc(300000, 7);
function server(handler) { return new Promise((res) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => res({ s, base: 'http://127.0.0.1:' + s.address().port })); }); }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'engine-'));

test('a dropped download resumes where it stopped and is renamed at the end', async () => {
  let calls = 0; const { s, base } = await server((req, rsp) => {
    calls++; const m = /bytes=(\d+)-/.exec(req.headers.range || ''); const from = m ? Number(m[1]) : 0;
    if (calls === 1) { rsp.writeHead(200, { 'content-length': DATA.length }); rsp.write(DATA.subarray(0, 100000)); setTimeout(() => rsp.destroy(), 30); return; }
    rsp.writeHead(206, { 'content-length': DATA.length - from }); rsp.end(DATA.subarray(from));
  });
  const d = tmp(); const seen = [];
  const r = await download(base + '/m.gguf', path.join(d, 'm.gguf'), { gap: 10, onProgress: (g, t) => seen.push([g, t]) });
  assert.ok(r.ok, r.error); assert.strictEqual(fs.statSync(path.join(d, 'm.gguf')).size, DATA.length); assert.ok(!fs.existsSync(path.join(d, 'm.gguf.part'))); assert.strictEqual(calls, 2); assert.ok(seen.length > 1); s.close();
});
test('a download can be cancelled and keeps its progress; 404 gives a plain message', async () => {
  const { s, base } = await server((req, rsp) => { if (req.url === '/gone') { rsp.statusCode = 404; return rsp.end(); } rsp.writeHead(200, { 'content-length': DATA.length }); rsp.write(DATA.subarray(0, 50000)); /* then stall */ });
  const d = tmp(); const ac = new AbortController();
  const p = download(base + '/slow', path.join(d, 'x.gguf'), { signal: ac.signal, gap: 10, onProgress: () => ac.abort() });
  const r = await p; assert.ok(!r.ok && r.cancelled); assert.ok(fs.existsSync(path.join(d, 'x.gguf.part')));
  const n = await download(base + '/gone', path.join(d, 'y.gguf'), { retries: 0 }); assert.match(n.error, /404/);
  s.close();
});
test('install engine, get a model, ask: the right model is chosen and the engine is started with safe options', async () => {
  const CHAT = []; let health = false;
  const { s, base } = await server((req, rsp) => {
    let b = ''; req.on('data', (x) => (b += x)); req.on('end', () => {
      if (req.url === '/health') { rsp.statusCode = health ? 200 : 503; return rsp.end('{}'); }
      if (req.url === '/v1/chat/completions') { CHAT.push(JSON.parse(b)); return rsp.end(JSON.stringify({ choices: [{ message: { content: ' hello ' } }] })); }
      if (req.url === '/gh') return rsp.end(JSON.stringify({ tag_name: 'b9999', assets: [{ name: 'llama-b9999-bin-win-cpu-x64.zip', browser_download_url: base + '/engine.zip' }, { name: 'other.zip', browser_download_url: base + '/no' }] }));
      rsp.writeHead(200, { 'content-length': DATA.length }); rsp.end(DATA);
    });
  });
  const real = global.fetch; const redirect = (u, o) => real(String(u).replace('https://api.github.com/repos/ggml-org/llama.cpp/releases/latest', base + '/gh').replace(/^https:\/\/huggingface\.co\/.*/, base + '/model'), o);
  const d = tmp(); let spawned = null;
  const fakeChild = { on() {}, kill() { fakeChild.killed = true; }, stderr: { on() {} } };
  const eng = createEngine({ dir: d, fetchImpl: redirect, port: Number(new URL(base).port), exeName: 'llama-server.exe',
    unzipImpl: async (zip, dest) => { fs.mkdirSync(path.join(dest, 'build'), { recursive: true }); fs.writeFileSync(path.join(dest, 'build', 'llama-server.exe'), 'x'); },
    spawnImpl: (exe, args, o) => { spawned = { exe, args, o }; health = true; return fakeChild; },
    infoImpl: async () => ({ cpuModel: 'Intel Core i7', cores: 8, totalRamGB: 16, freeRamGB: 10 }) });
  let o = await eng.overview(); assert.strictEqual(o.engine.installed, false); assert.strictEqual(o.check.level, 'good');
  assert.match((await eng.ask([{ role: 'user', content: 'hi' }])).error, /not installed/);
  const e = await eng.installEngine(); assert.ok(e.ok, e.error);
  assert.match((await eng.ask([{ role: 'user', content: 'hi' }])).error, /no model/);
  assert.ok((await eng.getModel('qwen25-05b')).ok); assert.ok((await eng.getModel('qwen25-15b')).ok);
  o = await eng.overview(); assert.strictEqual(o.engine.installed, true); assert.strictEqual(o.engine.version, 'b9999'); assert.strictEqual(o.models.filter((m) => m.installed).length, 2);
  const a = await eng.ask([{ role: 'user', content: 'what is 2+2' }]); assert.ok(a.ok); assert.strictEqual(a.text, 'hello'); assert.match(a.provider, /0\.5B/);
  assert.ok(spawned.args.includes('127.0.0.1') && spawned.args.includes('--no-webui') && /qwen2\.5-0\.5b/.test(spawned.args[1]));
  const b = await eng.ask([{ role: 'user', content: 'Explain why the sky is blue' }]); assert.match(b.provider, /1\.5B/);
  assert.ok(await eng.removeModel('qwen25-15b')); assert.strictEqual((await eng.status()).models.length, 1);
  eng.stop(); s.close();
});
