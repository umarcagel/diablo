const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createPcBuilder } = require('../src/builder');
const { Config } = require('../src/config');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bld-'));
const lock = (s) => 'LOCKED:' + Buffer.from(s).toString('base64');
const unlock = (s) => { if (!s.startsWith('LOCKED:')) throw new Error('not locked'); return Buffer.from(s.slice(7), 'base64').toString(); };
function make(login = 'umarcagel') {
  const dir = tmp(); const config = new Config(path.join(dir, 'c.json'), { protect: lock, unprotect: unlock });
  config.setAi([{ id: 'groq', apiKey: 'g'.repeat(20) }, { id: 'openrouter', apiKey: 'o'.repeat(20) }, { id: 'gemini', apiKey: 'm'.repeat(20) }]);
  const calls = []; const logs = [];
  const fetchFn = async (url, init) => { calls.push({ url, auth: init && init.headers && init.headers.Authorization }); const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    if (/\/user$/.test(url)) return ok({ login });
    if (/chat\/completions/.test(url)) return ok({ choices: [{ message: { content: 'hello' } }] });
    return { ok: false, status: 404, json: async () => ({}) }; };
  const b = createPcBuilder({ config, file: path.join(dir, 'builder.json'), log: (s, ok) => logs.push([s, ok]), fetchFn });
  return { b, config, calls, logs, dir };
}

test('the GitHub token is locked on disk and only the right account connects', async () => {
  const bad = make('someone'); assert.strictEqual((await bad.b.connect('t'.repeat(30))).ok, false); assert.strictEqual(await bad.b.hasToken(), false);
  const { b, dir } = make();
  assert.strictEqual((await b.connect('t'.repeat(30))).ok, true); assert.strictEqual(await b.hasToken(), true);
  assert.ok(!fs.readFileSync(path.join(dir, 'c.json'), 'utf8').includes('t'.repeat(30)), 'the token is not written in plain text');
  await b.disconnect(); assert.strictEqual(await b.hasToken(), false);
});

test('code is asked from OpenRouter first, then Groq; Gemini is never used for code', async () => {
  const { b, calls } = make();
  const text = await b.askCode('write', 'some/model', () => {});
  assert.strictEqual(text, 'hello');
  const urls = calls.filter((c) => /chat\/completions/.test(c.url)).map((c) => c.url);
  assert.match(urls[0], /openrouter/); assert.ok(!calls.some((c) => /generativelanguage/.test(c.url)));
});

test('projects are saved on this PC and the log never holds the token', async () => {
  const { b, logs, dir } = make();
  await b.connect('t'.repeat(30)); await b.addNeed('a native thing');
  assert.strictEqual((await b.load()).needs.length, 1);
  assert.ok(fs.existsSync(path.join(dir, 'builder.json')));
  assert.ok(logs.every(([s]) => !s.includes('t'.repeat(30))));
});

test('no keys: a clear message and no calls', async () => {
  const { b, config, calls } = make(); config.clearAi();
  await assert.rejects(() => b.askCode('x', 'm', () => {}), /OpenRouter key/);
  assert.strictEqual(calls.length, 0);
});
