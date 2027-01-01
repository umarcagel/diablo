'use strict';
// Watches the PC's clipboard text: keeps a short list of recent copies (in memory only, gone when Diablo closes) and tells the
// caller about each new copy that was made on this PC, so it can be shared with the phones. Text that arrived from another
// device is remembered too, but is never sent back (no ping-pong).
const MAX = 1000; const MAX_TEXT = 5000000;

function createClipWatch({ read, now = Date.now, onLocalCopy }) {
  let last = ''; let list = [];
  const add = (text, from) => {
    list = list.filter((x) => x.text !== text);
    list.unshift({ text, from: from || 'this PC', at: now() });
    if (list.length > MAX) list.length = MAX;
  };
  return {
    /** Looks at the clipboard once. Call it every second or two. */
    poll() {
      let t = ''; try { t = String(read() || ''); } catch (e) { return; }
      if (!t.trim() || t === last) return;
      last = t;
      if (t.length > MAX_TEXT) return;
      add(t, 'this PC');
      if (onLocalCopy) onLocalCopy(t);
    },
    /** Text that came from another device and was just put on the clipboard. */
    received(text, from) { last = String(text); if (String(text).length <= MAX_TEXT) add(String(text), from || 'another device'); },
    list: () => list.map((x) => ({ ...x })),
    clear() { list = []; },
  };
}
module.exports = { createClipWatch, MAX, MAX_TEXT };
