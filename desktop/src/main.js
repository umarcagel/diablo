'use strict';
const { app, BrowserWindow, Tray, Menu, Notification, dialog, ipcMain, shell, nativeImage, safeStorage, clipboard, globalShortcut, screen, powerSaveBlocker } = require('electron');
const crypto = require('crypto');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Config } = require('./config');
const { createServer } = require('./server');
const { createPhones } = require('./phones');
const { startResponder, localInfo, discover, canConnect } = require('./discovery');
const mdnsLib = require('./mdns');
const { createRemote } = require('./remote');
const { codeSecret } = require('./crypto');
const { createOutbox } = require('./outbox');
const { askAI, validKeys } = require('./ai');
const { createIndex } = require('./search');
const control = require('./control');
const jobs = require('./jobs');
const pcsec = require('./pcsec');
const { downloadFolder, safe } = require('./folder');
const { createStream, isMedia } = require('./stream');
const { createPowers } = require('./pcpowers');
const { createNightShift } = require('./nightshift');
const { createClipWatch } = require('./clipwatch');
const { createBrain } = require('./brain');
const { createStudy } = require('./study');
const { createEngine } = require('./engine');
let engineInst = null; let hddCache = null;
// What this PC can do, for the local AI check: processor, memory, free disk space, and whether the disk is a hard disk.
async function pcInfo() {
  const cpus = os.cpus(); let freeDiskGB = null;
  try { const st = fs.statfsSync(app.getPath('userData')); freeDiskGB = st.bavail * st.bsize / 2 ** 30; } catch (e) { /* unknown */ }
  if (hddCache === null) { hddCache = await new Promise((res) => { try { require('child_process').execFile('powershell', ['-NoProfile', '-Command', '(Get-PhysicalDisk | Select-Object -First 1).MediaType'], { windowsHide: true, timeout: 5000 }, (e, so) => res(!e && /HDD/i.test(String(so)))); } catch (e) { res(false); } }); }
  return { cpuModel: (cpus[0] || {}).model || '', cores: cpus.length, totalRamGB: os.totalmem() / 2 ** 30, freeRamGB: os.freemem() / 2 ** 30, freeDiskGB, hdd: hddCache };
}
const engine = () => engineInst || (engineInst = createEngine({ dir: path.join(app.getPath('userData'), 'engine'), infoImpl: pcInfo }));
const localAi = { ask: (...a) => engine().ask(...a), status: () => engine().status() };
async function askBest(keys, msgs, f, system) { const r = await askAI(keys, msgs, f, system); if (r.ok) return r; const l = await localAi.ask(msgs); return l.ok ? l : r; }
let brainInst = null;
let studyInst = null;
const brainStudy = () => studyInst || (studyInst = createStudy({
  file: path.join(app.getPath('userData'), 'brain-study.json'), brain: brainStore(),
  getKeys: () => validKeys(config.getAi()), ask: (keys, msgs) => askAI(keys, msgs),
  share: async () => { const text = JSON.stringify({ reply: true, facts: brainStore().shareable(80) }); for (const pid of config.peerIds()) { const st = presence ? presence.status(pid) : {}; if (st.online === false) continue; await phones.sendText(pid, text, 'brain', 'brain').catch(() => {}); } },
}));
let packInst = null;
const packHub = () => packInst || (packInst = require('./learnpack').createPack(path.join(app.getPath('userData'), 'learn-pack.json')));
const brainStore = () => brainInst || (brainInst = createBrain(path.join(app.getPath('userData'), 'brain.json')));
const audio = require('./audio');
const doctext = require('./doctext');
const battery = require('./battery');
const { createChats } = require('./chats');
const { createPresence } = require('./presence');

if (!app.requestSingleInstanceLock()) { app.quit(); }

// Never die from a stray error: write it down and carry on.
const actlog = () => (alogInst || (alogInst = require('./activitylog').createLog(path.join(app.getPath('userData'), 'activity'))));
let alogInst = null; let actAlert = null; // actAlert: { text } while the log is big or slow and the person has not decided yet
/** Writes any action into the activity log (transfers have their own line in addActivity). */
function logEvent(summary, ok = true, extra = {}) { try { const e = { at: Date.now(), cat: 'event', summary: String(summary || '').slice(0, 300), ok: ok !== false, ...extra }; actlog().append(e); activity.unshift(e); activity.length = Math.min(activity.length, 60); if (win && !win.isDestroyed()) win.webContents.send('recent'); } catch (x) { /* ignore */ } }
function logError(where, e) { try { fs.appendFileSync(path.join(app.getPath('userData'), 'diablo-pc.log'), `${new Date().toISOString()} ${where}: ${e && e.stack || e}\n`); } catch (x) { /* ignore */ } }
process.on('uncaughtException', (e) => logError('uncaughtException', e));
process.on('unhandledRejection', (e) => logError('unhandledRejection', e));

let sidx = null; let streamer = null; let presence = null; let folderJob = null; const thumbMem = new Map(); let thumbBusy = 0; const thumbWait = []; let pendingRisk = null; let receivedSince = 0; let firewall = true; const activity = []; const contact = {}; let pairing = null; let netKey = ''; let keysWaitUntil = 0; let outbox = null; let win = null; let tray = null; let config = null; let phones = null; let server = null; let responder = null; let remote = null; let banner = null; let bannerNote = null; let ring = null; let ringTimer = null; let bannerTimer = null; let chats = null;
const recent = [];
let busy = { state: 'idle' };
let quitting = false;
const hidden = process.argv.includes('--hidden');

const icon = () => nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'icon.png'));

function protect(s) { try { if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(s).toString('base64'); } catch (e) { /* fall back */ } return s; }
function unprotect(s) { if (s.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')); return s; }

function push() { if (win && !win.isDestroyed()) win.webContents.send('busy', busy); }
function notify(title, body) { try { if (Notification.isSupported()) new Notification({ title, body, icon: icon() }).show(); } catch (e) { /* ignore */ } }


// ---- Windows Firewall: the phone connects INTO this PC, so Windows must allow it ----
const FW = 'Diablo phone link';
const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { windowsHide: true, timeout: 30000 }, (e, out) => res({ e, out: String(out || '') })));
async function firewallOk() {
  if (process.platform !== 'win32') return true;
  const r = await run('netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=' + FW]);
  return !r.e && /Enabled:\s+Yes/i.test(r.out) && /8765/.test(r.out);
}
async function allowFirewall() {
  if (process.platform !== 'win32') return true;
  const exe = process.execPath;
  const n = `name="${FW}"`;
  const cmd = `netsh advfirewall firewall delete rule ${n} & netsh advfirewall firewall add rule ${n} dir=in action=allow protocol=TCP localport=8765 profile=any enable=yes & netsh advfirewall firewall add rule ${n} dir=in action=allow protocol=UDP localport=8766 profile=any enable=yes & netsh advfirewall firewall add rule ${n} dir=in action=allow program="${exe}" profile=any enable=yes`;
  await run('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', `Start-Process cmd.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '/c ${cmd.replace(/'/g, "''")}'`]);
  firewall = await firewallOk();
  return firewall;
}
async function ensureFirewall() {
  firewall = await firewallOk();
  if (firewall) return;
  const r = await dialog.showMessageBox({ type: 'question', buttons: ['Allow', 'Not now'], defaultId: 0, cancelId: 1, title: 'Diablo', message: 'Let your phone send files to this PC?', detail: 'Windows blocks phones from connecting to this PC unless you allow it. Click Allow, then Yes on the Windows permission window that follows. This is asked once.' });
  if (r.response === 0) await allowFirewall();
}

/** What the PC knows about its Wi-Fi: band and link speed (Windows only). */
async function wifiInfo() {
  if (process.platform !== 'win32') return null;
  const r = await run('netsh', ['wlan', 'show', 'interfaces']);
  if (r.e) return null;
  const g = (k) => { const m = new RegExp('^\\s*' + k + '\\s*:\\s*(.+)$', 'mi').exec(r.out); return m ? m[1].trim() : ''; };
  const ch = parseInt(g('Channel'), 10);
  if (!ch) return null;
  return { ssid: g('SSID'), radio: g('Radio type'), channel: ch, band: ch <= 14 ? '2.4 GHz' : '5 GHz', linkMbps: parseInt(g('Receive rate \\(Mbps\\)'), 10) || 0 };
}
function speedAdvice(res, wifi) {
  const slow = Math.min(res.fromPhone, res.toPhone || res.fromPhone);
  if (slow >= 15) return 'Fast link. Large files will go quickly.';
  if (wifi && wifi.band === '2.4 GHz') return 'This PC is on 2.4 GHz Wi-Fi, which is slow. Connect this PC and the phone to the 5 GHz network (often named with 5G at the end), and keep both near the router.';
  if (slow >= 5) return 'Medium speed. The Wi-Fi is the limit. Moving closer to the router, or the 5 GHz network, helps.';
  return 'Slow link. The Wi-Fi is the limit, not Diablo. Use the 5 GHz network, move closer to the router, or avoid a phone hotspot.';
}

function addActivity(a) {
  try { actlog().append({ at: Date.now(), cat: 'file', ...a, summary: (a.dir === 'in' ? 'Received ' : 'Sent ') + a.name + (a.ok ? '' : ' (failed' + (a.error ? ': ' + a.error : '') + ')') + (a.dir === 'in' ? ' from ' + (a.from || 'a phone') : ' to ' + (a.to || 'a phone')) }); } catch (e) { /* ignore */ }
  activity.unshift({ at: Date.now(), ...a });
  activity.length = Math.min(activity.length, 60);
  if (a.dir === 'in' && a.ok) receivedSince++;
  if (a.dir === 'in' && a.ok && a.path) { recent.unshift({ name: a.name, path: a.path, from: a.from, at: Date.now() }); recent.length = Math.min(recent.length, 30); }
  if (win && !win.isDestroyed()) win.webContents.send('recent');
}

let upd = null;
function setupUpdater() {
  let updater = null;
  if (app.isPackaged) {
    try { updater = require('electron-updater').autoUpdater; updater.autoDownload = true; updater.autoInstallOnAppQuit = true; updater.logger = null; } catch (e) { logError('updater', e); updater = null; }
  }
  const { createUpdates, INSTALLER } = require('./updates');
  const install = () => { quitting = true; if (updater) updater.quitAndInstall(true, true); else shell.openExternal(INSTALLER); };
  let told = '';
  upd = createUpdates({
    current: app.getVersion(), updater, install,
    log: (t) => logError('update', t),
    onChange: (u) => {
      if (win && !win.isDestroyed()) win.webContents.send('recent');
      if (tray) tray.setContextMenu(trayMenu());
      if (u.state === 'ready' && told !== u.version) { told = u.version; notify('Diablo update ready', 'Version ' + u.version + ' installs when Diablo restarts, or press Restart now.'); }
    },
  });
  setTimeout(() => upd.check(), 5000);
  setInterval(() => upd.check(), 3600 * 1000);
}

function startupBlocked() {
  try { if (config.data.autoStartOff) return false; const l = app.getLoginItemSettings({ args: ['--hidden'] }); return l.executableWillLaunchAtLogin === false; } catch (e) { return false; }
}
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function pairingActive() { return !!pairing && Date.now() < pairing.until; }
function myAddress() {
  const all = localInfo().map((i) => i.ip);
  return all.find((a) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a)) || all[0] || '';
}

let actInfoCache = { at: 0, v: { entries: 0, bytes: 0 } };
function actInfo() { if (Date.now() - actInfoCache.at > 30000) { try { const z = actlog().size(); actInfoCache = { at: Date.now(), v: { entries: z.entries, bytes: z.bytes } }; } catch (e) { /* ignore */ } } return actInfoCache.v; }
let builderInst = null; let builderBusy = false; let tokenUntil = 0;
const pcBuilder = () => (builderInst || (builderInst = require('./builder').createPcBuilder({ config, file: path.join(app.getPath('userData'), 'builder.json'), log: (s, ok) => logEvent(s, ok) })));
function builderStatus(t) { try { if (win && !win.isDestroyed()) win.webContents.send('builderStatus', String(t || '')); } catch (e) { /* ignore */ } }
async function builderView() {
  const b = pcBuilder(); const st = await b.load();
  const projects = st.projects.map((p) => ({ id: p.id, kind: p.kind, title: p.title, repo: p.repo, branch: p.branch, state: p.state, message: p.message || '', merging: !!p.merging, pages: p.pages || '', tries: p.tries || 0, createdAt: p.createdAt }));
  return { ok: true, connected: await b.hasToken(), login: st.login || '', model: st.model, hasKeys: config.getAi().some((k) => ['openrouter', 'groq', 'mistral'].includes(k.id)), busy: builderBusy, projects, needs: st.needs.slice(0, 20) };
}
async function builderRun(fn) {
  if (builderBusy) return { ok: false, error: 'The builder is already working. Wait a moment.' };
  builderBusy = true;
  try { const r = await fn(pcBuilder()); return { ...(await builderView()), result: r }; }
  catch (e) { logError('builder', e); return { ...(await builderView()), result: { ok: false, error: String(e && e.message || e).slice(0, 200) } }; }
  finally { builderBusy = false; builderStatus(''); }
}
// The PC issues report: yesterday's problems (activity log + error log), saved as a text file in Documents\Diablo to copy to Claude.
function issuesFor(daysAgo, force) {
  const D = require('./daily'); const os = require('os'); const now = new Date(); const day = D.dayStart(now.getTime(), daysAgo);
  let logText = ''; try { logText = fs.readFileSync(path.join(app.getPath('userData'), 'diablo-pc.log'), 'utf8'); } catch (x) { /* no error log yet */ }
  const r = D.buildIssues(D.entriesOn(actlog(), day), D.errorsOn(logText, day), { version: app.getVersion(), os: 'Windows ' + os.release(), pc: (config && config.name) || os.hostname(), label: D.dayLabel ? D.dayLabel(day) : D.ymd(day) });
  let file = '';
  if (r.problems > 0 || force) {
    try { const dir = path.join(app.getPath('documents'), 'Diablo'); fs.mkdirSync(dir, { recursive: true }); file = path.join(dir, 'Issues report ' + D.ymd(day) + '.txt'); fs.writeFileSync(file, r.text, 'utf8'); logEvent('Issues report saved'); } catch (x) { logError('issues report', x); file = ''; }
  }
  return { text: r.text, problems: r.problems, file };
}
let dailyCache = { day: '', v: null };
/** Yesterday's summary, shown from noon until it is dismissed for the day. */
function dailyNow() {
  try {
    const D = require('./daily'); const now = new Date();
    if (!D.summaryDue(config.data.dailySeen || null, now)) return null;
    const key = D.ymd(now);
    if (dailyCache.day !== key || !dailyCache.v) { dailyCache = { day: key, v: D.summaryFor(actlog(), now.getTime()) }; try { const iss = issuesFor(1, false); if (iss.file) dailyCache.v.lines.push('Problems written up: ' + iss.file); } catch (x) { logError('issues report', x); } }
    return dailyCache.v;
  } catch (e) { logError('daily summary', e); return null; }
}
function state() {
  return {
    name: config.name,
    receiveDir: config.receiveDir,
    sort: !!config.data.sort,
    autoStart: !config.data.autoStartOff,
    startupBlocked: startupBlocked(),
    roots: config.data.roots || [],
    phones: config.peerIds().map((pid) => ({ pid, name: config.peerName(pid), nick: config.peerNick(pid), owner: config.peerOwnerName(pid), kind: config.peerKind(pid), waiting: outbox ? outbox.count(pid) : 0, lastSeen: contact[pid] || 0, online: presence ? presence.status(pid).online : null, bat: presence ? presence.status(pid).bat : undefined, chg: presence ? !!presence.status(pid).chg : false, seenAt: presence ? presence.status(pid).lastSeen : 0 })),
    explorer: !config.data.explorerOff, clipOff: !!config.data.clipOff, activity, actAlert, actInfo: actInfo(), update: upd ? upd.get() : { state: 'idle' }, firewall, packaged: app.isPackaged,
    recent,
    version: app.getVersion(),
    hasKeys: config.getAi().length > 0,
    index: sidx ? sidx.info() : { at: 0, files: 0, docs: 0, building: false }, tidyOn: !!config.data.tidyOn, nightShiftOn: !config.data.nightShiftOff, clipShare: !!config.data.clipShare, quiet: quietNow, myName: config.name, nsLast: nightShiftObj ? nightShiftObj.lastRun() : 0, phoneCmds: !!config.data.phoneCmds, remoteOn: !!config.data.remoteOn, reportOff: !!config.data.reportOff, report: config.data.report || null, daily: dailyNow(),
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

let tipBase = 'Diablo'; let meterInst = null; let iconDrawn = false;
function drawSpeedIcon() {
  if (!tray) return;
  try {
    if (meter().iconOn()) {
      const sp = meter().speed(); const b = require('./neticon').bitmap(sp.down + sp.up);
      tray.setImage(nativeImage.createFromBitmap(b.buffer, { width: b.width, height: b.height })); iconDrawn = true;
    } else if (iconDrawn) { tray.setImage(icon().resize({ width: 32, height: 32 })); iconDrawn = false; }
  } catch (e) { /* ignore */ }
}
const meter = () => meterInst || (meterInst = require('./netmeter').createMeter(path.join(app.getPath('userData'), 'netmeter.json'), { onTick: () => { setTip(); drawSpeedIcon(); } }));
function setTip(base) {
  if (base) tipBase = base;
  if (!tray) return;
  try {
    const nm = require('./netmeter'); const sp = meter().speed();
    tray.setToolTip((tipBase + '\n\u2193 ' + nm.fmtBytes(sp.down) + '/s  \u2191 ' + nm.fmtBytes(sp.up) + '/s').slice(0, 120));
  } catch (e) { tray.setToolTip(tipBase); }
}
function buildTray() {
  tray = new Tray(icon().resize({ width: 32, height: 32 }));
  setTip('Diablo');
  tray.on('click', showWindow);
  tray.on('right-click', () => { tray.setContextMenu(trayMenu()); tray.popUpContextMenu(); });
  tray.setContextMenu(trayMenu());
}

function trayMenu() {
  const items = [{ label: 'Open Diablo', click: showWindow }];
  for (const pid of config.peerIds()) {
    const n = config.peerName(pid) || 'phone';
    items.push({ label: 'Send files to ' + n + '…', click: async () => { const r = await dialog.showOpenDialog({ title: 'Send to ' + n, properties: ['openFile', 'multiSelections'] }); if (!r.canceled && r.filePaths.length) report(n, await sendMany(pid, r.filePaths)); } });
    items.push({ label: 'Send clipboard text to ' + n, click: async () => { const t = clipboard.readText(); if (!t) return notify('Clipboard is empty', 'Copy some text first.'); const r = await phones.sendText(pid, t, t.slice(0, 40), config.peerKind(pid) === 'pc' ? 'clip' : 'text'); notify(r.ok ? 'Sent to ' + n : 'Could not send', r.ok ? t.slice(0, 60) : (r.error || '')); } });
    if (config.peerKind(pid) !== 'pc') items.push({ label: 'Ring ' + n, click: () => phones.ring(pid) });
  }
  if (config.peerIds().length) items.push({ label: quietNow ? 'Wake all my devices' : 'Quiet all my devices', click: () => quietAll(!quietNow) });
  const u = upd ? upd.get() : { state: 'idle' };
  if (u.state === 'ready') items.unshift({ label: 'Restart to update to ' + u.version, click: () => upd.installNow() });
  else if (u.state !== 'checking' && u.state !== 'downloading') items.unshift({ label: 'Check for updates', click: () => upd && upd.check({ install: true }) });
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
    const t0 = Date.now(); const r = await sendersTo(pid)(p, rel);
    addActivity({ dir: 'out', name: path.basename(p), size: busy.size || 0, to: config.peerName(pid), ok: !!r.ok, error: r.ok ? '' : (r.error || ''), speed: r.ok ? (busy.size || 0) / 1048576 / Math.max(0.001, (Date.now() - t0) / 1000) : 0 });
    if (r.ok) ok++;
    else if (r.unreachable) { for (let j = i; j < list.length; j++) outbox.add(pid, list[j].p, list[j].rel); queued = list.length - i; break; }
    else { err = r.error || 'failed'; break; }
  }
  busy = { state: 'idle' }; push();
  return { ok: !err, sent: ok, total: list.length, queued, error: err };
}

// ---- Search memory, PC commands, overnight jobs, protection check ----
function searchFolders() {
  const out = new Set();
  for (const n of ['documents', 'desktop', 'downloads']) { try { out.add(app.getPath(n)); } catch (e) { /* no such folder */ } }
  if (config.receiveDir) out.add(config.receiveDir);
  for (const r of (config.data.roots || [])) out.add(r);
  return [...out];
}
async function phoneDocs() {
  const docs = [];
  for (const pid of config.peerIds()) {
    if (config.peerKind(pid) === 'pc') continue;
    let r; try { r = await phones.snap(pid); } catch (e) { continue; }
    if (!r || !r.ok || r.off) continue;
    const from = config.peerName(pid);
    for (const n of (r.notes || [])) docs.push({ kind: 'note', title: n.title || String(n.text || '').split('\n')[0].slice(0, 60), text: String(n.text || '').slice(0, 4000), from });
    for (const t of (r.tasks || [])) docs.push({ kind: 'task', title: String(t.title || t.text || '').slice(0, 80), text: String(t.text || t.title || '').slice(0, 500), from });
  }
  return docs;
}
async function shellOpen(p) { const e = await shell.openPath(p); return !e; }
async function runAction(a) {
  if (a.kind === 'folder') {
    const p = a.name === 'received' ? config.receiveDir : app.getPath(a.name);
    return (await shellOpen(p)) ? 'Opened.' : 'Could not open that folder.';
  }
  if (a.kind === 'site') { shell.openExternal(a.url); return 'Opened ' + a.name + ' in your browser.'; }
  if (a.kind === 'find') {
    const r = sidx.search(a.q, 6);
    if (!r.length) return 'Nothing found for “' + a.q + '”. ' + (sidx.info().files ? '' : 'The search memory is still being built; try again in a few minutes.');
    return 'Found:\n' + r.map((x, i) => (i + 1) + '. ' + x.name + (x.path ? ' — ' + x.path : x.from ? ' (' + x.kind + ' from ' + x.from + ')' : '')).join('\n') + '\nOpen Search on the home page to open one.';
  }
  const c = control.commandFor(a);
  if (!c) return 'I cannot do that.';
  if (process.platform !== 'win32') return 'That works on Windows only.';
  const r = await run(c[0], c[1]);
  return r.e ? 'Windows did not accept that.' : a.kind === 'shutdown' || a.kind === 'restart' ? 'Done. It happens in 30 seconds. Say “cancel the shutdown” to stop it.' : 'Done.';
}
// ---- Practical powers: plain sentences -> a plan from the AI -> fixed, checked powers (see pcpowers.js) ----
let powers = null; let localInput = null; let pendingPlan = null;
function startMenuDirs() { return [path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs')]; }
function findShortcut(name) {
  const want = name.toLowerCase(); let best = null;
  const walk = (dir, depth) => {
    let items; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const it of items) {
      if (it.isDirectory() && depth < 3) walk(path.join(dir, it.name), depth + 1);
      else if (/\.lnk$/i.test(it.name)) {
        const n = it.name.replace(/\.lnk$/i, '').toLowerCase();
        if (/uninstall|readme|help/.test(n) && !/uninstall|readme|help/.test(want)) continue;
        const score = n === want ? 3 : n.startsWith(want) ? 2 : n.includes(want) ? 1 : 0;
        if (score && (!best || score > best.score || (score === best.score && n.length < best.len))) best = { p: path.join(dir, it.name), score, len: n.length };
      }
    }
  };
  for (const d of startMenuDirs()) walk(d, 0);
  return best ? best.p : null;
}
async function systemInfo() {
  const lines = [];
  const b = await battery.read().catch(() => ({ bat: -1 }));
  lines.push(b.bat >= 0 ? 'Battery: ' + b.bat + '%' + (b.chg ? ' (charging)' : '') : 'Battery: none (a desktop PC)');
  const gb = diskFreeGb(); if (typeof gb === 'number') lines.push('Free space: ' + gb + ' GB');
  lines.push('Memory: ' + Math.round((os.totalmem() - os.freemem()) / 1073741824 * 10) / 10 + ' GB used of ' + Math.round(os.totalmem() / 1073741824 * 10) / 10 + ' GB');
  lines.push('On for: ' + (os.uptime() >= 86400 ? Math.floor(os.uptime() / 86400) + ' days ' : '') + Math.floor((os.uptime() % 86400) / 3600) + ' hours');
  if (process.platform === 'win32') { const r = await run('netsh', ['wlan', 'show', 'interfaces']); const m = /^\s*SSID\s*:\s*(.+)$/m.exec(r.out); lines.push(m ? 'Wi-Fi: ' + m[1].trim() : 'Wi-Fi: not connected'); }
  return lines.join('\n');
}
async function takeScreenshot() {
  const d = screen.getPrimaryDisplay(); const w = Math.round(d.size.width * d.scaleFactor); const h = Math.round(d.size.height * d.scaleFactor);
  const { desktopCapturer } = require('electron');
  const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: w, height: h } });
  const img = srcs[0] && srcs[0].thumbnail; if (!img || img.isEmpty()) return null;
  const dir = path.join(app.getPath('pictures'), 'Diablo screenshots'); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'Screenshot ' + new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19) + '.png');
  fs.writeFileSync(f, img.toPNG()); return f;
}
/** The folders a paired phone may look in: the ones chosen (or the receive folder), plus Night shift's checked copies. */
const sharedRoots = () => [...((config.data.roots || []).length ? config.data.roots : [config.receiveDir]), path.join(config.receiveDir, 'Night shift')];

// ---- Shared quiet time and the shared clipboard ----
let quietNow = false;
function setQuiet(on) {
  quietNow = !!on;
  if (process.platform !== 'win32') return Promise.resolve();
  return run('powershell.exe', audio.ARGS(!!on)).catch((e) => logError('quiet', e));
}
async function quietAll(on) {
  await setQuiet(on);
  let n = 0;
  for (const pid of config.peerIds()) { try { const r = await phones.sendText(pid, on ? 'on' : 'off', on ? 'Quiet' : 'Wake', 'quiet'); if (r && r.ok) n++; } catch (e) { /* others still get it */ } }
  return n;
}
const clipWatch = createClipWatch({
  read: () => clipboard.readText(),
  onLocalCopy: (t) => {
    if (!config.data.clipShare) return;
    for (const pid of config.peerIds()) { const st = presence ? presence.status(pid) : {}; if (st.online === false) continue; phones.sendText(pid, t, t.slice(0, 40), 'clip').catch(() => {}); }
  },
});
let nightShiftObj = null;
function nightShift() {
  if (nightShiftObj) return nightShiftObj;
  nightShiftObj = createNightShift({
    file: path.join(app.getPath('userData'), 'nightshift.json'),
    phones: { list: (pid, p) => phones.list(pid, p), fetchFile: (pid, r, d, cb) => phones.fetchFile(pid, r, d, cb) },
    peers: () => config.peerIds().map((pid) => ({ pid, name: config.peerName(pid), kind: config.peerKind(pid) })),
    status: (pid) => (presence ? presence.status(pid) : {}),
    destRoot: () => config.receiveDir,
    freeBytes: () => { try { const st = fs.statfsSync(config.receiveDir); return st.bavail * st.bsize; } catch (e) { return -1; } },
    minBat: 30,
  });
  return nightShiftObj;
}
function getPowers() {
  if (powers) return powers;
  const jf = path.join(app.getPath('userData'), 'pc-actions.json');
  powers = createPowers({
    home: app.getPath('home'),
    dirs: { downloads: app.getPath('downloads'), documents: app.getPath('documents'), desktop: app.getPath('desktop'), pictures: app.getPath('pictures'), videos: app.getPath('videos'), music: app.getPath('music') },
    run, shellOpen, showInFolder: (p) => shell.showItemInFolder(p), openExternal: (u) => shell.openExternal(u),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    hideWindow: () => { try { if (win && !win.isDestroyed()) win.minimize(); } catch (e) { /* ignore */ } },
    keys: (k) => { if (!localInput) localInput = makeRemote(false); localInput.input({ k: 'key', key: k }); },
    typeText: (t) => { if (!localInput) localInput = makeRemote(false); localInput.input({ k: 'text', text: t }); },
    findShortcut, search: (q, l) => sidx.search(q, l), indexReady: () => sidx.info().files > 0, systemInfo, screenshot: takeScreenshot,
    clipboardRead: () => clipboard.readText(), clipboardWrite: (t) => clipboard.writeText(t),
    readText: (p) => doctext.readText(p),
    summarize: async (text, name) => { const r = await askBest(config.getAi(), [{ role: 'user', content: 'Summarise this file (' + name + ') in plain words, in 6 short bullet points at most. Say what it is and the main things the reader must know.\n\n' + text }]); return r.ok ? r.text : ''; },
    phonesApi: {
      list: () => config.peerIds().map((pid) => ({ pid, name: config.peerName(pid), kind: config.peerKind(pid), online: presence ? presence.status(pid).online : null, bat: presence ? presence.status(pid).bat : undefined, chg: presence ? !!presence.status(pid).chg : false })),
      ring: (pid) => phones.ring(pid),
      send: (pid, files) => sendMany(pid, files),
      quiet: (on) => quietAll(on),
    },
    trash: (p) => shell.trashItem(p),
    caseless: process.platform === 'win32',
    journal: { read: () => { try { return JSON.parse(fs.readFileSync(jf, 'utf8')); } catch (e) { return []; } }, write: (l) => { try { fs.writeFileSync(jf, JSON.stringify(l)); } catch (e) { logError('journal', e); } } },
  });
  const exec0 = powers.execute.bind(powers);
  powers.execute = async (...a) => { const r = await exec0(...a); try { logEvent('Ran on this PC: ' + String(r && r.text || 'done').replace(/\s+/g, ' ').slice(0, 200)); } catch (e) { /* ignore */ } return r; };
  return powers;
}
const YES = /^(yes|yes please|confirm|do it|go ahead|ok|okay|sure)$/; const NO = /^(no|cancel|stop|never mind|don't|do not)$/;
/** Plain commands are handled here, on this PC. Everything else goes to the AI. */
async function pcCommand(text) {
  const t = String(text || '').trim().toLowerCase().replace(/[.!?]+$/, '');
  const P = getPowers();
  if (pendingPlan && Date.now() < pendingPlan.until && YES.test(t)) { const p = pendingPlan; pendingPlan = null; return { ok: true, text: (await P.execute(p.steps)).text, provider: 'This PC' }; }
  if (pendingPlan && NO.test(t)) { pendingPlan = null; return { ok: true, text: 'Okay, I will not do that.', provider: 'This PC' }; }
  if (pendingRisk && Date.now() < pendingRisk.until && YES.test(t)) { const a = pendingRisk.a; pendingRisk = null; return { ok: true, text: await runAction(a), provider: 'This PC' }; }
  if (pendingRisk && NO.test(t)) { pendingRisk = null; return { ok: true, text: 'Okay, I will not do that.', provider: 'This PC' }; }
  if (P.isHelp(text)) return { ok: true, text: P.capabilities(), provider: 'This PC' };
  if (P.isUndo(text)) return { ok: true, ...P.undoLast(), provider: 'This PC' };
  if (P.isLog(text)) return { ok: true, ...P.history(), provider: 'This PC' };
  { const D = require('./daily'); const ia = D.isIssuesAsk(text); if (ia) { const r = issuesFor(ia.daysAgo, true); return { ok: true, text: r.text + (r.file ? '\n\nSaved as ' + r.file : ''), provider: 'This PC' }; } if (D.isDailyAsk(text)) { const r = D.summaryFor(actlog(), Date.now()); return { ok: true, text: r.lines.join('\n'), provider: 'This PC' }; } }
  { const L = require('./activitylog'); const c = L.parseClear(text);
    if (c) { const sure = c.keep > 0 || (await dialog.showMessageBox(win, { type: 'warning', buttons: ['Keep it', 'Clear all activity'], defaultId: 0, cancelId: 0, message: 'Clear all activity?', detail: 'Every entry will be removed. This cannot be undone.' })).response === 1;
      if (!sure) return { ok: true, text: 'Okay, I left the activity log as it is.', provider: 'This PC' };
      const n = actlog().clear(c.keep); actAlert = null; actInfoCache.at = 0; activity.length = 0; logEvent('Cleared ' + L.words(c.keep) + ' from the activity log (' + n + ' entr' + (n === 1 ? 'y' : 'ies') + ')');
      return { ok: true, text: n ? 'Done. I cleared ' + n + ' old entr' + (n === 1 ? 'y' : 'ies') + (c.keep ? ' and kept the last ' + (c.keep === 1 ? 'day' : c.keep + ' days') : '') + '.' : 'There was nothing older to clear.', provider: 'This PC' }; }
    const sh = L.parseShow(text);
    if (sh) { const r = actlog().since(sh.days, 40); const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      return { ok: true, text: r.total ? 'Activity (' + r.total + (r.total > r.list.length ? ', newest ' + r.list.length : '') + '):\n' + r.list.map((e) => when(e.at) + '  ' + (e.ok === false ? '✗ ' : '') + e.summary).join('\n') : 'Nothing logged in that time.', provider: 'This PC' }; } }
  const a = control.parse(text); if (!a) return null;
  if (a.risky) { pendingRisk = { a, until: Date.now() + 60000 }; return { ok: true, text: a.label + '? Say “yes” to confirm, or “no”.', provider: 'This PC' }; }
  { const said = await runAction(a); logEvent(a.label ? a.label : 'Did something on this PC'); return { ok: true, text: said, provider: 'This PC' }; }
}
/** Sentences that are not simple commands: the AI picks powers (or just answers), Diablo checks and runs them. */
async function smartChat(list) {
  const P = getPowers();
  const r = await askBest(config.getAi(), list, fetch, P.toolPrompt(require('./about').aboutText(config.peerIds().some((pid) => config.peerKind(pid) !== 'pc'))));
  if (!r.ok) return r;
  const plan = P.parsePlan(r.text);
  if (!plan.steps.length) return { ok: true, text: plan.reply || r.text, provider: r.provider };
  const lead = plan.reply ? plan.reply + '\n' : '';
  if (P.needsOk(plan.steps)) { pendingPlan = { steps: plan.steps, until: Date.now() + 90000 }; return { ok: true, text: lead + 'I will:\n' + P.describe(plan.steps) + '\nSay “yes” to go ahead, or “no”.', provider: r.provider }; }
  return { ok: true, text: lead + (await P.execute(plan.steps)).text, provider: r.provider + ' + this PC' };
}
async function protectionCheck() {
  if (process.platform !== 'win32') return pcsec.summarize(null);
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', pcsec.SCRIPT]);
  let j = null; try { j = JSON.parse(r.out.trim()); } catch (e) { /* no answer */ }
  return pcsec.summarize(j);
}
function diskFreeGb() { try { const s = fs.statfsSync(app.getPath('home')); return Math.round((s.bavail * s.bsize) / 1073741824 * 10) / 10; } catch (e) { return undefined; } }
// Night shift runs from midnight to 5 AM, at least three passes: one in each of the slots 0-2 AM, 2-4 AM and 4-5 AM.
// A pass that could not finish (phone away, PC disk full) is tried again at the next 15-minute check in the same slot.
let nsBlocker = null;
function nsAwake(on) {
  try {
    if (on && nsBlocker === null) nsBlocker = powerSaveBlocker.start('prevent-app-suspension');
    else if (!on && nsBlocker !== null) { powerSaveBlocker.stop(nsBlocker); nsBlocker = null; }
  } catch (e) { /* ignore */ }
}
async function nightShiftTick(force) {
  if (config.data.nightShiftOff && !force) { nsAwake(false); return null; }
  const now = new Date(); const h = now.getHours(); const today = now.toDateString();
  const inWindow = h >= 0 && h < 5;
  // Keep the PC awake from 11 PM so it does not go to sleep before the work starts.
  nsAwake(h >= 23 || inWindow);
  if (!force && !inWindow) return null;
  const slot = h < 2 ? 0 : h < 4 ? 1 : 2;
  const done = (config.data.nsDone && config.data.nsDone.day === today) ? config.data.nsDone.slots : [];
  if (!force && done.includes(slot)) return null;
  let r;
  try { r = await nightShift().run({ force: !!force }); } catch (e) { logError('night shift', e); logEvent('Night shift failed: ' + String(e && e.message || e).slice(0, 150), false); return null; }
  if (!r || r.busy) return r;
  const waiting = r.phones.some((p) => !['done', 'nothing new'].includes(p.state));
  if (!force && (!waiting || h === 4)) config.set('nsDone', { day: today, slots: [...done, slot] });
  const lines = nightShift().summary(r);
  const key = today + ':' + slot;
  const firstOfSlot = config.data.nsLogged !== key;
  if (r.copied || r.failed || force || firstOfSlot) {
    config.set('nsLogged', key);
    try { logEvent(lines[0] || 'Night shift ran', !(r.failed > 0), {}); for (const l of lines.slice(1, 8)) logEvent(l, !/could not|paused|nothing is shared|nearly full/.test(l)); } catch (e) { /* logging never breaks it */ }
  }
  if (r.copied || force || r.diskFull) {
    const rep = config.data.report || { at: Date.now(), lines: [] };
    config.set('report', { at: Date.now(), lines: [...lines, ...rep.lines.filter((l) => !/^Night shift|videos? on the phone|safely on the PC/.test(l))] });
    notify('Night shift', r.diskFull ? 'The PC disk is nearly full, so Night shift paused. Free some space and it will carry on.' : lines[0]);
    if (win && !win.isDestroyed()) win.webContents.send('recent');
  }
  return r;
}

let tidyAsking = false;
async function backupTidyAsk() {
  const bp = require('./backup-prune');
  if (tidyAsking || !config || !bp.due(Date.now(), config.data.tidyAsked || 0)) return;
  const s = bp.survey({ root: config.receiveDir });
  if (!s.old.length) return;
  tidyAsking = true;
  try {
    const mb = Math.max(1, Math.round(s.bytes / 1048576));
    const r = await dialog.showMessageBox({ type: 'question', buttons: ['Not now', 'Yes, keep the latest 3'], defaultId: 0, cancelId: 0, title: 'Diablo', message: 'Tidy old Diablo backups?', detail: 'Diablo has ' + s.all + ' locked backups on this PC. Keep the latest ' + bp.KEEP + ' and move the other ' + s.old.length + ' (about ' + mb + ' MB) to the Recycle Bin? You can still restore them from there.' });
    config.set('tidyAsked', Date.now());
    if (r.response !== 1) { logEvent('Asked to tidy old backups; you chose Not now'); return; }
    const done = await bp.prune({ root: config.receiveDir, trash: (p) => shell.trashItem(p) });
    logEvent('Moved ' + done.removed + ' old locked backup' + (done.removed === 1 ? '' : 's') + ' to the Recycle Bin, keeping the latest ' + bp.KEEP);
  } finally { tidyAsking = false; }
}

async function nightly(force) {
  if (!force && !jobs.due(Date.now(), config.data.lastNight || 0, 2)) return;
  config.set('lastNight', Date.now());
  let moved = 0;
  if (config.data.tidyOn) { try { moved = jobs.tidy(app.getPath('downloads'), 14).length; } catch (e) { logError('tidy', e); } }
  try { await sidx.build(); } catch (e) { logError('index', e); }
  // Old backup copies are never removed automatically; only you delete data.
  const away = config.peerIds().filter((pid) => Date.now() - (contact[pid] || 0) > 3 * 86400000 && contact[pid]).map((pid) => config.peerName(pid));
  const u = upd ? upd.get() : {};
  const lines = jobs.report({ received: receivedSince, indexFiles: sidx.info().files, indexDocs: sidx.info().docs, moved, freeGb: diskFreeGb(), update: u.state === 'ready' ? u.version : '', phonesAway: away });
  receivedSince = 0;
  config.set('report', { at: Date.now(), lines });
  if (!config.data.reportOff) notify('Diablo morning report', lines[0]);
  if (win && !win.isDestroyed()) win.webContents.send('recent');
}

// ---- Phone files: pictures, folders, "open with your own app" ----
const THUMB_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic', '.heif', '.mp4', '.mkv', '.mov', '.avi', '.webm', '.3gp', '.m4v']);
function thumbFile(pid, remote) { return path.join(app.getPath('userData'), 'thumbs', require('crypto').createHash('sha1').update(pid + '|' + remote).digest('hex') + '.jpg'); }
async function getThumb(pid, remote, size) {
  if (!THUMB_EXT.has(path.extname(String(remote)).toLowerCase())) return null;
  const key = pid + '|' + remote + '|' + size;
  if (thumbMem.has(key)) return thumbMem.get(key);
  const f = thumbFile(pid, remote);
  try { const st = fs.statSync(f); if (Date.now() - st.mtimeMs < 7 * 86400000) { const u = 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64'); thumbMem.set(key, u); return u; } } catch (e) { /* not cached */ }
  if (thumbBusy >= 3) await new Promise((r) => thumbWait.push(r));
  thumbBusy++;
  try {
    const r = await phones.thumb(pid, remote, 192);
    if (!r.ok || !r.data || !r.data.length) return null;
    try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, r.data); } catch (e) { /* cache is optional */ }
    const u = 'data:image/jpeg;base64,' + r.data.toString('base64');
    if (thumbMem.size > 400) thumbMem.delete(thumbMem.keys().next().value);
    thumbMem.set(key, u); return u;
  } finally { thumbBusy--; const n = thumbWait.shift(); if (n) n(); }
}
function openTempDir() { return path.join(os.tmpdir(), 'Diablo-open'); }
function cleanTemp() { try { const d = openTempDir(); const old = Date.now() - 24 * 3600 * 1000; for (const n of fs.readdirSync(d)) { const p = path.join(d, n); try { if (fs.statSync(p).mtimeMs < old) fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* in use */ } } } catch (e) { /* none yet */ } }
const PLAYERS = () => [process.env['ProgramFiles'] + '\\VideoLAN\\VLC\\vlc.exe', process.env['ProgramFiles(x86)'] + '\\VideoLAN\\VLC\\vlc.exe'];
/** Opens a file that lives on a phone with the program the PC already uses for that kind of file. */
async function openRemote(pid, remote, name, size) {
  const nm = safe(name);
  if (isMedia(nm)) {
    const url = await streamer.add({ pid, remote, name: nm, size: Number(size) || 0 });
    const vlc = PLAYERS().find((x) => { try { return fs.existsSync(x); } catch (e) { return false; } });
    if (vlc) { require('child_process').spawn(vlc, [url], { detached: true, stdio: 'ignore' }).unref(); return { ok: true, how: 'VLC' }; }
    const dir = openTempDir(); fs.mkdirSync(dir, { recursive: true });
    const list = path.join(dir, nm.replace(/\.[^.]*$/, '') + '.m3u'); fs.writeFileSync(list, '#EXTM3U\n' + url + '\n');
    const err = await shell.openPath(list);
    if (err) { await shell.openExternal(url); return { ok: true, how: 'your browser' }; }
    return { ok: true, how: 'your default player' };
  }
  if (Number(size) > 150 * 1048576) return { ok: false, error: 'This file is large. Use Save a copy, then open it from there.' };
  const dest = path.join(openTempDir(), require('crypto').createHash('sha1').update(pid + remote).digest('hex').slice(0, 10), nm);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  busy = { state: 'receiving', name: nm, size: Number(size) || 0, done: 0 }; push();
  const r = await phones.fetchFile(pid, remote, dest, (n) => { busy = { ...busy, done: (busy.done || 0) + n }; push(); });
  busy = { state: 'idle' }; push();
  if (!r.ok) return r;
  const err = await shell.openPath(dest);
  return err ? { ok: false, error: 'Windows could not open it: ' + err } : { ok: true, how: 'your default app' };
}

/** The mouse/keyboard/screen helper for phones (see remote.js). */
function makeRemote(withBanner = true) {
  return createRemote({
    spawnHelper: (script) => {
      const file = path.join(app.getPath('userData'), 'remote-helper.ps1');
      fs.writeFileSync(file, script, 'utf8');
      const cp = require('child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
      cp.on('error', (e) => logError('remote helper', e));
      return cp;
    },
    capture: async (wide) => {
      const { desktopCapturer } = require('electron');
      const d = screen.getPrimaryDisplay();
      const ratio = d.size.height / d.size.width;
      let w = wide;
      for (let q = 55; ; q -= 12) {
        const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: w, height: Math.round(w * ratio) } });
        const img = srcs[0] && srcs[0].thumbnail;
        if (!img || img.isEmpty()) return null;
        const jpeg = img.toJPEG(Math.max(20, q));
        // One answer must fit one encrypted frame (about 64 KB), and pictures travel as text (a third bigger).
        if (jpeg.length <= 44000 || (q <= 20 && w <= 320)) return { jpeg, w: img.getSize().width, h: img.getSize().height };
        if (q <= 20) w = Math.round(w * 0.8);
      }
    },
    onActive: (on) => {
      if (!withBanner) return;
      try {
        const alive = (w) => w && !w.isDestroyed();
        if (on) {
          const b = screen.getPrimaryDisplay().bounds;
          const mk = (o) => { const w = new BrowserWindow({ frame: false, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, show: false, transparent: true, hasShadow: false, webPreferences: { sandbox: true }, ...o }); w.setAlwaysOnTop(true, 'screen-saver'); w.setIgnoreMouseEvents(true); return w; };
          // A thin red line along the top edge stays while a phone is in control.
          if (!alive(banner)) {
            banner = mk({ width: b.width, height: 3, x: b.x, y: b.y });
            banner.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body style="margin:0;background:#A31621;height:100vh"></body>'));
            banner.once('ready-to-show', () => { if (alive(banner)) banner.showInactive(); });
          }
          // A small note appears for a few seconds each time, then fades away.
          if (alive(bannerNote)) bannerNote.destroy();
          bannerNote = mk({ width: 250, height: 30, x: b.x + b.width - 266, y: b.y + 10 });
          bannerNote.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body style="margin:0;font:12px Segoe UI;background:#A31621;color:#fff;border-radius:15px;display:flex;align-items:center;justify-content:center;height:100vh;animation:o 4s forwards">A phone is using this PC · Ctrl+Alt+Q stops<style>@keyframes o{0%,75%{opacity:1}100%{opacity:0}}</style></body>'));
          bannerNote.once('ready-to-show', () => { if (alive(bannerNote)) bannerNote.showInactive(); });
          clearTimeout(bannerTimer);
          bannerTimer = setTimeout(() => { if (alive(bannerNote)) bannerNote.destroy(); bannerNote = null; }, 4200);
          // Backup in case Windows keeps its arrow hidden: a small click-through ring follows the cursor while it moves.
          if (!ringTimer) {
            let last = ''; let idleSince = Date.now();
            ringTimer = setInterval(() => {
              try {
                const p = screen.getCursorScreenPoint(); const key = p.x + ',' + p.y;
                if (key !== last) { last = key; idleSince = Date.now(); }
                if (Date.now() - idleSince > 2500) { if (alive(ring)) ring.hide(); return; }
                if (!alive(ring)) {
                  ring = mk({ width: 44, height: 44, x: p.x - 22, y: p.y - 22 });
                  ring.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body style="margin:0;background:transparent"><div style="box-sizing:border-box;width:44px;height:44px;border:3px solid #A31621;border-radius:50%"></div></body>'));
                  ring.once('ready-to-show', () => { if (alive(ring)) ring.showInactive(); });
                } else { ring.setPosition(p.x - 22, p.y - 22); if (!ring.isVisible()) ring.showInactive(); }
              } catch (e) { /* the ring is only a help */ }
            }, 90);
            if (ringTimer.unref) ringTimer.unref();
          }
          setTip('Diablo: a phone is using this PC (Ctrl+Alt+Q stops it)');
        } else {
          clearTimeout(bannerTimer);
          if (alive(banner)) banner.destroy(); banner = null;
          if (alive(bannerNote)) bannerNote.destroy(); bannerNote = null;
          clearInterval(ringTimer); ringTimer = null; if (alive(ring)) ring.destroy(); ring = null;
          setTip('Diablo');
        }
      } catch (e) { logError('remote banner', e); }
    },
  });
}

function ipc() {
  ipcMain.handle('thumb', async (e, pid, remote) => { try { return await getThumb(String(pid), String(remote), 192); } catch (err) { return null; } });
  ipcMain.handle('openRemote', (e, pid, remote, name, size) => openRemote(String(pid), String(remote), String(name), size).catch((err) => ({ ok: false, error: err.message || 'Could not open it.' })));
  ipcMain.handle('downloadFolder', async (e, pid, remote, name) => {
    if (folderJob) return { ok: false, error: 'A folder is already being downloaded.' };
    const who = 'From ' + safe(config.peerName(String(pid)) || 'phone'); const job = { cancel: false }; folderJob = job;
    const send = (x) => { if (win && !win.isDestroyed()) win.webContents.send('folderProgress', x); };
    try {
      const r = await downloadFolder({ api: { list: (p) => phones.list(String(pid), p), fetch: (p, d, cb) => phones.fetchFile(String(pid), p, d, cb) }, remote: String(remote), name: String(name), destRoot: path.join(config.receiveDir, who), onProgress: (x) => { send(x); if (x.phase === 'files') { busy = { state: 'receiving', name: x.name, size: x.totalBytes, done: x.bytes }; push(); } }, cancelled: () => job.cancel });
      addActivity({ dir: 'in', name: String(name) + ' (folder, ' + (r.files + r.skipped) + ' files)', size: r.bytes || 0, from: config.peerName(String(pid)), ok: !!r.ok, error: r.ok ? '' : (r.cancelled ? 'Cancelled' : r.error || (r.failed + ' files failed')), path: r.dest || '', speed: 0 });
      return r;
    } finally { folderJob = null; busy = { state: 'idle' }; push(); }
  });
  ipcMain.handle('cancelFolder', () => { if (folderJob) folderJob.cancel = true; return true; });
  ipcMain.handle('presenceNow', async () => { if (presence) await presence.tick(); return presence ? presence.all() : []; });
  ipcMain.handle('searchFiles', (e, q) => ({ ok: true, results: sidx.search(String(q || ''), 40), info: sidx.info() }));
  ipcMain.handle('reindex', async () => { const r = await sidx.build(); return { ...r, state: state() }; });
  ipcMain.handle('openPath', async (e, p) => { const q = String(p || ''); if (!path.isAbsolute(q)) return false; return shellOpen(q); });
  ipcMain.handle('protection', () => protectionCheck());
  const chatStore = () => (chats || (chats = createChats(path.join(app.getPath('userData'), 'chats.json'))));
  ipcMain.handle('chatsLoad', () => chatStore().load());
  ipcMain.handle('chatsSave', (e, msgs) => chatStore().save(msgs));
  ipcMain.handle('chatsNew', () => chatStore().fresh());
  ipcMain.handle('chatsOpen', (e, id) => chatStore().open(String(id)));
  ipcMain.handle('chatsDelete', (e, id) => chatStore().remove(String(id)));
  ipcMain.handle('setRemoteOn', (e, on) => { config.set('remoteOn', !!on); if (!on && remote) remote.stop(); return state(); });
  ipcMain.handle('setPhoneCmds', (e, on) => { config.set('phoneCmds', !!on); return state(); });
  ipcMain.handle('phoneGuard', async (e, pid) => { const r = await phones.snap(String(pid)); return r && r.ok ? { ok: true, guard: r.guard || null, off: !!r.off, name: config.peerName(String(pid)) } : { ok: false, error: (r && r.error) || 'Could not reach the phone.' }; });
  ipcMain.handle('engineOverview', async () => engine().overview());
  ipcMain.handle('engineInstall', async () => { engine().installEngine().then((r) => { if (!r.ok) logError('engine install', new Error(r.error)); }).catch((e) => logError('engine install', e)); return { ok: true }; });
  ipcMain.handle('engineGetModel', async (e, id) => { engine().getModel(String(id)).then((r) => { if (!r.ok && !r.cancelled) logError('model download', new Error(r.error)); }).catch((x) => logError('model download', x)); return { ok: true }; });
  ipcMain.handle('engineCancel', () => engine().cancel());
  ipcMain.handle('engineRemoveModel', async (e, id) => engine().removeModel(String(id)));
  ipcMain.handle('setNightShift', (e, on) => { config.set('nightShiftOff', !on); return state(); });
  ipcMain.handle('runNightShift', async () => { const r = await nightShiftTick(true); return { ok: true, lines: r ? nightShift().summary(r) : ['Night shift is already running.'] }; });
  ipcMain.handle('setNick', (e, pid, nick) => { config.setNick(String(pid), nick); return state(); });
  ipcMain.handle('setMyName', (e, n) => { const v = String(n || '').trim().slice(0, 40); config.set('name', v || os.hostname()); return state(); });
  ipcMain.handle('quietAll', async (e, on) => { const n = await quietAll(!!on); return { ok: true, devices: n }; });
  ipcMain.handle('clipList', () => clipWatch.list());
  ipcMain.handle('clipCopy', (e, i) => { const x = clipWatch.list()[Number(i)]; if (!x) return false; clipboard.writeText(x.text); clipWatch.received(x.text, x.from); return true; });
  ipcMain.handle('setClipShare', (e, on) => { config.set('clipShare', !!on); return state(); });
  ipcMain.handle('setTidy', (e, on) => { config.set('tidyOn', !!on); return state(); });
  ipcMain.handle('dailySeen', () => { config.set('dailySeen', require('./daily').ymd(new Date())); logEvent('Daily summary read'); return state(); });
  ipcMain.handle('builderView', () => builderView());
  ipcMain.handle('builderModel', async (e, m) => { await pcBuilder().setModel(String(m || '').slice(0, 100)); return builderView(); });
  ipcMain.handle('builderDisconnect', async () => { await pcBuilder().disconnect(); return builderView(); });
  ipcMain.handle('builderNew', (e, title, request) => builderRun((b) => b.buildNewApp(String(title || '').slice(0, 60), String(request || '').slice(0, 4000), builderStatus)));
  ipcMain.handle('builderChange', (e, id, request) => builderRun(async (b) => { const p = (await b.load()).projects.find((x) => x.id === String(id)); return p && p.kind === 'app' ? b.changeApp(p, String(request || '').slice(0, 4000), builderStatus) : { ok: false, error: 'Could not find that app.' }; }));
  ipcMain.handle('builderSelf', (e, title, request) => builderRun((b) => b.buildSelfChange(String(title || '').slice(0, 60), String(request || '').slice(0, 4000), builderStatus)));
  ipcMain.handle('builderAdvance', (e, id) => builderRun(async (b) => { const p = (await b.load()).projects.find((x) => x.id === String(id)); if (p) await b.advance(p, builderStatus); return { ok: true }; }));
  ipcMain.handle('builderAdvanceAll', () => builderRun(async (b) => { for (const p of (await b.load()).projects) { if (p.state === 'checking' || (p.state === 'passed' && p.merging)) await b.advance(p, builderStatus); } return { ok: true }; }));
  ipcMain.handle('builderStop', (e, id) => builderRun(async (b) => { const p = (await b.load()).projects.find((x) => x.id === String(id)); if (p) await b.stopProject(p); return { ok: true }; }));
  ipcMain.handle('builderMerge', async (e, id) => {
    const p = (await pcBuilder().load()).projects.find((x) => x.id === String(id));
    if (!p || p.kind !== 'self') return builderView();
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Not now', 'Yes, put it into Diablo'], defaultId: 0, cancelId: 0, message: 'Put "' + p.title + '" into Diablo?', detail: 'The change passed its checks. Diablo adds a new version number and a new app build follows.' });
    if (r.response !== 1) return builderView();
    return builderRun(async (b) => { await b.startMerge(p); const q = (await b.load()).projects.find((x) => x.id === p.id); if (q) await b.advance(q, builderStatus); return { ok: true }; });
  });
  ipcMain.handle('builderPublish', async (e, id) => {
    const p = (await pcBuilder().load()).projects.find((x) => x.id === String(id));
    if (!p || p.kind !== 'app') return builderView();
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Keep it private', 'Make it public'], defaultId: 0, cancelId: 0, message: 'Give "' + p.title + '" a web address?', detail: 'This makes its GitHub repository public, so anyone can see the files.' });
    if (r.response !== 1) return builderView();
    return builderRun(async (b) => { await b.publishWeb(p); return { ok: true }; });
  });
  ipcMain.handle('setReport', (e, on) => { config.set('reportOff', !on); return state(); });
  ipcMain.handle('runNight', async () => { await nightly(true); return state(); });
  ipcMain.handle('meterGet', () => { const m = meter(); return { s: m.summary(), speed: m.speed(), icon: m.iconOn() }; });
  ipcMain.handle('meterIcon', (e, on) => { meter().setIcon(!!on); drawSpeedIcon(); return !!on; });
  ipcMain.handle('meterPlan', (e, p) => { meter().setPlan(p); return meter().summary(); });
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
  ipcMain.handle('pair', async (e, code, addr) => {
    let r; try { r = await phones.pair(String(code), String(addr || '')); } catch (err) { logError('pair', err); r = { ok: false, error: 'Pairing failed: ' + (err && err.message || err) }; }
    logEvent(r && r.ok ? 'Paired with a phone' : 'Could not pair with a phone' + (r && r.error ? ': ' + r.error : ''), !!(r && r.ok));
    return { ...r, state: state() };
  });
  ipcMain.handle('diagnose', async (e, addr) => {
    const steps = []; const add = (label, ok, detail, fix) => steps.push({ label, ok, detail, fix: fix || '' });
    add('Diablo on this PC', true, 'Version ' + app.getVersion());
    firewall = await firewallOk();
    add('Windows firewall allows Diablo', firewall, firewall ? 'Allowed' : 'Blocked or not set up', firewall ? '' : 'Press "Allow Diablo through the firewall" below and answer Yes.');
    const nets = localInfo();
    add('This PC is on a network', nets.length > 0, nets.map((n) => n.ip).join(', ') || 'No network found', nets.length ? '' : 'Connect this PC to the same Wi-Fi as the phone.');
    const found = await discover(2000);
    add('The phone answers the search', found.length > 0, found.length ? found.map((d) => d.host + (d.pairing ? ' (showing a code)' : '')).join(', ') : 'Nobody answered', found.length ? '' : 'Open Diablo on the phone and keep it on screen. If the firewall row is red above, fix that first.');
    const ip = phones.parseAddress(addr) || (found[0] && found[0].host) || '';
    if (ip) { const ok = await canConnect(ip, 8765, 2500); add('Reaching the phone at ' + ip, ok, ok ? 'Connected' : 'No connection', ok ? '' : 'The phone may be on a different Wi-Fi, or Diablo is closed on it, or the router blocks devices from talking to each other (guest network).'); }
    else add('Reaching the phone', false, 'No address to try', 'Type the phone address (shown on Add a PC) in the box and run the check again.');
    { const u = upd ? upd.get() : { state: 'idle' }; add('Updates', u.state !== 'error' && u.state !== 'failed', ({ idle: 'Not checked yet', checking: 'Checking', current: 'Newest version', downloading: 'Downloading ' + u.version, ready: 'Ready: ' + u.version, failed: 'Version ' + u.version + ' exists but could not install: ' + u.error, error: u.error })[u.state] || u.state, u.state === 'failed' || u.state === 'error' ? 'Use Download the new installer in the Updates row.' : ''); }
    add('Pairing code window on this PC', true, pairingActive() ? 'Open' : 'Not needed unless you show a QR code');
    try { fs.appendFileSync(path.join(app.getPath('userData'), 'diablo-pc.log'), new Date().toISOString() + ' check: ' + JSON.stringify(steps) + '\n'); } catch (x) { /* ignore */ }
    return steps;
  });
  ipcMain.handle('removePhone', (e, pid) => { logEvent('Removed ' + config.peerName(String(pid))); config.removePeer(String(pid)); return state(); });
  ipcMain.handle('activityClear', async (e, keep) => {
    const k = Math.max(0, Math.min(365, Number(keep) || 0)); const L = require('./activitylog');
    if (k === 0) { const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Keep it', 'Clear all activity'], defaultId: 0, cancelId: 0, message: 'Clear all activity?', detail: 'Every entry will be removed. This cannot be undone.' }); if (r.response !== 1) return state(); }
    const n = actlog().clear(k); actAlert = null; actInfoCache.at = 0; activity.length = 0;
    logEvent('Cleared ' + L.words(k) + ' from the activity log (' + n + ' entr' + (n === 1 ? 'y' : 'ies') + ')');
    return state();
  });
  ipcMain.handle('check', (e, pid) => phones.hello(String(pid)));
  ipcMain.handle('sendClipboard', async (e, pid) => { const t = clipboard.readText(); if (!t) return { ok: false, error: 'The clipboard is empty. Copy some text first.' }; return phones.sendText(String(pid), t, t.slice(0, 40), config.peerKind(String(pid)) === 'pc' ? 'clip' : 'text'); });
  ipcMain.handle('allowFirewall', async () => { const ok = await allowFirewall(); return { ok, state: state() }; });
  ipcMain.handle('speedTest', async (e, pid) => { const r = await phones.speedTest(String(pid)); if (!r.ok) return r; const wifi = await wifiInfo(); return { ...r, wifi, advice: speedAdvice(r, wifi) }; });
  ipcMain.handle('checkUpdate', () => { if (upd) upd.check({ install: true }); return state(); });
  ipcMain.handle('openInstaller', () => { shell.openExternal(require('./updates').INSTALLER); return true; });
  ipcMain.handle('installUpdate', () => { if (upd) upd.installNow(); return true; });
  ipcMain.handle('sendAll', (e, files) => sendToAll((files || []).map(String)));
  ipcMain.handle('setExplorer', async (e, on) => { config.set('explorerOff', !on); await setExplorerMenu(!!on); return state(); });
  ipcMain.handle('setClip', (e, on) => { config.set('clipOff', !on); return state(); });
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
  ipcMain.handle('chat', async (e, messages) => { const list = Array.isArray(messages) ? messages : []; const last = list[list.length - 1]; if (last && last.role === 'user') { const c = await pcCommand(last.content); if (c) return c; } return smartChat(list); });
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
    busy = { state: 'receiving', name: String(name), size: 0, done: 0 }; push(); const t0 = Date.now();
    const r = await phones.fetchFile(String(pid), String(remote), dest, (n) => { busy = { ...busy, done: (busy.done || 0) + n }; push(); });
    busy = { state: 'idle' }; push();
    let sz = 0; try { sz = fs.statSync(dest).size; } catch (e) { /* not saved */ }
    addActivity({ dir: 'in', name: String(name), size: sz, from: config.peerName(String(pid)), ok: !!r.ok, error: r.ok ? '' : (r.error || ''), path: r.ok ? dest : '', speed: r.ok ? sz / 1048576 / Math.max(0.001, (Date.now() - t0) / 1000) : 0 });
    return r;
  });
  ipcMain.handle('addRoot', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Share a folder with your phone (read only)', properties: ['openDirectory'] });
    if (!r.canceled && r.filePaths[0]) { const a = new Set(config.data.roots || []); a.add(r.filePaths[0]); config.set('roots', [...a]); }
    return state();
  });
  ipcMain.handle('removeRoot', (e, p) => { config.set('roots', (config.data.roots || []).filter((x) => x !== p)); return state(); });
}

// ---- Right-click "Send with Diablo" in Windows Explorer ----
const sendArgs = (argv) => { const out = []; for (let i = 0; i < argv.length; i++) if (argv[i] === '--send' && argv[i + 1]) out.push(argv[++i]); return out; };
let sendBuf = []; let sendTimer = null;
function queueSend(files) {
  if (!files.length) return;
  sendBuf.push(...files);
  clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {   // Explorer starts us once per selected file: wait a moment and collect them all
    const list = [...new Set(sendBuf)].filter((f) => { try { return fs.existsSync(f); } catch (e) { return false; } }); sendBuf = [];
    if (!list.length) return;
    showWindow();
    const go = () => { if (win && !win.isDestroyed()) win.webContents.send('sendto', list); };
    if (win && win.webContents.isLoading()) win.webContents.once('did-finish-load', () => setTimeout(go, 300)); else go();
  }, 800);
}
const REG_KEYS = ['HKCU\\Software\\Classes\\*\\shell\\DiabloSend', 'HKCU\\Software\\Classes\\Directory\\shell\\DiabloSend'];
async function setExplorerMenu(on) {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  for (const k of REG_KEYS) {
    if (on) {
      await run('reg', ['add', k, '/ve', '/d', 'Send with Diablo', '/f']);
      await run('reg', ['add', k, '/v', 'Icon', '/d', process.execPath, '/f']);
      await run('reg', ['add', k + '\\command', '/ve', '/d', `"${process.execPath}" --send "%1"`, '/f']);
    } else await run('reg', ['delete', k, '/f']);
  }
}
async function sendToAll(files) {
  const out = { ok: true, sent: 0, queued: 0, total: 0, devices: 0, error: '' };
  for (const pid of config.peerIds()) {
    const r = await sendMany(pid, files);
    out.devices++; out.sent += r.sent || 0; out.queued += r.queued || 0; out.total += r.total || 0;
    if (!r.ok && r.error) out.error = r.error;
  }
  out.ok = !out.error;
  return out;
}
app.on('second-instance', (e, argv) => { const f = sendArgs(argv); if (f.length) queueSend(f); else showWindow(); });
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
  streamer = createStream({ range: (pid, remote, from, len, sink) => phones.range(pid, remote, from, len, sink) });
  presence = createPresence({ ids: () => config.peerIds(), ping: async (pid) => { const r = await phones.ping(pid); if (r && r.name) config.setOwner(pid, r.name); return r; }, emit: (e) => { if (win && !win.isDestroyed()) win.webContents.send('presence', e); } });
  presence.start();
  outbox = createOutbox(config, phones, () => { if (win && !win.isDestroyed()) win.webContents.send('recent'); });
  server = createServer({
    outbox, config, pairingSecret: () => (pairingActive() ? codeSecret(pairing.code) : null),
    onPaired: (i) => { pairing = null; notify(i.kind === 'pc' ? 'PC connected' : 'Phone paired', i.name + ' is now connected.'); if (win && !win.isDestroyed()) win.webContents.send('recent'); },
    onPairFail: () => { if (pairing && ++pairing.fails >= 5) pairing = null; }, version: app.getVersion(), roots: () => sharedRoots(),
    onBusy: (b) => { busy = b; push(); },
    onContact: (pid) => { contact[pid] = Date.now(); if (presence) presence.seen(pid); },
    onFailed: (i) => addActivity({ dir: 'in', name: i.name, from: i.from, ok: false, error: i.error }),
    onReceived: (i) => { addActivity({ dir: 'in', name: i.name, size: i.size, from: i.from, ok: true, path: i.path, speed: i.ms > 0 ? (i.bytes || i.size) / 1048576 / (i.ms / 1000) : 0 }); notify('Received from ' + (i.from || 'phone'), i.name); },
    onItem: (i) => {
      if (i.kind === 'brain') {
        try {
          let msg = null; try { msg = JSON.parse(String(i.text || '')); } catch (e) { /* not json */ }
          let grew = false;
          if (msg && msg.pack) grew = packHub().receive(msg.pack);
          let back = brainStore().receive(i.text);
          // The PC keeps one merged copy of what the phones learned and hands it back (and on to the other phones when it grew).
          if (msg && msg.pack && packHub().has()) { const o = back ? JSON.parse(back) : { reply: false, facts: [] }; o.pack = packHub().get(); back = JSON.stringify(o); }
          if (back) phones.sendText(i.pid, back, 'brain', 'brain').catch(() => {});
          if (grew) { const t = JSON.stringify({ reply: false, facts: [], pack: packHub().get() }); for (const pid of config.peerIds()) { if (pid !== i.pid) phones.sendText(pid, t, 'brain', 'brain').catch(() => {}); } }
        } catch (e) { logError('brain', e); }
        return;
      }
      if (i.kind === 'clip') {
        if (config.data.clipOff) return;
        try {
          clipboard.writeText(String(i.text || '')); clipWatch.received(String(i.text || ''), i.from);
          // A quiet, automatic copy needs no pop-up; only a single sent one does.
          if (!config.data.clipShare) notify('Text from ' + (i.from || 'another device') + ' copied', String(i.text || '').slice(0, 80));
        } catch (e) { logError('clip', e); }
        return;
      }
      if (i.kind === 'quiet') { setQuiet(String(i.text) === 'on'); notify(String(i.text) === 'on' ? 'Quiet time' : 'Quiet time is over', (i.from || 'Another device') + (String(i.text) === 'on' ? ' made everything quiet.' : ' woke everything up.')); return; }
      if (i.kind === 'ghtoken') {
        // Only accepted right after the AI keys this PC asked for; checked against GitHub before it is kept.
        if (Date.now() > tokenUntil) return; tokenUntil = 0;
        pcBuilder().connect(String(i.text || '').trim()).then((r) => { notify(r.ok ? 'GitHub connected' : 'GitHub token not kept', r.ok ? 'The Builder can now work on this PC.' : r.error); if (win && !win.isDestroyed()) win.webContents.send('recent'); }).catch((e) => logError('ghtoken', e));
        return;
      }
      if (i.kind === 'keys') {
        // Only accepted when this PC asked for them a moment ago.
        if (Date.now() > keysWaitUntil) return;
        try {
          const list = validKeys((JSON.parse(i.text) || {}).providers);
          if (!list.length) return;
          config.setAi(list); keysWaitUntil = 0; tokenUntil = Date.now() + 2 * 60 * 1000;
          notify('AI keys received', 'You can now chat with Diablo on this PC.');
          if (win && !win.isDestroyed()) win.webContents.send('recent');
        } catch (e) { /* ignore a bad package */ }
        return;
      } notify((i.from || 'Phone') + ' sent you ' + (i.kind || 'text'), i.title || i.text.slice(0, 80)); },
    onCommand: async (i) => {
      if (!config.data.phoneCmds) return { ok: false, error: 'Commands from phones are switched off on this PC. Turn on “Let my phones control this PC” in Diablo for Windows.' };
      const a = control.parse(i.text);
      if (!a) return { ok: false, error: 'I can do: open an app, folder or site, volume up or down, mute, lock, sleep, shut down, restart, or find a file.' };
      if (a.risky) {
        const r = await dialog.showMessageBox({ type: 'warning', buttons: ['Yes, do it', 'No'], defaultId: 1, cancelId: 1, title: 'Diablo', message: (i.from || 'Your phone') + ' asks: ' + a.label + '?', detail: 'Only continue if you asked for this.' });
        if (r.response !== 0) return { ok: false, error: 'It was declined on the PC.' };
      }
      try { return { ok: true, text: await runAction(a) }; } catch (e) { logError('phone command', e); return { ok: false, error: 'The PC could not do that.' }; }
    },
    onRemote: async (i) => {
      if (!config.data.remoteOn) return { ok: false, error: 'Using this PC like a mouse and keyboard is switched off. Turn on “Let my phones use this PC’s mouse and keyboard” in Diablo for Windows.' };
      if (!remote) remote = makeRemote();
      return i.op === 'rscreen' ? remote.screen(i.h) : remote.input(i.h);
    },
    onAsk: async (i) => {
      try {
        if (i.op === 'llm') {
          const msgs = (Array.isArray(i.h.messages) ? i.h.messages : []).slice(-12).map((m) => ({ role: m && m.role === 'assistant' ? 'assistant' : 'user', content: String((m && m.content) || '').slice(0, 2000) })).filter((m) => m.content.trim());
          if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return { ok: false, error: 'Nothing to answer.' };
          const r = await localAi.ask(msgs);
          return r.ok ? { ok: true, text: r.text.slice(0, 20000), provider: 'The AI on ' + config.name } : { ok: false, error: r.error };
        }
        if (i.op === 'nsinfo') { const v = nightShift().verified(i.pid, Math.max(0, Number(i.h.off) || 0), 300); return { ok: true, items: v.items, next: v.next, total: v.total, name: config.name }; }
        if (i.op === 'psearch') {
          const q = String(i.h.q || '').slice(0, 80); if (q.trim().length < 2) return { ok: true, results: [] };
          const roots = sharedRoots();
          const inRoots = (p) => { const lp = String(p || '').toLowerCase(); return roots.some((r) => { const lr = String(r).toLowerCase().replace(/[\\/]+$/, ''); return lp === lr || lp.startsWith(lr + '\\') || lp.startsWith(lr + '/'); }); };
          const out = [];
          for (const x of sidx.search(q, 60)) {
            if (x.kind === 'file' || x.kind === 'folder') { if (inRoots(x.path)) out.push({ k: x.kind === 'folder' ? 'd' : 'f', n: String(x.name).slice(0, 120), p: x.path, s: x.size || 0, m: x.mtime || 0 }); }
            else out.push({ k: 'n', n: String(x.name).slice(0, 120), from: String(x.from || '').slice(0, 40), sn: String(x.snippet || '').slice(0, 100) });
            if (out.length >= 25) break;
          }
          return { ok: true, results: out, name: config.name };
        }
      } catch (e) { logError('ask', e); }
      return { ok: false, error: 'This PC could not do that.' };
    },
    onRing: (i) => { shell.beep(); notify((i.from || 'Phone') + ' is looking for you', 'Rang this PC'); showWindow(); },
  });
  const port = await server.start();
  responder = startResponder(() => ({ name: config.name, port, pairing: pairingActive() }));
  try { mdnsLib.advertise(() => port); } catch (e) { logError('mdns', e); }
  sidx = createIndex({ file: path.join(app.getPath('userData'), 'search-index.json'), folders: searchFolders, docs: phoneDocs });
  ipc();
  buildTray();
  createWindow();
  try { globalShortcut.register('Control+Alt+Q', () => { config.set('remoteOn', false); if (remote) remote.stop(); notify('Diablo', 'Phone control of this PC is switched off.'); }); } catch (e) { /* hotkey taken */ }
  try { globalShortcut.register('Control+Alt+D', showWindow); } catch (e) { /* hotkey taken */ }
  try { globalShortcut.register('Control+Alt+Space', () => { showWindow(); if (win) win.webContents.send('goto-chat'); }); } catch (e) { /* hotkey taken */ }
  setupUpdater();
  setInterval(() => clipWatch.poll(), 1500);
  setTimeout(() => { sidx.ready.then(() => { if (!sidx.info().at) return sidx.build(); }).catch((e) => logError('index', e)); }, 90000);
  cleanTemp(); setInterval(cleanTemp, 3600 * 1000);
  setTimeout(() => nightly(false).catch((e) => logError('night', e)), 60000);
  setInterval(() => nightly(false).catch((e) => logError('night', e)), 15 * 60 * 1000);
  // Every 7 days, Diablo asks before removing old locked backups: it keeps the latest 3 and moves the rest to the Recycle Bin.
  setTimeout(() => backupTidyAsk().catch((e) => logError('backup tidy', e)), 150000);
  setInterval(() => backupTidyAsk().catch((e) => logError('backup tidy', e)), 3600 * 1000);
  setTimeout(() => nightShiftTick(false).catch((e) => logError('night shift', e)), 90000);
  setInterval(() => nightShiftTick(false).catch((e) => logError('night shift', e)), 15 * 60 * 1000);
  // Diablo's brain studies on the PC every 6 hours (first check a few minutes after start).
  setTimeout(() => brainStudy().run(false).catch((e) => logError('brain study', e)), 3 * 60 * 1000);
  setInterval(() => brainStudy().run(false).catch((e) => logError('brain study', e)), 10 * 60 * 1000);
  setExplorerMenu(!config.data.explorerOff).catch((e) => logError('explorer', e));
  try { for (const e of actlog().recent(60)) activity.push(e); } catch (e) { logError('activity seed', e); }
  const checkActLog = () => {
    try {
      const L = require('./activitylog'); const z = actlog().size(); const f = path.join(app.getPath('userData'), 'activity-alert.json');
      let last = null; try { last = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { /* never alerted */ }
      const a = L.alertFor({ bytes: z.bytes, loadMs: z.bytes > 5 * 1048576 ? actlog().loadMs() : 0, entries: z.entries, last, now: Date.now() });
      if (!a) { if (z.bytes < L.BIG_BYTES * 0.8) actAlert = null; return; }
      fs.writeFileSync(f, JSON.stringify({ at: Date.now(), bytes: z.bytes })); actAlert = { text: a.text };
      notify('Activity log is getting big', 'Open Diablo to choose what to clear.'); if (win && !win.isDestroyed()) win.webContents.send('recent');
    } catch (e) { logError('activity check', e); }
  };
  meter().start(3000);
  setInterval(() => { try { const a = meter().alertDue(); if (a) notify(a.level >= 100 ? 'Data limit reached' : 'Data limit: 80% used', require('./netmeter').fmtBytes(a.used) + ' of ' + require('./netmeter').fmtBytes(a.limit) + ' used on this PC.'); } catch (e) { logError('meter', e); } }, 5 * 60 * 1000);
  setTimeout(checkActLog, 60000); setInterval(checkActLog, 3600 * 1000);
  queueSend(sendArgs(process.argv));
  setTimeout(() => { ensureFirewall().catch((e) => logError('firewall', e)); }, 2500);
  setTimeout(() => outbox.flush(), 5000);
  // Wi-Fi often arrives after the PC has started: notice network changes, flush waiting files and refresh the tray.
  const refreshStatus = async () => {
    try {
      firewall = await firewallOk();
      const key = localInfo().map((i) => i.ip).sort().join(',');
      const changed = key !== netKey; netKey = key;
      const names = [];
      for (const pid of config.peerIds()) { const r = await phones.quick(pid); if (r) names.push(config.peerName(pid)); }
      setTip(!key ? 'Diablo: waiting for Wi-Fi' : names.length ? 'Diablo: connected to ' + names.join(', ') : 'Diablo: looking for your phone');
      if (changed && key && outbox.count()) outbox.flush();
      if (tray) tray.setContextMenu(trayMenu());
    } catch (e) { logError('status', e); }
  };
  setTimeout(refreshStatus, 3000);
  setInterval(refreshStatus, 45000);
  setInterval(() => { if (outbox.count()) outbox.flush().then((n) => { if (n) notify('Sent', n + ' waiting file' + (n === 1 ? '' : 's') + ' delivered'); }); }, 60000);
});

app.on('before-quit', () => { quitting = true; try { meterInst && meterInst.stop(); } catch (e) { /* ignore */ } try { globalShortcut.unregisterAll(); } catch (e) { /* ignore */ } try { server && server.stop(); responder && responder.close(); } catch (e) { /* ignore */ } });
