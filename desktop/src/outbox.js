'use strict';
// Files waiting to go to a phone that is not reachable right now. Sent when it shows up, or pulled by the phone itself.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function createOutbox(config, phones, onChange) {
  const list = () => (config.data.queue = config.data.queue || []);
  const changed = () => { config.save(); if (onChange) onChange(); };
  const sending = new Set();
  let flushing = false;

  return {
    add(pid, file, rel) {
      list().push({ id: 'p' + crypto.randomBytes(6).toString('hex'), pid, path: file, name: path.basename(file), rel: rel || '', added: Date.now() });
      changed();
    },
    count(pid) { return list().filter((e) => !pid || e.pid === pid).length; },
    /** For the phone's "pending" question. */
    pending(pid) {
      return list().filter((e) => e.pid === pid && !sending.has(e.id)).slice(0, 40).map((e) => {
        let size = 0; try { size = fs.statSync(e.path).size; } catch (x) { /* gone */ }
        return { id: e.id, kind: 'file', title: e.name, name: e.name, rel: e.rel, size };
      });
    },
    entry(pid, id) { const e = list().find((x) => x.id === id && x.pid === pid); return e ? { kind: 'file', path: e.path, name: e.name } : null; },
    complete(pid, id) { const a = list(); const i = a.findIndex((x) => x.id === id && x.pid === pid); if (i >= 0) { a.splice(i, 1); changed(); } },
    /** Tries to deliver everything that is waiting. Files that were deleted are dropped. */
    async flush() {
      if (flushing) return 0;
      flushing = true;
      let sent = 0;
      try {
        for (const pid of [...new Set(list().map((e) => e.pid))]) {
          if (!config.peer(pid)) { for (const e of list().filter((x) => x.pid === pid)) this.complete(pid, e.id); continue; }
          for (const e of list().filter((x) => x.pid === pid)) {
            if (!fs.existsSync(e.path)) { this.complete(pid, e.id); continue; }
            sending.add(e.id);
            let r;
            try { r = await phones.sendFile(pid, e.path, { rel: e.rel }); } finally { sending.delete(e.id); }
            if (r.ok) { this.complete(pid, e.id); sent++; } else if (r.unreachable) break;
          }
        }
      } finally { flushing = false; }
      return sent;
    },
  };
}

module.exports = { createOutbox };
