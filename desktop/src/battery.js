'use strict';
// The PC's own battery (laptops). Desktops have none: bat is -1. Cached so frequent questions cost nothing.
const { execFile } = require('child_process');

let cache = { at: 0, v: { bat: -1, chg: false } };

/** Turns the answer of the Windows battery query ("96 2") into { bat, chg }. */
function parse(text) {
  const m = /(\d{1,3})\s+(\d{1,2})/.exec(String(text || ''));
  if (!m) return { bat: -1, chg: false };
  const pct = Math.min(100, Number(m[1])); const status = Number(m[2]);
  // BatteryStatus: 2 = on mains power, 6-9 = charging.
  return { bat: pct, chg: status === 2 || (status >= 6 && status <= 9) };
}

function read(ttl = 20000, run = execFile, now = Date.now) {
  return new Promise((resolve) => {
    if (now() - cache.at < ttl) return resolve(cache.v);
    if (process.platform !== 'win32' && run === execFile) return resolve(cache.v);
    const cmd = '(Get-CimInstance Win32_Battery | Select-Object -First 1 | ForEach-Object { "$($_.EstimatedChargeRemaining) $($_.BatteryStatus)" })';
    try {
      run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout: 8000 }, (err, out) => {
        cache = { at: now(), v: err ? { bat: -1, chg: false } : parse(out) };
        resolve(cache.v);
      });
    } catch (e) { resolve(cache.v); }
  });
}

module.exports = { read, parse };
