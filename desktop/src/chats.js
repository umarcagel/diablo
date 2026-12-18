'use strict';
// Keeps the PC chats on disk so they survive restarts and updates. One current chat plus a list of earlier ones.
const fs = require('fs');
const path = require('path');

const MAX_OLD = 60; const MAX_MSGS = 300; const MAX_TEXT = 20000;

const clean = (msgs) => (Array.isArray(msgs) ? msgs : [])
  .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content !== 'Thinking…')
  .slice(-MAX_MSGS).map((m) => ({ role: m.role, content: m.content.slice(0, MAX_TEXT), via: typeof m.via === 'string' ? m.via.slice(0, 40) : undefined }));
const titleOf = (msgs) => { const u = msgs.find((m) => m.role === 'user'); const t = (u ? u.content : 'Chat').replace(/\s+/g, ' ').trim(); return t.length > 60 ? t.slice(0, 57) + '…' : t; };
const hasUser = (msgs) => msgs.some((m) => m.role === 'user');

function createChats(file, now = Date.now) {
  let data = { cur: { id: String(now()), at: now(), msgs: [] }, old: [] };
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && j.cur && Array.isArray(j.old)) data = { cur: { id: String(j.cur.id), at: j.cur.at || now(), msgs: clean(j.cur.msgs) }, old: j.old.map((c) => ({ id: String(c.id), at: c.at || 0, title: String(c.title || ''), msgs: clean(c.msgs) })) }; } catch (e) { /* first run or unreadable: start fresh */ }

  function persist() {
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, file); } catch (e) { /* the chat still works in memory */ }
  }
  const list = () => data.old.map((c) => ({ id: c.id, at: c.at, title: c.title || titleOf(c.msgs), n: c.msgs.length }));
  function archiveCurrent() {
    if (!hasUser(data.cur.msgs)) return;
    data.old.unshift({ id: data.cur.id, at: data.cur.at, title: titleOf(data.cur.msgs), msgs: data.cur.msgs });
    data.old = data.old.slice(0, MAX_OLD);
  }
  return {
    load: () => ({ msgs: data.cur.msgs, list: list() }),
    save(msgs) { data.cur.msgs = clean(msgs); data.cur.at = now(); persist(); return list(); },
    fresh() { archiveCurrent(); data.cur = { id: String(now()), at: now(), msgs: [] }; persist(); return { msgs: [], list: list() }; },
    open(id) {
      const i = data.old.findIndex((c) => c.id === id); if (i < 0) return { ok: false };
      const [c] = data.old.splice(i, 1); archiveCurrent();
      data.cur = { id: c.id, at: c.at, msgs: c.msgs }; persist(); return { ok: true, msgs: c.msgs, list: list() };
    },
    remove(id) { data.old = data.old.filter((c) => c.id !== id); persist(); return list(); },
  };
}

module.exports = { createChats, clean, titleOf };
