'use strict';
// Keeps "online / not on this Wi-Fi" honest. Asks every device a tiny question every few seconds and tells the screen the
// moment an answer changes. Two misses in a row (about ten seconds) are needed before a device is called away, so one
// dropped packet does not make it flicker.
function createPresence({ ids, ping, emit, every = 5000, misses = 2, now = Date.now }) {
  const state = new Map(); let timer = null; let running = false;

  const get = (pid) => state.get(pid) || { online: null, lastSeen: 0, fails: 0 };
  function set(pid, ok, info) {
    const s = get(pid); const was = s.online; const wasBat = s.bat; const wasChg = s.chg;
    if (ok) {
      s.fails = 0; s.lastSeen = now(); s.online = true;
      // The answer to the question carries the battery: keep the newest one (it stays as "last seen" when the device goes away).
      if (info && typeof info === 'object' && typeof info.bat === 'number') { s.bat = info.bat; s.chg = !!info.chg; }
    }
    else { s.fails++; if (s.fails >= misses || s.online === null) s.online = false; }
    state.set(pid, s);
    if (was !== s.online || wasBat !== s.bat || wasChg !== s.chg) emit({ pid, online: s.online, lastSeen: s.lastSeen, bat: s.bat === undefined ? -1 : s.bat, chg: !!s.chg });
  }

  async function tick() {
    if (running) return; running = true;
    try {
      const list = ids(); for (const k of [...state.keys()]) if (!list.includes(k)) state.delete(k);
      await Promise.all(list.map(async (pid) => { let ok = false; let info = null; try { const res = await ping(pid); ok = !!res; info = res; } catch (e) { ok = false; } set(pid, ok, info); }));
    } finally { running = false; }
  }

  return {
    tick,
    /** A device just talked to this PC: it is certainly there. */
    seen(pid) { set(pid, true); },
    /** A send to it failed because it could not be reached: check again now instead of waiting. */
    down(pid) { tick(); },
    status: (pid) => ({ ...get(pid) }),
    all: () => ids().map((pid) => ({ pid, ...get(pid) })),
    start() { if (timer) return; tick(); timer = setInterval(tick, every); if (timer.unref) timer.unref(); },
    stop() { if (timer) clearInterval(timer); timer = null; },
  };
}
module.exports = { createPresence };
