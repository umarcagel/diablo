'use strict';
const { app, BrowserWindow, Tray, Menu, Notification, dialog, ipcMain, shell, nativeImage, safeStorage, clipboard, globalShortcut, screen } = require('electron');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Config } = require('./config');
const { createServer } = require('./server');
const { createPhones } = require('./phones');
const { startResponder, localInfo } = require('./discovery');
const { codeSecret } = require('./crypto');
const { createOutbox } = require('./outbox');
const { askAI, validKeys } = require('./ai');

if (!app.requestSingleInstanceLock()) { app.quit(); }

// Never die from a stray error: write it down and carry on.
function logError(where, e) { try { fs.appendFileSync(path.join(app.getPath('userData'), 'diablo-pc.log'), `${new Date().toISOString()} ${where}: ${e && e.stack || e}\n`); } catch (x) { /* ignore */ } }
process.on('uncaughtException', (e) => logError('uncaughtException', e));
process.on('unhandledRejection', (e) => logError('unhandledRejection', e));

let pairing = null; let netKey = ''; let keysWaitUntil = 0; let outbox = null; let win = null; let tray = null; let config = null; let phones = null; let server = null; let responder = null;
const recent = [];
let busy = { state: 'idle' };
let quitting = false;
const hidden = process.argv.includes('--hidden');

const icon = () => nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png'));

function protect(s) { try { if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(s).toString('base64'); } catch (e) { /* fall back */ } return s; }
function unprotect(s) { if (s.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')); return s; }

function push() { if (win && !win.isDestroyed()) win.webContents.send('busy', busy); }
function notify(title, body) { try { if (Notification.isSupported()) new Notification({ title, body, icon: icon() }).show(); } catch (e) { /* ignore */ } }

function startupBlocked() {
  try { if (config.data.autoStartOff) return false; const l = app.getLoginItemSettings({ args: ['--hidden'] }); return l.executableWillLaunchAtLogin === false; } catch (e) { return false; }
}
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function pairingActive() { return !!pairing && Date.now() < pairing.until; }
function myAddress() {
  const all = localInfo().map((i) => i.ip);
  return all.find((a) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a)) || all[0] || '';
}

function state() {
  return {
    name: config.name,
    receiveDir: config.receiveDir,
    sort: !!config.data.sort,
    autoStart: !config.data.autoStartOff,
    startupBlocked: startupBlocked(),
    roots: config.data.roots || [],
    phones: config.peerIds().map((pid) => ({ pid, name: config.peerName(pid), waiting: outbox ? outbox.count(pid) : 0 })),
    recent,
    version: app.getVersion(),
    hasKeys: config.getAi().length > 0,
    waitingKeys: Date.now() < keysWaitUntil,
  };
}

function showWindow() { if (!win) createWindow(); win.show(); win.focus(); }

/** Fits inside the visible part of the screen (above the taskbar), centred, and remembers the size. */
function startBounds() {
  const d = screen.getPrimaryDisplay().workArea;
  const w = Math.min(560, d.width - 24); const h = Math.min(780, d.height - 24);
  const saved = config.data.bounds;
  if (saved && saved.width && saved.height) {
    const disp = screen.getDisplayMatching(saved).workArea;
    const width = Math.min(saved.width, disp.width); const height = Math.min(saved.height, disp.height);
    const x = Math.min(Math.max(saved.x, disp.x), disp.x + disp.width - width); const y = Math.min(Math.max(saved.y, disp.y), disp.y + disp.height - height);
    return { x, y, width, height };
  }
  return { x: d.x + Math.round((d.width - w) / 2), y: d.y + Math.round((d.height - h) / 2), width: w, height: h };
}

function createWindow() {
  const b = startBounds();
  win = new BrowserWindow({
    ...b, minWidth: 360, minHeight: 360, show: !hidden, autoHideMenuBar: true, icon: icon(), backgroundColor: '#F9F8F5', title: 'Diablo',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  let t = null;
  const keep = () => { clearTimeout(t); t = setTimeout(() => { if (win && !win.isDestroyed() && !win.isMaximized() && !win.isMinimized()) config.set('bounds', win.getBounds()); }, 600); };
  win.on('resize', keep); win.on('move', keep);
  win.webContents.on('render-process-gone', () => { logError('renderer gone', ''); try { win.reload(); } catch (e) { /* ignore */ } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function buildTray() {
  tray = new Tray(icon().resize({ width: 32, height: 32 }));
  tray.setToolTip('Diablo');
  tray.on('click', showWindow);
  tray.on('right-click', () => { tray.setContextMenu(trayMenu()); tray.popUpContextMenu(); });
  tray.setContextMenu(trayMenu());
}

function trayMenu() {
  const items = [{ label: 'Open Diablo', click: showWindow }];
  for (const pid of config.peerIds()) {
    const n = config.peerName(pid) || 'phone';
    items.push({ label: 'Send files to ' + n + '…', click: async () => { const r = await dialog.showOpenDialog({ title: 'Send to ' + n, properties: ['openFile', 'multiSelections'] }); if (!r.canceled && r.filePaths.length) report(n, await sendMany(pid, r.filePaths)); } });
    items.push({ label: 'Send clipboard text to ' + n, click: async () => { const t = clipboard.readText(); if (!t) return notify('Clipboard is empty', 'Copy some text first.'); const r = await phones.sendText(pid, t, t.slice(0, 40), 'text'); notify(r.ok ? 'Sent to ' + n : 'Could not send', r.ok ? t.slice(0, 60) : (r.error || '')); } });
    items.push({ label: 'Ring ' + n, click: () => phones.ring(pid) });
  }
  items.push({ type: 'separator' }, { label: 'Open received files', click: () => shell.openPath(config.receiveDir) }, { label: 'Quit Diablo', click: async () => { const r = await dialog.showMessageBox({ type: 'question', buttons: ['Keep running', 'Quit'], defaultId: 0, cancelId: 0, title: 'Quit Diablo?', message: 'Quit Diablo?', detail: 'Your PC will stop receiving files from your phone until Windows starts it again.' }); if (r.response === 1) { quitting = true; app.quit(); } } });
  return Menu.buildFromTemplate(items);
}

function report(n, r) { if (r.total) notify(r.ok ? 'Sent to ' + n : 'Not all sent', r.queued ? `${r.queued} waiting until ${n} is reachable` : r.ok ? `${r.sent} file${r.sent === 1 ? '' : 's'}` : (r.error || '')); }

function sendersTo(pid) { return (f, rel) => phones.sendFile(pid, f, { rel, onBytes: (n) => { busy = { ...busy, state: 'sending', done: (busy.done || 0) + n }; push(); } }); }

async function sendMany(pid, files) {
  const list = [];
  // folders keep their structure: rel = folder name/sub/...
  const add = (p, rel) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) for (const n of fs.readdirSync(p)) add(path.join(p, n), rel ? rel + '/' + path.basename(p) : path.basename(p));
    else list.push({ p, rel });
  };
  for (const f of files) add(f, '');
  let ok = 0; let err = ''; let queued = 0;
  for (let i = 0; i < list.length; i++) {
    const { p, rel } = list[i];
    busy = { state: 'sending', name: path.basename(p), size: fs.statSync(p).size, done: 0, index: i + 1, total: list.length };
    push();
    const r = await sendersTo(pid)(p, rel);
    if (r.ok) ok++;
    else if (r.unreachable) { for (let j = i; j < list.length; j++) outbox.add(pid, list[j].p, list[j].rel); queued = list.length - i; break; }
    else { err = r.error || 'failed'; break; }
  }
  busy = { state: 'idle' }; push();
  return { ok: !err, sent: ok, total: list.length, queued, error: err };
}

function ipc() {
  ipcMain.handle('state', () => state());
  ipcMain.handle('chooseReceive', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Where should received files go?', properties: ['openDirectory', 'createDirectory'], defaultPath: config.receiveDir });
    if (!r.canceled && r.filePaths[0]) { config.set('receiveDir', r.filePaths[0]); }
    return state();
  });
  ipcMain.handle('openReceive', () => shell.openPath(config.receiveDir));
  ipcMain.handle('showItem', (e, p) => { shell.showItemInFolder(String(p)); });
  ipcMain.handle('setAutoStart', (e, on) => { config.set('autoStartOff', !on); app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] }); return state(); });
  ipcMain.handle('setSort', (e, on) => { config.set('sort', !!on); return state(); });
  ipcMain.handle('pair', (e, code) => phones.pair(String(code)).then((r) => ({ ...r, state: state() })));
  ipcMain.handle('removePhone', (e, pid) => { config.removePeer(String(pid)); return state(); });
  ipcMain.handle('check', (e, pid) => phones.hello(String(pid)));
  ipcMain.handle('sendClipboard', async (e, pid) => { const t = clipboard.readText(); if (!t) return { ok: false, error: 'The clipboard is empty. Copy some text first.' }; return phones.sendText(String(pid), t, t.slice(0, 40), 'text'); });
  ipcMain.handle('pairStart', async () => {
    const ip = myAddress(); const port = server.port();
    if (!ip || !port) return { ok: false, error: 'This PC is not on a network yet. Connect to Wi-Fi first.' };
    const code = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
    pairing = { code, until: Date.now() + 3 * 60 * 1000, fails: 0 };
    try {
      const QRCode = require('qrcode');
      const qr = await QRCode.toDataURL(`diablo://phone?h=${ip}&p=${port}&c=${code}`, { margin: 1, width: 220, color: { dark: '#1F1D1B', light: '#FFFFFF' } });
      return { ok: true, code, qr, host: ip, port };
    } catch (e) { logError('qr', e); return { ok: true, code, qr: '', host: ip, port }; }
  });
  ipcMain.handle('pairStop', () => { pairing = null; return true; });
  ipcMain.handle('snap', (e, pid) => phones.snap(String(pid)));
  ipcMain.handle('change', (e, pid, payload) => {
    const p = payload || {};
    const kinds = ['note', 'task', 'noteedit', 'taskdone', 'alarm', 'alarmdel'];
    if (!kinds.includes(p.kind)) return { ok: false, error: 'Unknown change.' };
    const clean = { kind: p.kind, title: String(p.title || '').slice(0, 300), text: String(p.text || '').slice(0, 200000) };
    for (const k of ['id', 'due', 'time', 'repeat']) if (p[k]) clean[k] = String(p[k]).slice(0, 80);
    if (Number(p.base) > 0) clean.base = Number(p.base);
    return phones.change(String(pid), clean);
  });
  ipcMain.handle('requestKeys', async (e, pid) => {
    const r = await phones.requestKeys(String(pid));
    if (r.ok) keysWaitUntil = Date.now() + 10 * 60 * 1000;
    return r;
  });
  ipcMain.handle('clearKeys', () => { config.clearAi(); keysWaitUntil = 0; return state(); });
  ipcMain.handle('command', (e, pid, cmd, text) => (cmd === 'say' || cmd === 'openapp') ? phones.command(String(pid), cmd, String(text || '')) : { ok: false, error: 'Unknown command.' });
  ipcMain.handle('chat', (e, messages) => askAI(config.getAi(), Array.isArray(messages) ? messages : []));
  ipcMain.handle('ring', (e, pid) => phones.ring(String(pid)));
  ipcMain.handle('pickAndSend', async (e, pid) => {
    const r = await dialog.showOpenDialog(win, { title: 'Send to phone', properties: ['openFile', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return { ok: true, sent: 0, total: 0 };
    return sendMany(String(pid), r.filePaths);
  });
  ipcMain.handle('pickFolderAndSend', async (e, pid) => {
    const r = await dialog.showOpenDialog(win, { title: 'Send a folder to the phone', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths.length) return { ok: true, sent: 0, total: 0 };
    return sendMany(String(pid), r.filePaths);
  });
  ipcMain.handle('sendPaths', (e, pid, files) => sendMany(String(pid), (files || []).map(String)));
  ipcMain.handle('browse', (e, pid, p) => phones.list(String(pid), String(p || '')));
  ipcMain.handle('download', async (e, pid, remote, name) => {
    const dest = path.join(config.receiveDir, 'From ' + (config.peerName(String(pid)) || 'phone').replace(/[\\/:*?"<>|]/g, '_'), String(name).replace(/[\\/:*?"<>|]/g, '_'));
    busy = { state: 'receiving', name: String(name), size: 0, done: 0 }; push();
    const r = await phones.fetchFile(String(pid), String(remote), dest, (n) => { busy = { ...busy, done: (busy.done || 0) + n }; push(); });
    busy = { state: 'idle' }; push();
    if (r.ok) { recent.unshift({ name: String(name), path: dest, from: config.peerName(String(pid)), at: Date.now() }); recent.length = Math.min(recent.length, 30); }
    return r;
  });
  ipcMain.handle('addRoot', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Share a folder with your phone (read only)', properties: ['openDirectory'] });
    if (!r.canceled && r.filePaths[0]) { const a = new Set(config.data.roots || []); a.add(r.filePaths[0]); config.set('roots', [...a]); }
    return state();
  });
  ipcMain.handle('removeRoot', (e, p) => { config.set('roots', (config.data.roots || []).filter((x) => x !== p)); return state(); });
}

app.on('second-instance', showWindow);
app.on('window-all-closed', () => { /* stay in the tray */ });

app.whenReady().then(async () => {
  const userData = app.getPath('userData');
  const first = !fs.existsSync(path.join(userData, 'diablo-pc.json'));
  config = new Config(path.join(userData, 'diablo-pc.json'), { name: os.hostname(), receiveDir: path.join(app.getPath('downloads'), 'Diablo'), protect, unprotect });
  if (first) config.save();
  // On by default, re-checked on every launch. Only the person turning it off inside the app switches it off.
  try { app.setLoginItemSettings({ openAtLogin: !config.data.autoStartOff, args: ['--hidden'] }); } catch (e) { logError('autostart', e); }
  try { fs.mkdirSync(config.receiveDir, { recursive: true }); } catch (e) { /* chosen later */ }
  phones = createPhones(config);
  outbox = createOutbox(config, phones, () => { if (win && !win.isDestroyed()) win.webContents.send('recent'); });
  server = createServer({
    outbox, config, pairingSecret: () => (pairingActive() ? codeSecret(pairing.code) : null),
    onPaired: (i) => { pairing = null; notify('Phone paired', i.name + ' is now connected.'); if (win && !win.isDestroyed()) win.webContents.send('recent'); },
    onPairFail: () => { if (pairing && ++pairing.fails >= 5) pairing = null; }, version: app.getVersion(), roots: () => config.data.roots || [],
    onBusy: (b) => { busy = b; push(); },
    onReceived: (i) => { recent.unshift({ name: i.name, path: i.path, from: i.from, at: Date.now() }); recent.length = Math.min(recent.length, 30); notify('Received from ' + (i.from || 'phone'), i.name); if (win && !win.isDestroyed()) win.webContents.send('recent'); },
    onItem: (i) => {
      if (i.kind === 'keys') {
        // Only accepted when this PC asked for them a moment ago.
        if (Date.now() > keysWaitUntil) return;
        try {
          const list = validKeys((JSON.parse(i.text) || {}).providers);
          if (!list.length) return;
          config.setAi(list); keysWaitUntil = 0;
          notify('AI keys received', 'You can now chat with Diablo on this PC.');
          if (win && !win.isDestroyed()) win.webContents.send('recent');
        } catch (e) { /* ignore a bad package */ }
        return;
      } notify((i.from || 'Phone') + ' sent you ' + (i.kind || 'text'), i.title || i.text.slice(0, 80)); },
    onRing: (i) => { shell.beep(); notify((i.from || 'Phone') + ' is looking for you', 'Rang this PC'); showWindow(); },
  });
  const port = await server.start();
  responder = startResponder(() => ({ name: config.name, port, pairing: pairingActive() }));
  ipc();
  buildTray();
  createWindow();
  try { globalShortcut.register('Control+Alt+D', showWindow); } catch (e) { /* hotkey taken */ }
  try { globalShortcut.register('Control+Alt+Space', () => { showWindow(); if (win) win.webContents.send('goto-chat'); }); } catch (e) { /* hotkey taken */ }
  setTimeout(() => outbox.flush(), 5000);
  // Wi-Fi often arrives after the PC has started: notice network changes, flush waiting files and refresh the tray.
  const refreshStatus = async () => {
    try {
      const key = localInfo().map((i) => i.ip).sort().join(',');
      const changed = key !== netKey; netKey = key;
      const names = [];
      for (const pid of config.peerIds()) { const r = await phones.quick(pid); if (r) names.push(config.peerName(pid)); }
      tray.setToolTip(!key ? 'Diablo: waiting for Wi-Fi' : names.length ? 'Diablo: connected to ' + names.join(', ') : 'Diablo: looking for your phone');
      if (changed && key && outbox.count()) outbox.flush();
      if (tray) tray.setContextMenu(trayMenu());
    } catch (e) { logError('status', e); }
  };
  setTimeout(refreshStatus, 3000);
  setInterval(refreshStatus, 45000);
  setInterval(() => { if (outbox.count()) outbox.flush().then((n) => { if (n) notify('Sent', n + ' waiting file' + (n === 1 ? '' : 's') + ' delivered'); }); }, 60000);
});

app.on('before-quit', () => { quitting = true; try { globalShortcut.unregisterAll(); } catch (e) { /* ignore */ } try { server && server.stop(); responder && responder.close(); } catch (e) { /* ignore */ } });
