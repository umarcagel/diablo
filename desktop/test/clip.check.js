'use strict';
const test = require('node:test'); const assert = require('node:assert');
const { createClipWatch } = require('../src/clipwatch'); const audio = require('../src/audio');
test('clipboard watch: new local copies are shared once, received text is never sent back, list is short', () => {
  let clip = ''; const sent = []; let t = 1;
  const w = createClipWatch({ read: () => clip, now: () => t++, onLocalCopy: (x) => sent.push(x) });
  w.poll(); assert.strictEqual(sent.length, 0);
  clip = 'hello'; w.poll(); w.poll(); assert.deepStrictEqual(sent, ['hello']);
  clip = 'from phone'; w.received('from phone', 'A06'); w.poll(); assert.deepStrictEqual(sent, ['hello'], 'not sent back');
  clip = 'hello'; w.poll(); assert.deepStrictEqual(sent, ['hello', 'hello'], 'copying the same text again later counts');
  assert.deepStrictEqual(w.list().map((x) => x.text), ['hello', 'from phone']);
  assert.strictEqual(w.list()[1].from, 'A06');
  clip = 'x'.repeat(6000000); w.poll(); assert.strictEqual(sent.length, 2, 'huge text is ignored');
  for (let i = 0; i < 30; i++) { clip = 'c' + i; w.poll(); } assert.strictEqual(w.list().length, 32);
  w.clear(); assert.strictEqual(w.list().length, 0);
});
test('mute script sets the real state', () => {
  assert.match(audio.SCRIPT(true), /Set\(\$true\)/); assert.match(audio.SCRIPT(false), /Set\(\$false\)/);
  assert.ok(audio.SCRIPT(true).includes('IAudioEndpointVolume'));
});
