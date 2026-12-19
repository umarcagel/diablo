const test = require('node:test'); const assert = require('node:assert'); const http = require('http');
const { createLocal } = require('../src/localai');
function mock(models) {
  return new Promise((res) => {
    const s = http.createServer((req, rsp) => {
      let body = ''; req.on('data', (d) => (body += d)); req.on('end', () => {
        if (req.url === '/api/tags') { rsp.end(JSON.stringify({ models: models.map((name) => ({ name })) })); }
        else if (req.url === '/api/chat') { const j = JSON.parse(body); rsp.end(JSON.stringify({ message: { content: ' Hello from ' + j.model + ' with ' + j.messages.length + ' messages ' } })); }
        else if (req.url === '/api/pull') { rsp.write(JSON.stringify({ status: 'pulling', total: 100, completed: 10 }) + '\n'); rsp.write(JSON.stringify({ status: 'pulling', total: 100, completed: 100 }) + '\n'); rsp.end(JSON.stringify({ status: 'success' }) + '\n'); }
        else { rsp.statusCode = 404; rsp.end('{}'); }
      });
    }).listen(0, '127.0.0.1', () => res({ s, base: 'http://127.0.0.1:' + s.address().port }));
  });
}
test('status, ask and pull against a local AI', async () => {
  const { s, base } = await mock(['qwen2.5:1.5b']);
  const l = createLocal({ base });
  const st = await l.status(); assert.ok(st.running && st.ready);
  const a = await l.ask([{ role: 'user', content: 'hi' }]); assert.ok(a.ok && /qwen2.5:1.5b/.test(a.text) && a.provider === 'Local AI' && a.text === a.text.trim());
  const seen = []; const p = await l.pull((n) => seen.push(n)); assert.ok(p.ok && seen[seen.length - 1] === 100);
  s.close();
});
test('not installed, no model, and nothing running are reported plainly', async () => {
  const off = createLocal({ base: 'http://127.0.0.1:9' });
  assert.deepStrictEqual(await off.status(), { running: false, ready: false, models: [] });
  assert.match((await off.ask([{ role: 'user', content: 'hi' }])).error, /not running/);
  const { s, base } = await mock([]);
  const empty = createLocal({ base }); assert.match((await empty.ask([{ role: 'user', content: 'hi' }])).error, /no model/); s.close();
});
