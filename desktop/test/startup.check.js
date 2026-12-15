'use strict';
// Starts the real main process with a pretend Electron. This catches "the app dies at startup" bugs (a missing function made every screen empty).
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');

test('the app starts, registers every screen handler and answers state', async () => {
  const handlers = {}; const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-')); const noop = () => {};
  class Win { constructor() { this.webContents = { send: noop, on: noop, setWindowOpenHandler: noop }; } loadFile() { return Promise.resolve(); } on() {} once() {} show() {} focus() {} isDestroyed() { return false; } getBounds() { return { x: 0, y: 0, width: 500, height: 500 }; } isVisible() { return true; } hide() {} setMenuBarVisibility() {} removeMenu() {} setMenu() {} setAlwaysOnTop() {} setBounds() {} maximize() {} isMaximized() { return false; } setSkipTaskbar() {} }
  const electron = {
    app: { requestSingleInstanceLock: () => true, quit: noop, on: noop, getPath: () => ud, getVersion: () => '9.9.9', isPackaged: false, setLoginItemSettings: noop, getLoginItemSettings: () => ({}), whenReady: () => Promise.resolve(), setAppUserModelId: noop },
    BrowserWindow: Win, Tray: class { setToolTip() {} setContextMenu() {} on() {} }, Menu: { buildFromTemplate: (x) => x, setApplicationMenu: noop },
    Notification: class { show() {} static isSupported() { return false; } }, dialog: { showMessageBox: async () => ({ response: 1 }), showOpenDialog: async () => ({ canceled: true }) },
    ipcMain: { handle: (n, f) => { handlers[n] = f; }, on: noop }, shell: { beep: noop, openPath: noop, showItemInFolder: noop },
    nativeImage: { createFromPath: () => ({ resize: () => ({}), isEmpty: () => false }), createEmpty: () => ({}) }, safeStorage: { isEncryptionAvailable: () => false }, clipboard: { readText: () => '' },
    globalShortcut: { register: noop }, screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1366, height: 728 } }) },
  };
  const orig = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? electron : orig.call(this, r, ...a); };
  const errors = []; const onRej = (e) => errors.push(String(e && e.stack || e)); process.on('unhandledRejection', onRej);
  try {
    require('../src/main.js');
    for (let i = 0; i < 60 && !handlers.state; i++) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(errors, [], 'startup errors: ' + errors.join('\n'));
    const preload = fs.readFileSync(path.join(__dirname, '../src/preload.js'), 'utf8');
    for (const m of preload.matchAll(/call\('(\w+)'\)/g)) assert.equal(typeof handlers[m[1]], 'function', 'missing handler: ' + m[1]);
    const st = await handlers.state({});
    assert.equal(st.version, '9.9.9'); assert.ok(Array.isArray(st.phones));
    const bad = await handlers.pair({}, 'ABCDEFGH', 'not an address');
    assert.equal(bad.ok, false);
    const steps = await handlers.diagnose({}, '');
    assert.ok(steps.length >= 5);
  } finally { Module._load = orig; process.removeListener('unhandledRejection', onRej); setTimeout(() => process.exit(0), 100).unref(); }
});
