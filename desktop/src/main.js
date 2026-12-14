'use strict';
const { app, BrowserWindow, Tray, Menu, Notification, dialog, ipcMain, shell, nativeImage, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Config } = require('./config');
const { createServer } = require('./server');
const { createPhones } = require('./phones');
const { startResponder } = require('./discovery');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null; let tray = null; let config = null; let phones = null; let server = null; let responder = null;
const recent = [];
let busy = { state: 'idle' };
let quitting = false;
const hidden = process.argv.includes('--hidden');

const icon = () => nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png'));

function protect(s) { try { if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(s).toString('base64'); } catch (e) { /* fall back */ } return s; }
function unprotect(s) { if (s.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')); return s; }

function push() { if (win && !win.isDestroyed()) win.webContents.send('busy', busy); }
function notify(title, body) { try { if (Notification.isSupported()) new Notification({ title, body, icon: icon() }).show(); } catch (e) { /* ignore */ } }

function state() {
  return {
    name: config.name,
    receiveDir: config.receiveDir,
    sort: !!config.data.sort,
    autoStart: app.getLoginItemSettings().openAtLogin,
    roots: config.data.roots || [],
    phones: config.peerIds().map((pid) => ({ pid, name: config.peerName(pid) })),
    recent,
    version: app.getVersion(),
  };
}

function showWindow() { if (!win) createWindow(); win.show(); win.focus(); }

function createWindow() {
  win = new BrowserWindow({
    width: 520, height: 720, minWidth: 420, minHeight: 520, show: !hidden, autoHideMenuBar: true, icon: icon(), backgroundColor: '#FAF9F5',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
}

function buildTray() {
  tray = new Tray(icon().resize({ width: 16, height: 16 }));
  tray.setToolTip('Diablo');
  tray.on('click', showWindow);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Diablo', click: showWindow },
    { label: 'Open received files', click: () => shell.openPath(config.receiveDir) },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
}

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
  let ok = 0; let err = '';
  for (let i = 0; i < list.length; i++) {
    const { p, rel } = list[i];
    busy = { state: 'sending', name: path.basename(p), size: fs.statSync(p).size, done: 0, index: i + 1, total: list.length };
    push();
    const r = await sendersTo(pid)(p, rel);
    if (r.ok) ok++; else { err = r.error || 'failed'; break; }
  }
  busy = { state: 'idle' }; push();
  return { ok: !err, sent: ok, total: list.length, error: err };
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
  ipcMain.handle('setAutoStart', (e, on) => { app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] }); return state(); });
  ipcMain.handle('setSort', (e, on) => { config.set('sort', !!on); return state(); });
  ipcMain.handle('pair', (e, code) => phones.pair(String(code)).then((r) => ({ ...r, state: state() })));
  ipcMain.handle('removePhone', (e, pid) => { config.removePeer(String(pid)); return state(); });
  ipcMain.handle('check', (e, pid) => phones.hello(String(pid)));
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
  if (first) { config.save(); app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] }); }
  try { fs.mkdirSync(config.receiveDir, { recursive: true }); } catch (e) { /* chosen later */ }
  phones = createPhones(config);
  server = createServer({
    config, version: app.getVersion(), roots: () => config.data.roots || [],
    onBusy: (b) => { busy = b; push(); },
    onReceived: (i) => { recent.unshift({ name: i.name, path: i.path, from: i.from, at: Date.now() }); recent.length = Math.min(recent.length, 30); notify('Received from ' + (i.from || 'phone'), i.name); if (win && !win.isDestroyed()) win.webContents.send('recent'); },
    onItem: (i) => { notify((i.from || 'Phone') + ' sent you ' + (i.kind || 'text'), i.title || i.text.slice(0, 80)); },
    onRing: (i) => { shell.beep(); notify((i.from || 'Phone') + ' is looking for you', 'Rang this PC'); showWindow(); },
  });
  const port = await server.start();
  responder = startResponder(() => ({ name: config.name, port }));
  ipc();
  buildTray();
  createWindow();
});

app.on('before-quit', () => { quitting = true; try { server && server.stop(); responder && responder.close(); } catch (e) { /* ignore */ } });
