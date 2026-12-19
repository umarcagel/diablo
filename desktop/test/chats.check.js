const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { createChats } = require('../src/chats');
test('chats survive a restart, new chat keeps the old one', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ch-')), 'chats.json'); let t = 1;
  const c = createChats(f, () => t++);
  assert.deepStrictEqual(c.load().msgs, []);
  c.save([{ role: 'user', content: 'hello there' }, { role: 'assistant', content: 'Thinking…' }, { role: 'assistant', content: 'hi', via: 'x' }]);
  const c2 = createChats(f, () => t++);
  assert.strictEqual(c2.load().msgs.length, 2);
  const r = c2.fresh(); assert.deepStrictEqual(r.msgs, []); assert.strictEqual(r.list.length, 1); assert.strictEqual(r.list[0].title, 'hello there');
  assert.strictEqual(c2.fresh().list.length, 1, 'an empty chat is not archived');
  c2.save([{ role: 'user', content: 'second' }]);
  const o = c2.open(r.list[0].id); assert.ok(o.ok); assert.strictEqual(o.msgs[0].content, 'hello there'); assert.strictEqual(o.list[0].title, 'second');
  assert.strictEqual(c2.remove(o.list[0].id).length, 0);
  fs.writeFileSync(f, 'garbage'); assert.deepStrictEqual(createChats(f).load().msgs, []);
});

