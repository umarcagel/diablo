'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createPowers } = require('../src/pcpowers');
const about = require('../src/about');

test('every PC power is listed in features.json, and the AI is told about them', () => {
  const P = createPowers({ home: process.cwd(), dirs: {}, caseless: false, phonesApi: { list: () => [] } });
  const covered = new Set(about.features.flatMap((f) => f.covers));
  const names = (P.toolPrompt().match(/^- ([a-z_]+)\(/gm) || []).map((l) => l.slice(2, -1));
  assert.ok(names.length > 15, 'found the powers');
  for (const n of names) {
    // window snapping etc. are one power called "window" in the list
    assert.ok(covered.has('pc:' + n), 'Add the power "' + n + '" to desktop/src/features.json (covers: ["pc:' + n + '"])');
  }
  for (const c of covered) if (c.startsWith('pc:')) assert.ok(names.includes(c.slice(3)), 'features.json names a power that does not exist: ' + c);
});

test('ids are unique, every feature has plain words, and the AI text mentions both devices', () => {
  const ids = about.features.map((f) => f.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  for (const f of about.features) { assert.ok(['phone', 'pc', 'link'].includes(f.on), f.id); assert.ok(f.title && f.says.length > 10, f.id); }
  const t = about.aboutText(true);
  assert.match(t, /Windows PC app/); assert.match(t, /Android app/); assert.match(t, /Your phones/); assert.match(t, /Tell the PC what to do/);
  assert.match(about.aboutText(false), /No phone is paired/);
  assert.match(about.whatCanYouDo(), /On your phone/);
});

test('phone powers: status, ring, send', async () => {
  const sent = []; let rang = null;
  const api = { list: () => [{ pid: 'a', name: 'SM-A065F', kind: 'phone', online: true, bat: 80, chg: true }, { pid: 'p', name: 'Other PC', kind: 'pc' }], ring: async (pid) => { rang = pid; return { ok: true }; }, send: async (pid, f) => { sent.push([pid, f]); return { ok: true, sent: f.length, queued: 0 }; } };
  const P = createPowers({ home: process.cwd(), dirs: {}, caseless: false, phonesApi: api });
  let r = await P.execute([{ tool: 'phone_status', args: {} }]); assert.match(r.text, /SM-A065F: online, battery 80% \(charging\)/); assert.doesNotMatch(r.text, /Other PC/);
  r = await P.execute([{ tool: 'ring_phone', args: {} }]); assert.match(r.text, /ringing/); assert.strictEqual(rang, 'a');
  r = await P.execute([{ tool: 'send_to_phone', args: { files: [__filename] } }]); assert.match(r.text, /Sent 1 file/); assert.strictEqual(sent[0][0], 'a');
  const none = createPowers({ home: process.cwd(), dirs: {}, caseless: false, phonesApi: { list: () => [] } });
  assert.match((await none.execute([{ tool: 'ring_phone', args: {} }])).text, /No phone is paired/);
});
