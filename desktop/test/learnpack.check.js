'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createPack, clean } = require('../src/learnpack');

test('merges phrases, blocks, routines and removals; drops anything personal', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lp-')), 'p.json');
  const hub = createPack(f);
  const a = { phrases: [{ id: 'time', say: 'got the time' }, { id: 'time', say: 'call 0801234' }], blocked: ['x>y'], routines: [{ name: 'morning routine', steps: ['read my tasks', 'what is the weather'], keys: ['a', 'b'], at: 1 }, { name: 'bad', steps: ['call mum on 0801234', 'x y'], keys: [] }] };
  assert.strictEqual(hub.receive(a), true);
  assert.strictEqual(hub.get().phrases.length, 1);
  assert.strictEqual(hub.get().routines.length, 1);
  assert.strictEqual(hub.receive(a), false, 'same pack again changes nothing');
  assert.strictEqual(hub.receive({ gone: ['r-morning-routine'] }), true);
  assert.strictEqual(hub.get().routines.length, 0);
  assert.strictEqual(hub.receive(a), false, 'removed routine is not re-added');
  assert.deepStrictEqual(createPack(f).get().blocked, ['x>y'], 'saved to disk');
  assert.deepStrictEqual(clean('junk').phrases, []);
  const sk = { id: 's-check', name: 'Check', say: ['do my check'], steps: [{ do: 'what is the time' }], at: 1 };
  assert.strictEqual(hub.receive({ skills: [sk, { id: 'bad id', name: 'x' }] }), true);
  assert.strictEqual(hub.get().skills.length, 1);
  assert.strictEqual(hub.receive({ gone: ['s-check'] }), true);
  assert.strictEqual(hub.get().skills.length, 0, 'a skill removed on a phone is removed here');
  assert.strictEqual(hub.receive({ skills: [sk] }), false, 'and not brought back');
});
