const test = require('node:test'); const assert = require('node:assert'); const os = require('os'); const fs = require('fs'); const path = require('path');
const { createBrain, factId, tokens, isGeneral, isPrivate } = require('../src/brain');
test('same ids as the phone', () => {
  assert.strictEqual(factId('how does a rainbow form'), 'f1kmj9ajc');
  assert.strictEqual(factId('What is two-factor authentication and why is it useful?'), 'f1n6ofv6w');
  assert.strictEqual(factId('how do I convert 5.5 km to miles'), 'f118hooxk');
  assert.strictEqual(factId('Hows the WiFi working?'), 'f5p2xidd');
  assert.strictEqual(tokens('how do I convert 5.5 km to miles').join(','), '5.5,convert,i,km,mil');
});
test('private and personal things are refused, general kept and relayed', () => {
  assert.ok(isPrivate('my pin is 4821') && isPrivate('card 4111 1111 1111 1111') && !isGeneral('what is my balance') && isGeneral('how does a rainbow form'));
  const f = path.join(os.tmpdir(), 'brain-' + Date.now() + '.json');
  const b = createBrain(f);
  const mk = (q, a, by) => ({ id: factId(q), q, a, by, status: 'tentative', good: 0, bad: 0, uses: 0, agree: 0, conflict: 0, created: Date.now(), updated: Date.now(), lastUsed: 0 });
  const A = 'A rainbow forms when sunlight is refracted and reflected inside water droplets, splitting white light into colours.';
  const A2 = 'Rainbows appear because water droplets refract and reflect sunlight, separating it into its different colours.';
  const bad = mk('what is my pin', 'Your pin is 4821, keep it safe please.', ['x']);
  let back = b.receive(JSON.stringify({ reply: true, facts: [mk('how does a rainbow form', A, ['gemini']), bad] }));
  assert.strictEqual(b.count(), 1);
  assert.deepStrictEqual(JSON.parse(back).facts.length, 1);
  b.receive(JSON.stringify({ reply: false, facts: [mk('how does a rainbow form', A2, ['groq'])] }));
  assert.strictEqual(b.confirmed(), 1);
  assert.strictEqual(createBrain(f).count(), 1, 'survives a restart');
  assert.strictEqual(b.receive('junk'), null);
  fs.unlinkSync(f);
});
