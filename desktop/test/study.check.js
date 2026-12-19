const test = require('node:test'); const assert = require('node:assert'); const os = require('os'); const path = require('path');
const { createBrain, factId } = require('../src/brain'); const { createStudy } = require('../src/study');
test('the PC studies: verifies with another provider, learns new topics, and only every 6 hours', async () => {
  const dir = path.join(os.tmpdir(), 'st' + Date.now());
  const brain = createBrain(path.join(dir, 'b.json'));
  const A = 'A rainbow forms when sunlight is refracted and reflected inside water droplets, splitting white light into colours.';
  brain.learnFrom('how does a rainbow form', A, 'gemini');
  assert.strictEqual(brain.confirmed(), 0);
  const asked = []; let t = 10 * 3600000; let shared = 0;
  const study = createStudy({ file: path.join(dir, 's.json'), brain, now: () => t, share: async () => { shared++; },
    getKeys: () => [{ id: 'gemini', apiKey: 'x' }, { id: 'groq', apiKey: 'y' }],
    ask: async (keys, msgs) => { asked.push({ ids: keys.map((k) => k.id), q: msgs[0].content }); return { ok: true, provider: keys[0].id === 'groq' ? 'Groq' : 'Gemini', text: 'Rainbows appear because water droplets refract and reflect sunlight, separating it into its different colours.' }; } });
  const r = await study.run(false);
  assert.ok(r.ran && r.verified >= 1, 'verified');
  assert.deepStrictEqual(asked[0].ids, ['groq'], 'the first provider is not asked to check itself');
  assert.strictEqual(brain.confirmed(), 1);
  assert.ok(asked.length <= 12 && shared === 1);
  assert.strictEqual((await study.run(false)).ran, false, 'not again within 6 hours');
  t += 6 * 3600000 + 1; assert.strictEqual((await study.run(false)).ran, true, 'due again after 6 hours');
});
test('an outage stops the session quietly and no keys means no study', async () => {
  const dir = path.join(os.tmpdir(), 'st2' + Date.now()); const brain = createBrain(path.join(dir, 'b.json'));
  let n = 0;
  const s1 = createStudy({ file: path.join(dir, 's.json'), brain, getKeys: () => [{ id: 'groq', apiKey: 'y' }], ask: async () => { n++; return { ok: false, error: 'rate limit' }; } });
  await s1.run(true); assert.strictEqual(n, 1);
  const s2 = createStudy({ file: path.join(dir, 's2.json'), brain, getKeys: () => [], ask: async () => { throw new Error('never'); } });
  assert.strictEqual((await s2.run(true)).ran, false);
});
