'use strict';
// Keeps Diablo for Windows up to date. Pure logic (no Electron), so it can be tested.
// The feed is the "windows-latest" release: latest.yml says which version is newest.
const https = require('https');

const FEED = 'https://github.com/umarcagel/diablo/releases/download/windows-latest/';
const INSTALLER = FEED + 'Diablo-PC-Setup.exe';

/** 1 when a is newer than b, -1 when older, 0 when equal ("1.10.0" > "1.9.0"). */
function compareVersions(a, b) {
  const x = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const y = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

function parseVersion(yml) {
  const m = /^version:\s*['"]?([0-9][^\s'"]*)/m.exec(String(yml || ''));
  return m ? m[1] : '';
}

function fetchText(url, hops = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 15000, headers: { 'User-Agent': 'Diablo-PC' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops > 0) {
        res.resume();
        return resolve(fetchText(new URL(res.headers.location, url).toString(), hops - 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('The update page answered ' + res.statusCode)); }
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { s += d; if (s.length > 100000) req.destroy(new Error('too big')); });
      res.on('end', () => resolve(s));
    });
    req.on('timeout', () => req.destroy(new Error('The update page did not answer')));
    req.on('error', reject);
  });
}

const friendly = (e) => {
  const m = String((e && e.message) || e || '');
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|net::|timed? ?out|did not answer/i.test(m)) return 'No internet connection to the update page.';
  return m.split('\n')[0].slice(0, 160) || 'Unknown error';
};

/**
 * state: idle | checking | current | downloading | ready | failed (a newer version exists but could not be installed by Diablo) | error
 * deps: { current, updater (electron-updater's autoUpdater or null), fetchText, onChange(state), install(), log(text), watchdogMs }
 */
function createUpdates(deps) {
  const ft = deps.fetchText || fetchText;
  const log = deps.log || (() => {});
  const updater = deps.updater || null;
  let st = { state: 'idle', version: '', percent: 0, speed: 0, error: '' };
  let wantInstall = false;
  let token = 0;
  let timer = null;

  const set = (patch) => { st = { ...st, ...patch }; if (deps.onChange) deps.onChange({ ...st }); };
  const settle = (t) => (t === token);

  async function latestOnPage() {
    try { return parseVersion(await ft(FEED + 'latest.yml')); } catch (e) { log('update feed: ' + friendly(e)); return ''; }
  }

  // The built-in updater could not (or would not) do it: say honestly what the update page says.
  async function fallback(t, reason) {
    const latest = await latestOnPage();
    if (!settle(t)) return;
    clearTimeout(timer);
    if (latest && compareVersions(latest, deps.current) > 0) {
      log('update ' + latest + ' exists but could not be installed: ' + reason);
      set({ state: 'failed', version: latest, percent: 0, error: reason });
    } else if (reason && !latest) {
      set({ state: 'error', version: '', percent: 0, error: reason });
    } else {
      set({ state: 'current', version: '', percent: 0, error: '' });
    }
  }

  function check(opts = {}) {
    if (opts.install) wantInstall = true;
    if (st.state === 'ready') { if (wantInstall) deps.install(); return; }
    if (st.state === 'checking' || st.state === 'downloading') return;
    const t = ++token;
    set({ state: 'checking', version: '', percent: 0, speed: 0, error: '' });
    clearTimeout(timer);
    timer = setTimeout(() => { if (settle(t) && st.state === 'checking') fallback(t, 'The check took too long.'); }, deps.watchdogMs || 60000);
    if (!updater) { fallback(t, ''); return; }
    Promise.resolve().then(() => updater.checkForUpdates()).catch((e) => { log('check: ' + friendly(e)); fallback(t, friendly(e)); });
    // events below continue the story
  }

  if (updater) {
    updater.on('update-available', (i) => { clearTimeout(timer); log('found ' + i.version); set({ state: 'downloading', version: i.version, percent: 0, error: '' }); });
    updater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent || 0), speed: p.bytesPerSecond || 0 }));
    updater.on('update-downloaded', (i) => { log('downloaded ' + i.version); set({ state: 'ready', version: i.version, percent: 100, error: '' }); if (wantInstall && deps.install) deps.install(); });
    updater.on('update-not-available', () => { if (st.state === 'checking') fallback(token, ''); });
    updater.on('error', (e) => { log('error: ' + friendly(e)); if (st.state === 'checking' || st.state === 'downloading') fallback(token, friendly(e)); });
  }

  return {
    get: () => ({ ...st }),
    check,
    /** Press of "Update now": do it as soon as it can be done. */
    installNow() { wantInstall = true; if (st.state === 'ready') deps.install(); else check({ install: true }); },
    stop() { clearTimeout(timer); },
  };
}

module.exports = { FEED, INSTALLER, compareVersions, parseVersion, createUpdates, friendly, fetchText };
