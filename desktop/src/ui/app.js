'use strict';
const $ = (id) => document.getElementById(id);
const api = window.diablo;
let st = null; let target = null;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const size = (n) => (n > 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.round(n / 1024) + ' KB' : n + ' B');
const mi = (n) => `<i class="mi">${n}</i>`;

// If the icon font cannot load, hide the icon words instead of showing them as text.
document.fonts && document.fonts.load('22px "Material Icons"').then((f) => { if (!f.length) document.body.classList.add('nofont'); }).catch(() => document.body.classList.add('nofont'));

// ---- Pages: one step back at a time ----
const PAGES = ['home', 'sendto', 'browse', 'notes', 'chat', 'find', 'secure', 'chats', 'engine', 'builder'];
let stack = ['home'];
const titles = { sendto: 'Send to', browse: 'Files', notes: 'Notes & tasks', chat: 'Ask Diablo', find: 'Search', secure: 'Protection', engine: 'Local AI', builder: 'Builder' };
function show(page, title, keepScroll) {
  PAGES.forEach((p) => { $(p).hidden = p !== page; });
  const home = page === 'home';
  $('back').hidden = home; $('logo').hidden = !home; $('ver').hidden = !home; $('askBtn').hidden = !home || false;
  $('title').textContent = home ? 'Diablo' : (title || titles[page] || '');
  $('chatBar').hidden = page !== 'chat';
  $('topAct').hidden = true;
  $('topRef').hidden = page === 'chat' || page === 'browse' || page === 'chats';
  $('scroll').scrollTop = keepScroll || 0;
  // Pages that build their content a moment later need the position set again once it is there.
  if (keepScroll) { [60, 250, 700].forEach((ms) => setTimeout(() => { if (!$(page).hidden && Math.abs($('scroll').scrollTop - keepScroll) > 2) $('scroll').scrollTop = keepScroll; }, ms)); }
}
// Where each page was scrolled to when we left it, so "back" returns to the same spot.
const scrolls = [];
function go(page, title) { scrolls.push($('scroll').scrollTop); stack.push(page); show(page, title); }
function back() { let at = 0; if (stack.length > 1) { stack.pop(); at = scrolls.pop() || 0; } show(stack[stack.length - 1], curTitle, at); }
let curTitle = '';
$('back').onclick = () => { if (page() === 'browse' && browsing.stack.length) return loadDir(browsing.stack.pop(), true); if (page() === 'notes' && nt.edit) { nt.edit = null; return paintNotes(); } back(); };
const page = () => stack[stack.length - 1];
function action(label, fn) { const b = $('topAct'); b.textContent = label; b.onclick = fn; b.hidden = false; }

// ---- Home ----
function render() {
  $('ver').textContent = st.version;
  $('dir').textContent = st.receiveDir || 'Not chosen yet';
  $('sort').checked = st.sort; $('auto').checked = st.autoStart; $('forgetKeys').hidden = !st.hasKeys;
  const w = $('warn'); w.hidden = !st.startupBlocked; w.textContent = st.startupBlocked ? 'Windows has switched Diablo off at startup. Open Task Manager → Startup apps → Diablo → Enable.' : '';
  const ph = $('phones'); ph.innerHTML = '';
  if (!st.phones.length) ph.innerHTML = '<div class="group pad hint">No device yet. Add a phone or another PC below.</div>';
  $('devTools').hidden = !(st.phones && st.phones.length); $('quietL').textContent = st.quiet ? 'Wake all my devices' : 'Quiet all my devices'; $('clipShareOn').checked = !!st.clipShare; if (document.activeElement !== $('myName')) $('myName').value = st.myName || ''; $('nsOn').checked = st.nightShiftOn !== false; $('tidyOn').checked = !!st.tidyOn; $('pcmdOn').checked = !!st.phoneCmds; $('remoteOn').checked = !!st.remoteOn; $('repOn').checked = !st.reportOff;
  $('findH').textContent = st.index && st.index.at ? `${st.index.files.toLocaleString()} files and ${st.index.docs} notes remembered` + (st.index.building ? ' (updating…)' : '') : (st.index && st.index.building ? 'Building the search memory… a few minutes' : 'Names, text files and your phones\' notes');
  const rb = $('repBox'); rb.hidden = !st.report; if (st.report) rb.innerHTML = `<div class="small">Report · ${esc(new Date(st.report.at).toLocaleString())}</div>` + st.report.lines.map((l) => `<div>${esc(l)}</div>`).join('');
  const db = $('dailyBox'); db.hidden = !st.daily; if (st.daily) { $('dailyH').textContent = 'Yesterday · ' + st.daily.label; $('dailyBody').innerHTML = st.daily.lines.map((l) => `<div>${esc(l)}</div>`).join(''); }
  $('explorer').checked = st.explorer !== false; $('clipOn').checked = !st.clipOff;
  st.phones.forEach((p) => {
    const d = document.createElement('div'); d.className = 'group';
    d.innerHTML = `<div class="phone-head"><span class="dot" id="dot-${p.pid}"></span>${mi(p.kind === 'pc' ? 'computer' : 'smartphone')}<span class="n">${esc(p.name)}</span><span class="small" id="info-${p.pid}">checking…</span></div>
      ${p.waiting ? `<div class="msg">${p.waiting} file${p.waiting === 1 ? '' : 's'} waiting to be sent</div>` : ''}
      <div class="grid">
        <button class="tile" data-a="send">${mi('send')}Send files</button>
        <button class="tile" data-a="folder">${mi('drive_folder_upload')}Send a folder</button>
        <button class="tile" data-a="look">${mi('folder_open')}Its files</button>
        ${p.kind === 'pc' ? '' : `<button class="tile" data-a="notes">${mi('edit_note')}Notes &amp; tasks</button>`}
        <button class="tile" data-a="clip">${mi('content_paste')}Send clipboard</button>
        <button class="tile" data-a="speed">${mi('speed')}Speed test</button>
        <button class="tile" data-a="nick">${mi('edit')}Rename</button>
        ${p.kind === 'pc' ? '' : `<button class="tile" data-a="ring">${mi('notifications_active')}Ring it</button>
        <button class="tile" data-a="say">${mi('record_voice_over')}Say on phone</button>
        <button class="tile" data-a="openapp">${mi('open_in_new')}Open an app</button>`}
      </div>
      <div class="cmdrow" id="cmdrow-${p.pid}" hidden><input id="cmd-${p.pid}" placeholder=""><button class="primary" data-a="cmdgo">Send</button></div>
      <div class="msg" id="msg-${p.pid}"></div>
      <button class="row danger" data-a="rm">${mi('delete_outline')}<span class="t"><span class="l">Remove this ${p.kind === 'pc' ? 'PC' : 'phone'}</span></span></button>`;
    d.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) act(p, b.dataset.a); });
    d.addEventListener('mouseenter', () => { target = p.pid; });
    ph.appendChild(d); check(p.pid);
  });
  const act8 = (st.activity || []).slice(0, 8);
  const rc = $('recent'); rc.hidden = !act8.length; $('actH').hidden = !act8.length;
  const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  rc.innerHTML = act8.map((r, i) => r.cat === 'event'
    ? `<button class="row${r.ok === false ? ' danger' : ''}" data-i="${i}">${mi(r.ok === false ? 'error_outline' : 'bolt')}<span class="t"><span class="l">${esc(r.summary || '')}</span><span class="h">${when(r.at)}</span></span></button>`
    : `<button class="row${r.ok ? '' : ' danger'}" data-i="${i}">${mi(!r.ok ? 'error_outline' : r.dir === 'in' ? 'south' : 'north')}<span class="t"><span class="l">${esc(r.name)}</span><span class="h">${r.ok ? `${r.dir === 'in' ? 'from ' + esc(r.from || 'phone') : 'to ' + esc(r.to || 'phone')} · ${size(r.size || 0)}${r.speed ? ' · ' + r.speed.toFixed(1) + ' MB/s' : ''}${r.path ? ' · tap to show' : ''}` : 'failed: ' + esc(r.error || 'unknown')}</span></span></button>`).join('');
  // Everything is kept until you clear it. The clear choices appear only when the log has grown big or slow.
  const ai = st.actInfo || { entries: 0, bytes: 0 };
  $('actNote').hidden = !(ai.entries > 0);
  $('actText').textContent = (st.actAlert ? st.actAlert.text + ' ' : '') + 'All activity is kept until you clear it (' + ai.entries.toLocaleString('en-US') + ' entries, ' + size(ai.bytes) + '). Ask Diablo “show activity”, or say “clear activity except the last 7 days”.';
  $('actChoices').hidden = !st.actAlert;
  $('actChoices').onclick = async (e) => { const k = e.target.dataset && e.target.dataset.keep; if (k !== undefined) { st = await api.activityClear(Number(k)); render(); } };
  rc.onclick = (e) => { const b = e.target.closest('[data-i]'); const r = b && act8[b.dataset.i]; if (r && r.path) api.showItem(r.path); };
  $('fw').hidden = st.firewall !== false;
  $('fwH').textContent = st.firewall === false ? 'Blocked. Your phone cannot send files to this PC.' : 'Allowed'; $('fwBtn2').hidden = st.firewall !== false; $('fwRow').hidden = false;
  const u = st.update || {}; $('updRow').hidden = !st.packaged;
  const ver = 'Diablo ' + (st.version || '');
  $('updL').textContent = { ready: 'Update ready: ' + u.version, downloading: 'Updating to ' + u.version, failed: 'Update ' + u.version + ' available' }[u.state] || ver;
  $('updH').textContent = {
    idle: 'Checks by itself every hour', checking: 'Checking…', current: 'You have the newest version',
    downloading: u.percent ? 'Downloading ' + u.percent + '%' + (u.speed > 1048576 ? ' · ' + (u.speed / 1048576).toFixed(1) + ' MB/s' : '') + '. Diablo restarts by itself.' : 'Starting the download…',
    ready: 'Diablo is restarting to finish the update', failed: 'Diablo could not install it by itself: ' + (u.error || 'unknown reason'), error: 'Could not check: ' + (u.error || 'unknown reason'),
  }[u.state || 'idle'];
  $('updBtn').textContent = u.state === 'ready' ? 'Restart now' : u.state === 'downloading' ? 'Update now' : 'Check for updates';
  $('updBtn').disabled = u.state === 'checking';
  $('updBar').hidden = !(u.state === 'downloading' || u.state === 'ready');
  $('updFill').style.width = (u.state === 'ready' ? 100 : (u.percent || 3)) + '%';
  $('dlBtn').hidden = !(u.state === 'failed' || u.state === 'error');
  $('roots').innerHTML = (st.roots || []).map((r, i) => `<div class="item"><span class="t">${esc(r)}</span><button class="quiet" data-i="${i}">Stop sharing</button></div>`).join('');
  $('roots').onclick = async (e) => { const i = e.target.dataset && e.target.dataset.i; if (i !== undefined) { st = await api.removeRoot(st.roots[i]); render(); } };
}

function paintAway(pid) {
  const dot = $('dot-' + pid); const info = $('info-' + pid); if (!dot) return;
  const p = st.phones.find((x) => x.pid === pid) || {};
  dot.classList.remove('on'); info.textContent = 'not on this Wi-Fi' + (p.bat >= 0 ? ' · battery ' + p.bat + '% when last seen' : '') + (p.seenAt ? ' · last seen ' + new Date(p.seenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
}
const batWords = (bat, chg) => `battery ${bat}%${chg ? ' (charging)' : ''}`;
api.onPresence((e) => {
  const p = st.phones && st.phones.find((x) => x.pid === e.pid);
  const was = p ? p.online : null;
  if (p) { p.online = e.online; if (e.lastSeen) p.seenAt = e.lastSeen; p.bat = e.bat; p.chg = e.chg; }
  if (!e.online) return paintAway(e.pid);
  if (was !== true) return check(e.pid);
  // Already online: only the battery changed, so change just that part of the line, right away.
  const info = $('info-' + e.pid); if (!info || !(e.bat >= 0)) return;
  info.textContent = /battery \d+%( \(charging\))?/.test(info.textContent) ? info.textContent.replace(/battery \d+%( \(charging\))?/, batWords(e.bat, e.chg)) : info.textContent.replace(/^online/, 'online · ' + batWords(e.bat, e.chg));
});
async function check(pid) {
  const r = await api.check(pid);
  const dot = $('dot-' + pid); const info = $('info-' + pid); if (!dot) return;
  dot.classList.toggle('on', !!r.ok);
  const ls = (st.phones.find((x) => x.pid === pid) || {}).lastSeen;
  const reach = !ls ? ' · phone has not contacted this PC yet' : ' · phone reached this PC ' + (Date.now() - ls < 120000 ? 'just now' : new Date(ls).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  if (!r.ok) return paintAway(pid);
  info.textContent = r.ok ? (r.bat >= 0 ? `online · battery ${r.bat}%${r.chg ? ' (charging)' : ''}` : 'online') : 'not found on this Wi-Fi';
  if (r.ok) info.textContent += reach;
}

let pendingCmd = null;
async function act(p, a) {
  const msg = $('msg-' + p.pid); const say = (t) => { msg.textContent = t; };
  const row = $('cmdrow-' + p.pid); const inp = $('cmd-' + p.pid);
  if (a === 'send' || a === 'folder') {
    const r = await (a === 'send' ? api.pickAndSend(p.pid) : api.pickFolderAndSend(p.pid));
    say(r.total === 0 ? '' : r.queued ? `Phone not reachable. ${r.queued} waiting, will send when it is back.` : r.ok ? `Sent ${r.sent} file${r.sent === 1 ? '' : 's'}.` : r.error);
  } else if (a === 'ring') { const r = await api.ring(p.pid); say(r.ok ? 'Ringing the phone.' : (r.error || 'Could not ring.')); }
  else if (a === 'clip') { const r = await api.sendClipboard(p.pid); say(r.ok ? 'Clipboard text sent.' : (r.error || 'Could not send.')); }
  else if (a === 'rm') { if (confirm('Remove ' + p.name + '? You can pair again later.')) { st = await api.removePhone(p.pid); render(); } }
  else if (a === 'speed') {
    say('Testing… about 10 seconds.'); const r = await api.speedTest(p.pid);
    say(r.ok ? `From ${p.name} ${r.fromPhone.toFixed(1)} MB/s · To ${p.name} ${r.toPhone.toFixed(1)} MB/s${r.wifi ? ` · ${r.wifi.band} Wi-Fi` : ''}. ${r.advice}` : (r.error || 'Speed test failed.'));
  }
  else if (a === 'nick') { pendingCmd = 'nick'; row.hidden = false; inp.value = p.nick || ''; inp.placeholder = 'Your own name for this device'; inp.focus(); say('Only you see this name. ' + (p.owner && p.owner !== p.name ? 'Its owner calls it “' + p.owner + '”. ' : '') + 'Leave it empty to remove your name.'); }
  else if (a === 'look') openBrowse(p);
  else if (a === 'notes') openNotes(p);
  else if (a === 'say' || a === 'openapp') {
    pendingCmd = a; row.hidden = false; inp.placeholder = a === 'say' ? 'What should the phone say?' : 'Name of the app to open'; inp.focus(); say(a === 'say' ? 'Needs “Let my computer give simple commands” on the phone, and Diablo open.' : '');
  } else if (a === 'cmdgo') {
    if (pendingCmd === 'nick') { st = await api.setNick(p.pid, inp.value); pendingCmd = null; row.hidden = true; render(); return; }
    const t = inp.value.trim(); if (!t || !pendingCmd) return;
    const r = await api.command(p.pid, pendingCmd, t); say(r.ok ? 'Sent. It works while Diablo is open on the phone.' : (r.error || 'Could not send.'));
    if (r.ok) { inp.value = ''; row.hidden = true; }
  }
}

// ---- Send to (from the Explorer right-click, or "send to all") ----
let toSend = [];
let lastSend = [];
function showSendTo(files) {
  lastSend = files;
  toSend = files; stack = ['home', 'sendto']; curTitle = 'Send to'; show('sendto', 'Send to');
  const b = $('stBody'); const name = (f) => f.split(/[\\/]/).pop();
  const what = files.length === 1 ? esc(name(files[0])) : files.length + ' items';
  b.innerHTML = `<div class="group pad"><b>${what}</b><div class="small">${files.slice(0, 4).map((f) => esc(name(f))).join(', ')}${files.length > 4 ? '…' : ''}</div></div>
    <div class="group">${st.phones.map((p, i) => `<button class="row" data-i="${i}">${mi(p.kind === 'pc' ? 'computer' : 'smartphone')}<span class="t"><span class="l">${esc(p.name)}</span></span></button>`).join('')
    || '<div class="pad hint">No device connected yet. Add a phone or PC from the main screen.</div>'}
      ${st.phones.length > 1 ? `<button class="row" data-i="all">${mi('devices')}<span class="t"><span class="l">All my devices</span></span></button>` : ''}</div>
    <div class="msg" id="stMsg"></div>`;
  b.onclick = async (e) => {
    const r = e.target.closest('[data-i]'); if (!r) return;
    $('stMsg').textContent = 'Sending…';
    const res = r.dataset.i === 'all' ? await api.sendAll(toSend) : await api.sendPaths(st.phones[+r.dataset.i].pid, toSend);
    $('stMsg').textContent = res.queued ? `Not reachable now. ${res.queued} waiting, they will go when it is back.` : res.ok ? `Sent ${res.sent} file${res.sent === 1 ? '' : 's'}.` : (res.error || 'Could not send.');
  };
}
api.onSendTo(async (files) => { st = await api.state(); showSendTo(files); });

// ---- Files on the phone ----
let browsing = { pid: '', name: '', path: '', stack: [] };
async function openBrowse(p) { browsing = { pid: p.pid, name: p.name, path: '', stack: [] }; curTitle = p.name; go('browse', p.name); await loadDir(''); }
const IMG = /\.(jpe?g|png|gif|webp|bmp|heic|heif|mp4|mkv|mov|avi|webm|3gp|m4v)$/i;
const viewMode = () => { try { return localStorage.getItem('bview') || 'grid'; } catch (e) { return 'grid'; } };
const thumbObs = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { thumbObs.unobserve(x.target); const el = x.target; api.thumb(browsing.pid, el.dataset.p).then((u) => { if (typeof u === 'string' && u) { const im = document.createElement('img'); im.alt = ''; im.src = u; el.innerHTML = ''; el.appendChild(im); } }); } }), { rootMargin: '300px' }) : null;
function showMenu(x, y, items) {
  const m = $('ctx'); m.innerHTML = '';
  items.forEach(([ic, label, fn]) => { const b = document.createElement('button'); b.innerHTML = `${mi(ic)}<span>${esc(label)}</span>`; b.onclick = () => { m.hidden = true; fn(); }; m.appendChild(b); });
  m.hidden = false; m.style.left = Math.min(x, innerWidth - 210) + 'px'; m.style.top = Math.min(y, innerHeight - items.length * 40 - 16) + 'px';
}
document.addEventListener('click', () => { $('ctx').hidden = true; }, true);
function entryMenu(en, x, y) {
  showMenu(x, y, en.d
    ? [['folder_open', 'Open', () => { browsing.stack.push(browsing.path); loadDir(en.p); }], ['download', 'Download folder', () => downloadFolderNow(en.p, en.n)]]
    : [['open_in_new', 'Open with your app', () => openWith(en)], ['save_alt', 'Save a copy', () => saveCopy(en)]]);
}
async function openWith(en) {
  $('bProg').textContent = `Opening ${en.n}…`;
  const r = await api.openRemote(browsing.pid, en.p, en.n, en.s);
  $('bProg').textContent = r.ok ? `Opened in ${r.how}.` : (r.error || 'Could not open it.');
}
async function saveCopy(en) {
  $('bProg').textContent = `Saving ${en.n}…`;
  const g = await api.download(browsing.pid, en.p, en.n);
  $('bProg').textContent = g.ok ? `Saved ${en.n}.` : (g.error || 'Could not save it.');
}
async function downloadFolderNow(p, n) {
  $('bProg').textContent = 'Counting files…'; $('bCancel').hidden = false;
  const r = await api.downloadFolder(browsing.pid, p, n);
  $('bCancel').hidden = true;
  $('bProg').textContent = r.cancelled ? 'Stopped. What arrived is kept; try again to carry on.' : r.ok ? `Folder saved: ${r.files + (r.skipped || 0)} files${r.skipped ? ` (${r.skipped} already here)` : ''}.` : (r.error || `${r.failed} files could not be saved. Try again to fetch the rest.`);
}
const dirScroll = {};
async function loadDir(path, up) {
  if (browsing.path != null) dirScroll[browsing.path] = $('scroll').scrollTop;
  $('bList').innerHTML = '<div class="hint">Looking…</div>';
  const r = await api.browse(browsing.pid, path);
  if (!r.ok) { $('bList').innerHTML = `<div class="group pad hint">${esc(r.error || 'Could not open.')}</div>`; return; }
  browsing.path = path; browsing.here = { p: r.path || path, n: path ? path.split(/[\\/]/).filter(Boolean).slice(-1)[0] : browsing.name };
  $('title').textContent = browsing.here.n;
  $('bDl').hidden = !path; $('bView').firstChild.textContent = viewMode() === 'grid' ? 'view_list' : 'grid_view';
  const grid = viewMode() === 'grid';
  const wrap = document.createElement('div'); wrap.className = grid ? 'grid' : 'group';
  if (!r.entries.length) wrap.innerHTML = '<div class="pad hint">Nothing here.</div>';
  r.entries.forEach((en) => {
    const d = document.createElement('div');
    const hasThumb = !en.d && IMG.test(en.n);
    if (grid) {
      d.className = 'cell';
      d.innerHTML = `<div class="th"${hasThumb ? ` data-p="${esc(en.p)}"` : ''}>${mi(en.d ? 'folder' : /\.(mp4|mkv|mov|avi|webm|3gp|m4v)$/i.test(en.n) ? 'movie' : /\.(mp3|m4a|wav|flac|aac|ogg|opus)$/i.test(en.n) ? 'music_note' : hasThumb ? 'image' : 'insert_drive_file')}</div><div class="nm">${esc(en.n)}${en.d ? '' : `<small>${size(en.s)}</small>`}</div><button class="iconbtn more" title="More">${mi('more_vert')}</button>`;
      if (hasThumb && thumbObs) thumbObs.observe(d.querySelector('.th'));
    } else {
      d.className = 'item click';
      d.innerHTML = `${mi(en.d ? 'folder' : 'insert_drive_file')}<span class="t">${esc(en.n)}${en.d ? '' : `<small>${size(en.s)}</small>`}</span><button class="iconbtn more" title="More">${mi('more_vert')}</button>`;
    }
    d.onclick = (e) => { if (e.target.closest('.more')) { const b = e.target.closest('.more').getBoundingClientRect(); return entryMenu(en, b.left, b.bottom); } if (en.d) { browsing.stack.push(path); loadDir(en.p); } else openWith(en); };
    d.oncontextmenu = (e) => { e.preventDefault(); entryMenu(en, e.clientX, e.clientY); };
    wrap.appendChild(d);
  });
  $('bList').innerHTML = r.partial ? '<div class="hint">Some items could not be loaded.</div>' : ''; $('bList').appendChild(wrap);
  if (up && dirScroll[path]) $('scroll').scrollTop = dirScroll[path];
}
$('bView').onclick = () => { try { localStorage.setItem('bview', viewMode() === 'grid' ? 'list' : 'grid'); } catch (e) { /* not saved */ } loadDir(browsing.path, true); };
$('bRef').onclick = () => loadDir(browsing.path, true);
$('bDl').onclick = () => browsing.here && downloadFolderNow(browsing.here.p, browsing.here.n);
$('bCancel').onclick = () => api.cancelFolder();
api.onFolderProgress((x) => { if (x.phase === 'counting') $('bProg').textContent = `Counting… ${x.found} files in ${x.folders} folders`; else $('bProg').textContent = `${x.done} of ${x.total} files · ${size(x.bytes)} of ${size(x.totalBytes)}`; });

// ---- Notes, tasks and alarms of the phone ----
let nt = { pid: '', name: '', tab: 'notes', data: null, edit: null };
async function openNotes(p) { nt = { pid: p.pid, name: p.name, tab: 'notes', data: null, edit: null }; curTitle = 'Notes & tasks'; go('notes'); action('Refresh', loadSnap); await loadSnap(); }
async function loadSnap() {
  $('nInfo').textContent = 'Loading…'; $('nBody').innerHTML = '';
  const r = await api.snap(nt.pid);
  if (!r.ok) { $('nInfo').textContent = r.error || 'Could not load.'; return; }
  nt.data = r; paintNotes();
}
function ago(ms) { if (!ms) return 'not yet saved by the phone — open Diablo on the phone once'; const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : new Date(ms).toLocaleString(); }
async function push(payload, okText) { const r = await api.change(nt.pid, payload); $('nInfo').textContent = r.ok ? okText : (r.error || 'Could not send.'); return r.ok; }
function paintNotes() {
  const d = nt.data; const body = $('nBody');
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === nt.tab));
  $('nInfo').textContent = d.off ? 'Sharing is switched off on the phone (Devices → Let my computer see notes, tasks and alarms).' : 'Phone last updated its list ' + ago(d.at) + '. Changes are applied when Diablo is open on the phone.';
  body.innerHTML = '';
  if (d.off) return;
  const group = () => { const g = document.createElement('div'); g.className = 'group'; return g; };
  if (nt.tab === 'notes') {
    if (nt.edit) {
      const n = nt.edit;
      body.innerHTML = '<textarea id="nText"></textarea><div class="inline"><button class="primary" id="nSave">Save</button><button class="quiet" id="nCancel">Cancel</button></div>';
      $('nText').value = n.text || '';
      $('nCancel').onclick = () => { nt.edit = null; paintNotes(); };
      $('nSave').onclick = async () => {
        const text = $('nText').value;
        const ok = n.id ? await push({ kind: 'noteedit', id: n.id, text, base: n.at }, 'Saved. The phone keeps both versions if the note changed there meanwhile.') : await push({ kind: 'note', title: '', text }, 'Note sent to the phone.');
        if (ok) { nt.edit = null; paintNotes(); }
      };
      return;
    }
    const add = document.createElement('button'); add.className = 'primary'; add.innerHTML = mi('add') + 'New note'; add.style.marginBottom = '10px'; add.onclick = () => { nt.edit = { id: '', text: '' }; paintNotes(); }; body.appendChild(add);
    const g = group();
    (d.notes || []).forEach((n) => {
      const el = document.createElement('div'); el.className = 'item click';
      el.innerHTML = `<span class="t">${esc(n.title || (n.text || '').split('\n')[0] || 'Empty note')}<small>${esc((n.text || '').replace(/\s+/g, ' ').slice(0, 90))}</small></span>`;
      el.onclick = () => { nt.edit = n; paintNotes(); }; g.appendChild(el);
    });
    if (!(d.notes || []).length) g.innerHTML = '<div class="pad hint">No notes yet.</div>';
    body.appendChild(g);
  } else if (nt.tab === 'tasks') {
    body.innerHTML = '<div class="inline" style="margin:0 0 10px"><input id="tNew" placeholder="New task"><button class="primary" id="tAdd">Add</button></div>';
    $('tAdd').onclick = async () => { const t = $('tNew').value.trim(); if (!t) return; if (await push({ kind: 'task', title: t }, 'Task sent to the phone.')) { $('tNew').value = ''; (nt.data.tasks = nt.data.tasks || []).unshift({ id: '', title: t, done: false }); paintNotes(); } };
    const g = group();
    (d.tasks || []).forEach((t) => {
      const el = document.createElement('div'); el.className = 'item';
      el.innerHTML = `<span class="t">${esc(t.title)}${t.due ? `<small>due ${esc(t.due)}</small>` : ''}</span>${t.id ? '<button class="quiet">Done</button>' : ''}`;
      const b = el.querySelector('button'); if (b) b.onclick = async () => { if (await push({ kind: 'taskdone', id: t.id }, 'Marked done on the phone.')) { nt.data.tasks = nt.data.tasks.filter((x) => x !== t); paintNotes(); } };
      g.appendChild(el);
    });
    if (!(d.tasks || []).length) g.innerHTML = '<div class="pad hint">No open tasks.</div>';
    body.appendChild(g);
  } else {
    body.innerHTML = '<div class="inline" style="margin:0 0 10px"><input id="aTime" type="time" value="07:00" style="flex:none;width:120px"><input id="aLabel" placeholder="Label (optional)"><select id="aRep" style="flex:none"><option value="none">Once</option><option value="daily">Every day</option><option value="weekdays">Weekdays</option></select><button class="primary" id="aAdd">Add</button></div>';
    $('aAdd').onclick = async () => { await push({ kind: 'alarm', time: $('aTime').value, title: $('aLabel').value.trim(), repeat: $('aRep').value }, 'Alarm sent to the phone.'); $('aLabel').value = ''; };
    const g = group();
    (d.alarms || []).forEach((a) => {
      const el = document.createElement('div'); el.className = 'item';
      el.innerHTML = `<span class="t">${esc(a.time)} ${a.on ? '' : '(off)'}<small>${esc([a.label, a.repeat && a.repeat !== 'none' ? a.repeat : ''].filter(Boolean).join(' · '))}</small></span><button class="quiet">Delete</button>`;
      el.querySelector('button').onclick = async () => { if (await push({ kind: 'alarmdel', id: a.id }, 'Alarm removed on the phone.')) { nt.data.alarms = nt.data.alarms.filter((x) => x !== a); paintNotes(); } };
      g.appendChild(el);
    });
    if (!(d.alarms || []).length) g.innerHTML = '<div class="pad hint">No alarms.</div>';
    body.appendChild(g);
  }
}
document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => { nt.tab = b.dataset.t; nt.edit = null; if (nt.data) paintNotes(); }; });

// ---- Chat with the AI ----
let chatMsgs = [];
let chatList = [];
// Chats are kept on the PC, so they come back after a restart or an update.
api.chatsLoad().then((r) => { if (!chatMsgs.length) chatMsgs = r.msgs || []; chatList = r.list || []; if (page() === 'chat') chatPaint(); }).catch(() => {});
const saveChat = () => api.chatsSave(chatMsgs.map((m) => ({ role: m.role, content: m.content, via: m.via }))).then((l) => { chatList = l; }).catch(() => {});
function chatPaint() {
  const log = $('cLog'); log.innerHTML = '';
  chatMsgs.forEach((m) => { const d = document.createElement('div'); d.className = 'msgb ' + (m.role === 'user' ? 'u' : 'a'); d.textContent = m.content; if (m.via) { const s = document.createElement('small'); s.textContent = m.via; d.appendChild(s); } log.appendChild(d); });
  $('scroll').scrollTop = $('scroll').scrollHeight;
}
async function openChat() {
  if (page() !== 'chat') { curTitle = 'Ask Diablo'; go('chat'); }
  action('New chat', async () => { const r = await api.chatsNew(); chatMsgs = []; chatList = r.list || []; chatPaint(); });
  chatPaint();
  st = await api.state(); const k = $('cKeys');
  if (st.hasKeys) k.hidden = true;
  else {
    k.hidden = false;
    if (!st.phones.length) k.innerHTML = '<div class="hint">Pair a phone first. Then Diablo can ask it for your AI keys.</div>';
    else {
      k.innerHTML = '<div class="hint">To chat, this PC needs your AI keys. Diablo asks your phone, and sends nothing until you tap Allow on the phone.</div><div class="inline"><button class="primary" id="kGet">Get keys from my phone</button></div><div id="kMsg" class="hint"></div>';
      $('kGet').onclick = async () => {
        const r = await api.requestKeys(st.phones[0].pid);
        $('kMsg').textContent = r.ok ? 'Now open Diablo on the phone and tap Allow. Waiting…' : (r.error || 'Could not ask the phone.');
        if (r.ok) { const t = setInterval(async () => { st = await api.state(); if (st.hasKeys) { clearInterval(t); k.hidden = true; } }, 2000); setTimeout(() => clearInterval(t), 600000); }
      };
    }
  }
  $('cIn').focus();
}
async function chatSend() {
  const text = $('cIn').value.trim(); if (!text) return;
  $('cIn').value = ''; chatMsgs.push({ role: 'user', content: text }); chatMsgs.push({ role: 'assistant', content: 'Thinking…' }); chatPaint();
  const r = await api.chat(chatMsgs.slice(0, -1).map((m) => ({ role: m.role, content: m.content })));
  chatMsgs.pop();
  chatMsgs.push(r.ok ? { role: 'assistant', content: r.text, via: r.provider } : { role: 'assistant', content: r.error || 'Something went wrong.' });
  chatPaint(); saveChat();
}
async function openChatList() {
  curTitle = 'Earlier chats'; go('chats');
  const l = $('chList'); l.innerHTML = '';
  const g = document.createElement('div'); g.className = 'group'; l.appendChild(g);
  if (!chatList.length) { g.innerHTML = '<div class="pad hint">No earlier chats yet. When you start a new chat, the old one is kept here.</div>'; return; }
  chatList.forEach((c) => {
    const row = document.createElement('div'); row.className = 'row';
    row.innerHTML = `${mi('chat_bubble_outline')}<span class="t"><span class="l">${esc(c.title)}</span><small>${esc(new Date(c.at).toLocaleString())} · ${c.n} messages</small></span><button class="iconbtn" data-del="${esc(c.id)}" title="Delete this chat" aria-label="Delete this chat"><i class="mi">delete_outline</i></button>`;
    row.onclick = async (e) => {
      const del = e.target.closest('[data-del]');
      if (del) { chatList = await api.chatsDelete(del.dataset.del); return openChatListRefresh(); }
      const r = await api.chatsOpen(c.id); if (!r.ok) return;
      chatMsgs = r.msgs; chatList = r.list; back(); chatPaint();
    };
    g.appendChild(row);
  });
}
function openChatListRefresh() { stack.pop(); scrolls.pop(); return openChatList(); }
$('cHist').onclick = openChatList;
$('askBtn').onclick = openChat;
$('cSend').onclick = chatSend;
$('cIn').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); chatSend(); } });
api.onGotoChat(openChat);

// ---- Pairing ----
$('code').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase(); });
$('pairBtn').onclick = async () => {
  const code = $('code').value.trim(); if (!code) return;
  $('pairMsg').textContent = 'Looking for the phone…';
  let r; try { r = await api.pair(code, $('addr').value.trim()); } catch (e) { r = { ok: false, error: 'Something went wrong: ' + (e && e.message || e) }; }
  if (r.ok) { st = r.state; $('code').value = ''; $('pairMsg').textContent = 'Paired with ' + r.name + '.'; render(); } else $('pairMsg').textContent = r.error;
};
let qrTimer = null;
$('qrBtn').onclick = async () => {
  const box = $('qrBox');
  if (!box.hidden) { box.hidden = true; clearInterval(qrTimer); api.pairStop(); return; }
  const r = await api.pairStart();
  if (!r.ok) { box.hidden = false; box.innerHTML = `<div class="hint">${esc(r.error || 'Could not start.')}</div>`; return; }
  box.hidden = false;
  box.innerHTML = `${r.qr ? `<img src="${r.qr}" alt="QR code">` : '<div class="hint">The picture could not be drawn on this PC. Use the code below instead.</div>'}<div class="code">${esc(r.code)}</div><div class="hint">On the phone: Diablo → Devices → Add a phone → <b>Scan a QR code</b>. No camera? Choose Enter a code and type the code above. It works for three minutes.</div>`;
  const before = (st && st.phones ? st.phones.length : 0); const until = Date.now() + 180000;
  clearInterval(qrTimer);
  qrTimer = setInterval(async () => {
    st = await api.state();
    if (st.phones.length > before) { clearInterval(qrTimer); box.hidden = true; $('pairMsg').textContent = 'Paired.'; render(); }
    else if (Date.now() > until) { clearInterval(qrTimer); box.hidden = true; }
  }, 1500);
};

$('chDir').onclick = async () => { st = await api.chooseReceive(); render(); };
$('openDir').onclick = () => api.openReceive();
$('sort').onchange = async (e) => { st = await api.setSort(e.target.checked); };
$('auto').onchange = async (e) => { st = await api.setAutoStart(e.target.checked); render(); };
$('addRoot').onclick = async () => { st = await api.addRoot(); render(); };
$('forgetKeys').onclick = async () => { if (confirm('Forget the AI keys on this PC? You can get them from the phone again.')) { st = await api.clearKeys(); render(); } };

let samples = [];
api.onBusy((b) => {
  const bar = $('bar');
  if (b.state === 'idle') { bar.hidden = true; samples = []; return; }
  const now = Date.now(); samples.push([now, b.done || 0]); samples = samples.filter((x) => now - x[0] < 4000);
  if (!b.done) samples = [[now, 0]];
  let rate = 0; if (samples.length > 1) { const f = samples[0]; const l = samples[samples.length - 1]; rate = (l[1] - f[1]) / Math.max(0.2, (l[0] - f[0]) / 1000); }
  const left = rate > 0 && b.size ? Math.max(0, Math.ceil((b.size - b.done) / rate)) : 0;
  b.rate = rate; b.left = left;
  bar.hidden = false;
  const verb = b.state === 'sending' ? 'Sending' : 'Receiving';
  $('barText').textContent = `${verb} ${b.name || ''}${b.total > 1 ? ` (${b.index}/${b.total})` : ''}${b.size ? ' · ' + Math.min(100, Math.round((b.done / b.size) * 100)) + '%' : ''}${b.rate > 1024 ? ' · ' + (b.rate / 1048576).toFixed(1) + ' MB/s' : ''}${b.left ? ' · ' + (b.left > 90 ? Math.ceil(b.left / 60) + ' min' : b.left + ' s') + ' left' : ''}`;
  $('barFill').style.width = b.size ? Math.min(100, (b.done / b.size) * 100) + '%' : '30%';
});
api.onRecent(async () => { st = await api.state(); if (page() === 'home') render(); });

// Drag files onto the window: send to the phone you last pointed at (or the only one).
let depth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; $('drop').hidden = false; });
window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault(); depth = 0; $('drop').hidden = true;
  const files = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  if (!files.length) return;
  const pid = st.phones.length === 1 ? st.phones[0].pid : target;
  if (!pid) return showSendTo(files);
  if (files.length) { const r = await api.sendPaths(pid, files); const m = $('msg-' + pid); if (m) m.textContent = r.queued ? `Phone not reachable. ${r.queued} waiting.` : r.ok ? `Sent ${r.sent} file${r.sent === 1 ? '' : 's'}.` : r.error; }
});

$('explorer').onchange = async (e) => { st = await api.setExplorer(e.target.checked); render(); };
$('clipOn').onchange = async (e) => { st = await api.setClip(e.target.checked); render(); };
$('fwBtn2').onclick = async () => { const r = await api.allowFirewall(); st = r.state; render(); };
$('diagBtn').onclick = async () => {
  const box = $('diag'); box.hidden = false; box.textContent = 'Checking… about 10 seconds.';
  const steps = await api.diagnose($('addr').value.trim());
  box.innerHTML = steps.map((s) => `<div class="step ${s.ok ? 'ok' : 'bad'}"><b>${s.ok ? '✓' : '✗'} ${esc(s.label)}</b><div class="small">${esc(s.detail)}</div>${s.fix ? `<div class="hint">${esc(s.fix)}</div>` : ''}</div>`).join('');
  st = await api.state(); render();
};
$('fwBtn').onclick = async () => { const r = await api.allowFirewall(); st = r.state; render(); };
$('updBtn').onclick = async () => { st = await api.checkUpdate(); render(); };
$('dlBtn').onclick = () => api.openInstaller();
// Esc and the mouse "back" button go back one step, like the arrow.
// One small refresh icon (and F5) on every page that has information to update; it keeps the scroll position.
let refreshing = false;
async function refreshPage() {
  if (refreshing) return; refreshing = true;
  const sc = $('scroll'); const at = sc.scrollTop; const b = $('topRef'); b.classList.add('spin');
  try {
    const pg = page();
    if (pg === 'home') { st = await api.state(); render(); }
    else if (pg === 'sendto') { st = await api.state(); showSendTo(lastSend); }
    else if (pg === 'browse') await loadDir(browsing.path, true);
    else if (pg === 'notes') await loadSnap();
    else if (pg === 'find') { st = await api.state(); runFind(); }
    else if (pg === 'secure') await runSecure();
    else if (pg === 'engine') await paintEngine();
    else if (pg === 'builder') await paintBuilder();
  } catch (e) { /* the page keeps what it had */ }
  sc.scrollTop = at; b.classList.remove('spin'); refreshing = false;
}
$('topRef').onclick = refreshPage;
window.addEventListener('keydown', (e) => { if (e.key === 'F5' || (e.ctrlKey && e.key.toLowerCase() === 'r')) { e.preventDefault(); if (page() !== 'chat') refreshPage(); } });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('back').hidden) { e.preventDefault(); $('back').click(); } });
window.addEventListener('mouseup', (e) => { if (e.button === 3 && !$('back').hidden) { e.preventDefault(); $('back').click(); } });

(async () => { st = await api.state(); show('home'); render(); setInterval(async () => { st = await api.state(); }, 30000); })();

// ---- Search, protection, night jobs ----
let ftimer = null;
async function runFind() {
  const q = $('fq').value.trim(); const list = $('fList'); list.innerHTML = '';
  const r = await api.searchFiles(q);
  const i = r.info || {};
  $('fInfo').textContent = !i.at ? 'The search memory is still being built. Results appear as it fills.' : q ? (r.results.length ? '' : 'Nothing found.') : `Remembers ${i.files.toLocaleString()} files and ${i.docs} phone notes. Type to search.`;
  const g = document.createElement('div'); g.className = 'group';
  r.results.forEach((x) => {
    const el = document.createElement('div'); el.className = 'item click';
    const meta = x.path ? esc(x.path) : esc((x.kind === 'task' ? 'Task' : 'Note') + (x.from ? ' from ' + x.from : ''));
    el.innerHTML = `${mi(x.kind === 'folder' ? 'folder' : x.path ? 'description' : x.kind === 'task' ? 'check_circle' : 'edit_note')}<span class="t">${esc(x.name)}<small>${meta}${x.snippet ? ' · ' + esc(x.snippet) : ''}${x.hit === 'text' ? ' · found inside' : ''}</small></span>`;
    if (x.path) { el.onclick = () => api.openPath(x.path); const b = document.createElement('button'); b.className = 'quiet'; b.textContent = 'Show'; b.onclick = (e) => { e.stopPropagation(); api.showItem(x.path); }; el.appendChild(b); }
    g.appendChild(el);
  });
  if (r.results.length) list.appendChild(g);
}
$('findBtn').onclick = () => { curTitle = 'Search'; go('find'); action('Rebuild', async () => { $('fInfo').textContent = 'Rebuilding… this can take a few minutes.'; const r = await api.reindex(); if (r.state) st = r.state; runFind(); }); $('fq').focus(); runFind(); };
$('fq').addEventListener('input', () => { clearTimeout(ftimer); ftimer = setTimeout(runFind, 200); });
$('secBtn').onclick = () => { curTitle = 'Protection'; go('secure'); return runSecure(); };
async function runSecure() {
  $('sList').innerHTML = ''; $('sInfo').textContent = 'Looking… a few seconds.';
  const rows = await api.protection();
  $('sInfo').textContent = rows.every((r) => r.ok) ? 'All good.' : 'Some things to look at:';
  const g = document.createElement('div'); g.className = 'group';
  rows.forEach((r) => { const el = document.createElement('div'); el.className = 'item'; el.innerHTML = `${mi(r.ok ? 'check_circle' : 'error_outline')}<span class="t">${esc(r.label)}<small>${esc(r.hint)}</small></span>`; g.appendChild(el); });
  $('sList').appendChild(g);
  for (const p of (st.phones || []).filter((x) => x.kind !== 'pc')) {
    const h = document.createElement('h2'); h.textContent = p.name; $('sList').appendChild(h);
    const gp = document.createElement('div'); gp.className = 'group'; $('sList').appendChild(gp);
    gp.innerHTML = '<div class="pad hint">Asking the phone…</div>';
    const r = await api.phoneGuard(p.pid); const G = r.guard; const rows2 = [];
    if (!r.ok) rows2.push([false, 'Could not reach ' + p.name, r.error || 'Open Diablo on the phone.']);
    else if (r.off) rows2.push([false, 'Sharing is switched off on the phone', 'Turn on “Let my computer see notes, tasks and alarms” in Devices on the phone.']);
    else if (!G) rows2.push([false, 'No security report from the phone yet', 'Update Diablo on the phone, open it once, and switch on the Device Guardian skill.']);
    else {
      rows2.push([!G.monitoring, G.monitoring ? 'Guardian is watching in the background' : 'Guardian background watch is off', G.monitoring ? 'Checked ' + new Date(G.at).toLocaleString() : 'Ask Diablo on the phone: “switch the Guardian watch on”. Last scan ' + new Date(G.at).toLocaleString()]);
      rows2[0][0] = !!G.monitoring;
      rows2.push([!(G.high || G.medium), (G.high || 0) + ' high and ' + (G.medium || 0) + ' medium risk apps out of ' + (G.scanned || 0), (G.high || G.medium) ? 'Scores come from permissions and are hints, not proof.' : 'Nothing unusual.']);
      (G.apps || []).forEach((a) => rows2.push([a.score < 25, a.name + ' (' + a.score + '/100)', (a.reasons || []).slice(0, 2).join('; ')]));
      const names = (v) => (v || []).map((x) => (typeof x === 'string' ? x : x && x.name) || '').filter(Boolean);
      const sp = [].concat(names(G.accessibility).map((n) => n + ' (accessibility)'), names(G.admins).map((n) => n + ' (device admin)'), names(G.listeners).map((n) => n + ' (reads notifications)'));
      rows2.push([!sp.length, sp.length ? 'Special access given to apps' : 'No special access given to other apps', sp.join(', ')]);
    }
    gp.innerHTML = '';
    rows2.forEach(([ok, label, hint]) => { const el = document.createElement('div'); el.className = 'item'; el.innerHTML = `${mi(ok ? 'check_circle' : 'error_outline')}<span class="t">${esc(label)}<small>${esc(hint)}</small></span>`; gp.appendChild(el); });
  }
}
$('pcmdOn').onchange = async (e) => { st = await api.setPhoneCmds(e.target.checked); };
$('remoteOn').onchange = async (e) => { st = await api.setRemoteOn(e.target.checked); };
$('clipShareOn').onchange = async (e) => { st = await api.setClipShare(e.target.checked); };
$('dailyX').onclick = async () => { st = await api.dailySeen(); render(); };
$('quietBtn').onclick = async () => { const on = !st.quiet; await api.quietAll(on); st = await api.state(); render(); };
$('copiesBtn').onclick = async () => {
  const box = $('copies'); if (!box.hidden) { box.hidden = true; return; }
  const l = await api.clipList(); box.hidden = false;
  box.innerHTML = l.length ? l.map((x, i) => `<button class="row" data-c="${i}"><span class="t"><span class="l">${esc(x.text.slice(0, 80))}</span><span class="h">${esc(x.from)} · ${new Date(x.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · tap to copy again</span></span></button>`).join('') : 'Nothing copied yet.';
  box.onclick = async (e) => { const b = e.target.closest('[data-c]'); if (b) { await api.clipCopy(b.dataset.c); $('copiesH').textContent = 'Copied again.'; } };
};
$('myName').onchange = async (e) => { st = await api.setMyName(e.target.value); render(); };
$('nsOn').onchange = async (e) => { st = await api.setNightShift(e.target.checked); };
// ---- Local AI: Diablo's own engine, optional download, with a PC check and a model list ----
let engTimer = null;
const mb = (n) => (n >= 1024 ? (n / 1024).toFixed(1) + ' GB' : n + ' MB');
async function paintEngine() {
  clearTimeout(engTimer);
  let o; try { o = await api.engineOverview(); } catch (e) { return; }
  if (page() !== 'engine') return;
  const lvl = { good: 'check_circle', slow: 'warning', poor: 'error_outline' }[o.check.level];
  $('eCheck').innerHTML = '<div class="item">' + mi(lvl) + '<span class="t">' + esc(o.check.headline) + (o.check.reasons.length ? '<small>' + o.check.reasons.map(esc).join('<br>') + '</small>' : '') + '</span></div>';
  const j = o.job; const busyEngine = j && j.what === 'engine';
  $('eEng').innerHTML = busyEngine
    ? '<div class="item">' + mi('downloading') + '<span class="t">' + esc(j.msg) + ' ' + j.pct + '%<small>Your progress is saved if you stop.</small></span><button class="pill" data-cancel="1">Stop</button></div>'
    : o.engine.installed
      ? '<div class="item">' + mi('check_circle') + '<span class="t">The engine is ready<small>Version ' + esc(o.engine.version || '') + '</small></span></div>'
      : '<button class="row" data-engine="1">' + mi('download') + '<span class="t"><span class="l">Get the engine</span><span class="h">About 25 MB, one time. Diablo\'s program for running the AI on this PC. Needed before a model works.</span></span></button>';
  $('eNote').textContent = 'A model is the AI itself. Bigger models are cleverer but slower and need more memory. Diablo picks a small one for quick questions and a bigger one for hard ones. Nothing here is downloaded unless you press its button.';
  $('eList').innerHTML = o.models.map((m) => {
    const mine = j && j.what === 'model:' + m.id; const warn = m.fit.level !== 'good';
    const act = mine ? '<button class="pill" data-cancel="1">Stop</button>' : m.installed ? '<button class="pill" data-rm="' + m.id + '">Remove</button>' : '<button class="pill" data-get="' + m.id + '"' + (j ? ' disabled' : '') + '>Download</button>';
    return '<div class="item">' + mi(m.installed ? 'check_circle' : 'psychology') + '<span class="t">' + esc(m.name) + ' · ' + mb(m.sizeMB) + '<small>' + esc(m.about) + '<br>Good for: ' + esc(m.good) + '<br>' + (warn ? '⚠ ' : '') + esc(m.fit.note) + (mine ? '<br><b>Downloading ' + j.pct + '%</b>' : '') + '</small></span>' + act + '</div>';
  }).join('');
  if (j) engTimer = setTimeout(paintEngine, 1500);
}
$('engine').onclick = async (e) => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.cancel) await api.engineCancel();
  else if (t.dataset.engine) await api.engineInstall();
  else if (t.dataset.rm) { if (!confirm('Remove this model from this PC?')) return; await api.engineRemoveModel(t.dataset.rm); }
  else if (t.dataset.get) {
    const o = await api.engineOverview(); const m = o.models.find((x) => x.id === t.dataset.get);
    if (o.check.level === 'poor' && !confirm(o.check.headline + '\n\nDownload ' + m.name + ' (' + mb(m.sizeMB) + ') anyway?')) return;
    await api.engineGetModel(t.dataset.get);
  }
  paintEngine();
};
api.engineOverview().then((r) => { $('localHint').textContent = r.engine.installed && r.models.some((m) => m.installed) ? 'Ready. Diablo uses it when no online AI can be reached.' : 'Diablo\'s own AI, running on this PC. Optional: nothing is downloaded until you choose.'; }).catch(() => {});

// ---- Builder ----
let bdChanging = null; let bdView = null; let bdTimer = null; let bdStatus = ''; let bdNote = '';
const bdWords = { working: 'Working', checking: 'Being checked on GitHub', passed: 'Passed its checks', failed: 'Failed its checks', merged: 'Put into Diablo', stopped: 'Stopped' };
api.onBuilderStatus((t) => { bdStatus = t; const el = $('bdLive'); if (el) el.textContent = t; });
async function paintBuilder(view) {
  clearTimeout(bdTimer);
  if (page() !== 'builder') return;
  const v = bdView = view || await api.builderView();
  if (v.result && v.result.error) bdNote = v.result.error; else if (v.result && v.result.ok === false) bdNote = ''; 
  const box = $('bdBody');
  let h = '';
  if (!v.connected) {
    h += '<div class="group pad"><div>GitHub is not connected on this PC.</div><div class="hint">First connect GitHub in the phone app (Menu &gt; Builder). Then press the button below and tap Allow on the phone. Your AI keys and the GitHub token come over together, only to this PC, and stay locked to this Windows account.</div>' +
      ((st.phones || []).filter((p) => p.kind !== 'pc').map((p) => `<button class="primary" data-ask="${esc(p.pid)}">Get access from ${esc(p.name)}</button>`).join(' ') || '<div class="hint">No phone is paired yet.</div>') + '</div>';
  } else {
    h += `<div class="group pad"><div class="small">GitHub: connected as ${esc(v.login || 'umarcagel')}${v.hasKeys ? '' : ' · no AI keys yet'}</div>` +
      (v.hasKeys ? '' : '<div class="hint">Get the AI keys from a phone first (Menu on the PC chat, or press the button in Ask Diablo).</div>') +
      `<div class="cmdrow"><input id="bdModel" value="${esc(v.model)}" spellcheck="false" placeholder="AI model for code"><button class="quiet" id="bdModelSave">Save model</button></div></div>`;
    h += '<h2>Make a new web app</h2><div class="group pad"><input id="bdTitle" placeholder="Name" maxlength="60"><textarea id="bdReq" rows="3" placeholder="What should it do?"></textarea><button class="primary" id="bdNew"' + (v.busy || !v.hasKeys ? ' disabled' : '') + '>Make it</button></div>';
    h += '<h2>Change Diablo itself</h2><div class="group pad"><div class="hint">Written on a separate branch, checked by tests. It goes into Diablo only after you say yes here.</div><input id="bdSTitle" placeholder="Short name" maxlength="60"><textarea id="bdSReq" rows="3" placeholder="What should change?"></textarea><button class="primary" id="bdSelf"' + (v.busy || !v.hasKeys ? ' disabled' : '') + '>Write the change</button></div>';
  }
  h += '<div class="hint" id="bdLive">' + esc(bdStatus) + '</div>' + (bdNote ? '<div class="hint">' + esc(bdNote) + '</div>' : '');
  if (v.projects.length) {
    h += '<h2>Projects</h2>';
    h += v.projects.map((p) => `<div class="group pad" data-id="${esc(p.id)}"><div><b>${esc(p.title)}</b> <span class="small">${p.kind === 'self' ? 'change to Diablo' : 'web app'} · ${esc(bdWords[p.state] || p.state)}${p.tries ? ' · ' + p.tries + ' fix' + (p.tries === 1 ? '' : 'es') : ''}</span></div>` +
      (p.message ? `<div class="hint">${esc(p.message)}</div>` : '') + (p.pages ? `<div class="hint">${esc(p.pages)}</div>` : '') +
      '<div class="cmdrow">' +
      (p.state === 'checking' || (p.state === 'passed' && p.merging) ? '<button class="quiet" data-a="adv">Check now</button>' : '') +
      (p.kind === 'self' && p.state === 'passed' && !p.merging ? '<button class="primary" data-a="merge">Put it into Diablo</button>' : '') +
      (p.kind === 'app' && p.state !== 'stopped' ? '<button class="quiet" data-a="chg">Change it</button><button class="quiet" data-a="pub">Web address</button>' : '') +
      (p.state !== 'merged' && p.state !== 'stopped' ? '<button class="quiet" data-a="stop">Stop</button>' : '') + '</div>' +
      (bdChanging === p.id ? '<textarea class="bdChg" rows="3" placeholder="What should change in this app?"></textarea><button class="primary" data-a="chgGo">Make the change</button>' : '') + '</div>').join('');
  }
  if (v.needs.length) h += '<h2>For Claude</h2><div class="group pad">' + v.needs.map((n) => `<div class="hint">${esc(n.text)}</div>`).join('') + '</div>';
  if (v.connected) h += '<div class="group"><button class="row danger" id="bdOff"><i class="mi">link_off</i><span class="t"><span class="l">Disconnect GitHub from this PC</span><span class="h">Projects and repositories are kept.</span></span></button></div>';
  box.innerHTML = h;
  if (v.projects.some((p) => (p.state === 'checking' || (p.state === 'passed' && p.merging)) && !v.busy)) bdTimer = setTimeout(async () => { if (page() === 'builder') paintBuilder(await api.builderAdvanceAll()); }, 30000);
}
$('builder').onclick = async (e) => {
  const t = e.target.closest('button'); if (!t) return;
  const card = t.closest('[data-id]'); const id = card && card.dataset.id;
  const run = async (fn) => { bdNote = ''; bdStatus = 'Working…'; document.querySelectorAll('#builder button').forEach((b) => { b.disabled = true; }); const r = await fn(); bdStatus = ''; paintBuilder(r); };
  if (t.dataset.ask) { const r = await api.requestKeys(t.dataset.ask); bdNote = r.ok ? 'Now tap Allow on the phone. This page updates when it arrives.' : (r.error || 'Could not reach the phone.'); paintBuilder(); if (r.ok) bdTimer = setTimeout(function w() { if (page() !== 'builder') return; api.builderView().then((v) => { if (v.connected) { bdNote = ''; paintBuilder(v); } else bdTimer = setTimeout(w, 3000); }); }, 3000); return; }
  if (t.id === 'bdModelSave') return paintBuilder(await api.builderModel($('bdModel').value));
  if (t.id === 'bdNew') { const ti = $('bdTitle').value.trim(); const rq = $('bdReq').value.trim(); if (!ti || !rq) { bdNote = 'Give it a name and say what it should do.'; return paintBuilder(); } return run(() => api.builderNew(ti, rq)); }
  if (t.id === 'bdSelf') { const ti = $('bdSTitle').value.trim(); const rq = $('bdSReq').value.trim(); if (!ti || !rq) { bdNote = 'Give it a short name and say what should change.'; return paintBuilder(); } return run(() => api.builderSelf(ti, rq)); }
  if (t.id === 'bdOff') { if (!confirm('Disconnect GitHub from this PC? Projects and repositories are kept.')) return; return paintBuilder(await api.builderDisconnect()); }
  if (!id) return;
  if (t.dataset.a === 'adv') return run(() => api.builderAdvance(id));
  if (t.dataset.a === 'merge') return run(() => api.builderMerge(id));
  if (t.dataset.a === 'pub') return run(() => api.builderPublish(id));
  if (t.dataset.a === 'stop') { if (!confirm('Stop this project? Its files stay on GitHub.')) return; return run(() => api.builderStop(id)); }
  if (t.dataset.a === 'chg') { bdChanging = bdChanging === id ? null : id; return paintBuilder(bdView); }
  if (t.dataset.a === 'chgGo') { const rq = card.querySelector('.bdChg').value.trim(); if (!rq) return; bdChanging = null; return run(() => api.builderChange(id, rq)); }
};
$('builderBtn').onclick = () => { curTitle = 'Builder'; go('builder'); return paintBuilder(); };
$('localBtn').onclick = () => { curTitle = 'Local AI'; go('engine'); return paintEngine(); };
$('nsBtn').onclick = async () => { $('nsHint').textContent = 'Working… this can take a while'; const r = await api.runNightShift(); $('nsHint').textContent = (r.lines || []).join(' '); };
$('tidyOn').onchange = async (e) => { st = await api.setTidy(e.target.checked); };
$('repOn').onchange = async (e) => { st = await api.setReport(e.target.checked); };
$('nightBtn').onclick = async () => { $('nightBtn').disabled = true; st = await api.runNight(); $('nightBtn').disabled = false; render(); };

async function meterRefresh() {
  try {
    const { s, speed, icon } = await api.meterGet();
    if (document.activeElement !== $('meterIcon')) $('meterIcon').checked = !!icon;
    const B = (n) => { n = n || 0; return n < 1024 ? Math.round(n) + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(n < 1.05e7 ? 1 : 0) + ' MB' : (n / 1073741824).toFixed(2) + ' GB'; };
    $('meterLive').textContent = '\u2193 ' + B(speed.down) + '/s   \u2191 ' + B(speed.up) + '/s';
    const rows = [['Today', s.today], ['Yesterday', s.yesterday], ['Last 7 days', s.d7], ['Last 30 days', s.d30], ['Last 6 months', s.m6], ['Last year', s.y1]];
    $('meterRows').innerHTML = rows.map(([n, v]) => `<div class="row"><span class="t"><span class="l">${n}</span><span class="small">\u2193 ${B(v.down)}  \u2191 ${B(v.up)}</span></span><b>${B(v.total)}</b></div>`).join('') + `<div class="row"><span class="t"><span class="l">Daily average (30 days)</span></span><b>${B(s.avg)}</b></div>`;
    $('meterPlan').textContent = s.plan ? `Plan: ${B(s.plan.used)} of ${B(s.plan.limit)} (${s.plan.percent}%), ${s.plan.daysLeft} days left. ` + (s.plan.willPass ? 'At this pace you will pass it (about ' + B(s.plan.projected) + ').' : 'At this pace about ' + B(s.plan.projected) + '.') : 'No data limit set. Counting everything this PC sends and receives, from the day Diablo PC was installed.';
  } catch (e) { /* ignore */ }
}
$('meterIcon').onchange = (e) => api.meterIcon(e.target.checked);
$('planSave').onclick = async () => { const gb = Number($('planGb').value) || 0; await api.meterPlan({ limit: gb * 1073741824, period: 'month', day: 1 }); meterRefresh(); };
meterRefresh(); setInterval(() => { if (!document.hidden) meterRefresh(); }, 5000);
