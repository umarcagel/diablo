'use strict';
const $ = (id) => document.getElementById(id);
const api = window.diablo;
let st = null; let target = null; let browsing = { pid: '', path: '', stack: [] };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const size = (n) => (n > 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.round(n / 1024) + ' KB' : n + ' B');

function render() {
  $('ver').textContent = st.version;
  $('dir').textContent = st.receiveDir || 'Not chosen yet';
  $('sort').checked = st.sort; $('forgetKeys').hidden = !st.hasKeys; $('auto').checked = st.autoStart;
  const ph = $('phones');
  ph.innerHTML = st.phones.length ? '' : '<p class="hint">No phone yet. Add one below.</p>';
  st.phones.forEach((p) => {
    const d = document.createElement('div'); d.className = 'card';
    d.innerHTML = `<div><span class="dot" id="dot-${p.pid}"></span><span class="name">${esc(p.name)}</span> <span class="small" id="info-${p.pid}">checking…</span></div>${p.waiting ? `<div class="small">${p.waiting} file${p.waiting === 1 ? '' : 's'} waiting to be sent</div>` : ''}
      <div class="row"><button data-a="send">Send files</button><button data-a="folder">Send folder</button><button data-a="look">Look in its files</button><button data-a="notes">Notes &amp; tasks</button></div><div class="row"><input id="cmd-${p.pid}" placeholder="Say or open on the phone"><button data-a="say">Say</button><button data-a="openapp">Open app</button><button data-a="clip">Send clipboard</button><button data-a="ring">Ring</button><button data-a="rm">Remove</button></div>
      <div class="small" id="msg-${p.pid}"></div>`;
    d.addEventListener('click', (e) => { const a = e.target.dataset && e.target.dataset.a; if (a) act(p, a); });
    d.addEventListener('mouseenter', () => { target = p.pid; });
    ph.appendChild(d);
    check(p.pid);
  });
  const rc = $('recent');
  rc.innerHTML = st.recent.slice(0, 8).map((r, i) => `<div class="item"><div class="grow">${esc(r.name)}</div><button data-i="${i}">Show</button></div>`).join('');
  rc.onclick = (e) => { const i = e.target.dataset && e.target.dataset.i; if (i !== undefined) api.showItem(st.recent[i].path); };
  $('roots').innerHTML = (st.roots || []).map((r, i) => `<div class="item"><div class="grow">${esc(r)}</div><button data-i="${i}">Stop sharing</button></div>`).join('');
  $('roots').onclick = async (e) => { const i = e.target.dataset && e.target.dataset.i; if (i !== undefined) { st = await api.removeRoot(st.roots[i]); render(); } };
}

async function check(pid) {
  const r = await api.check(pid);
  const dot = $('dot-' + pid); const info = $('info-' + pid);
  if (!dot) return;
  dot.classList.toggle('on', !!r.ok);
  info.textContent = r.ok ? (r.bat >= 0 ? `online · battery ${r.bat}%${r.chg ? ' (charging)' : ''}` : 'online') : 'not found on this network';
}

async function act(p, a) {
  const msg = $('msg-' + p.pid);
  const say = (t) => { msg.textContent = t; };
  if (a === 'send' || a === 'folder') {
    const r = await (a === 'send' ? api.pickAndSend(p.pid) : api.pickFolderAndSend(p.pid));
    say(r.total === 0 ? '' : r.queued ? `Phone not reachable. ${r.queued} waiting, will send when it is back.` : r.ok ? `Sent ${r.sent} file${r.sent === 1 ? '' : 's'}.` : r.error);
  } else if (a === 'ring') { const r = await api.ring(p.pid); say(r.ok ? 'Ringing the phone.' : (r.error || 'Could not ring.')); }
  else if (a === 'rm') { if (confirm('Remove ' + p.name + '? You can pair again later.')) { st = await api.removePhone(p.pid); render(); } }
  else if (a === 'look') openBrowse(p);
  else if (a === 'notes') openNotes(p);
  else if (a === 'say' || a === 'openapp') {
    const t = $('cmd-' + p.pid).value.trim(); if (!t) return say('Type what to say, or the name of an app.');
    const r = await api.command(p.pid, a, t); say(r.ok ? 'Sent. It works while Diablo is open on the phone.' : (r.error || 'Could not send.'));
  }
}

async function openBrowse(p) { browsing = { pid: p.pid, name: p.name, path: '', stack: [] }; $('home').hidden = true; $('browse').hidden = false; await loadDir(''); }
async function loadDir(path) {
  $('bTitle').textContent = 'Looking…';
  const r = await api.browse(browsing.pid, path);
  if (!r.ok) { $('bTitle').textContent = browsing.name; $('bList').innerHTML = `<p class="hint">${esc(r.error || 'Could not open.')}${r.unreachable ? '' : ''}</p>`; return; }
  browsing.path = path;
  $('bTitle').textContent = path ? path.split(/[\\/]/).slice(-2).join('/') : browsing.name + ' — shared folders';
  $('bList').innerHTML = r.entries.length ? '' : '<p class="hint">Nothing here.</p>';
  r.entries.forEach((en) => {
    const d = document.createElement('div'); d.className = 'item' + (en.d ? ' dir' : '');
    d.innerHTML = `<div class="grow">${en.d ? '📁 ' : ''}${esc(en.n)}</div>` + (en.d ? '' : `<span class="small">${size(en.s)}</span><button>Get</button>`);
    if (en.d) d.onclick = () => { browsing.stack.push(path); loadDir(en.p); };
    else d.querySelector('button').onclick = async (e) => { e.target.textContent = '…'; const g = await api.download(browsing.pid, en.p, en.n); e.target.textContent = g.ok ? 'Saved ✓' : 'Failed'; if (!g.ok) e.target.title = g.error || ''; };
    $('bList').appendChild(d);
  });
}
$('back').onclick = () => { if (browsing.stack.length) loadDir(browsing.stack.pop()); else { $('browse').hidden = true; $('home').hidden = false; } };

// ---- Notes, tasks and alarms of the phone ----
let nt = { pid: '', name: '', tab: 'notes', data: null, edit: null };
async function openNotes(p) { nt = { pid: p.pid, name: p.name, tab: 'notes', data: null, edit: null }; $('home').hidden = true; $('notes').hidden = false; await loadSnap(); }
async function loadSnap() {
  $('nTitle').textContent = nt.name; $('nInfo').textContent = 'Loading…'; $('nBody').innerHTML = '';
  const r = await api.snap(nt.pid);
  if (!r.ok) { $('nInfo').textContent = r.error || 'Could not load.'; return; }
  nt.data = r; paintNotes();
}
function ago(ms) { if (!ms) return 'not yet saved by the phone — open Diablo on the phone once'; const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : new Date(ms).toLocaleString(); }
async function push(payload, okText) {
  const r = await api.change(nt.pid, payload);
  $('nInfo').textContent = r.ok ? okText : (r.error || 'Could not send.');
  return r.ok;
}
function paintNotes() {
  const d = nt.data; const body = $('nBody');
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === nt.tab));
  $('nInfo').textContent = d.off ? 'Sharing is switched off on the phone (My other phone → Let my computer see notes, tasks and alarms).' : 'Phone last updated its list ' + ago(d.at) + '. Changes you make are applied when Diablo is open on the phone.';
  body.innerHTML = '';
  if (d.off) return;
  if (nt.tab === 'notes') {
    if (nt.edit) {
      const n = nt.edit;
      body.innerHTML = '<textarea id="nText"></textarea><div class="row"><button class="primary" id="nSave">Save</button><button id="nCancel">Cancel</button></div>';
      $('nText').value = n.text || '';
      $('nCancel').onclick = () => { nt.edit = null; paintNotes(); };
      $('nSave').onclick = async () => {
        const text = $('nText').value;
        const ok = n.id ? await push({ kind: 'noteedit', id: n.id, text, base: n.at }, 'Saved. The phone keeps both versions if the note changed there meanwhile.') : await push({ kind: 'note', title: '', text }, 'Note sent to the phone.');
        if (ok) { nt.edit = null; paintNotes(); }
      };
      return;
    }
    const add = document.createElement('button'); add.className = 'primary'; add.textContent = 'New note'; add.onclick = () => { nt.edit = { id: '', text: '' }; paintNotes(); }; body.appendChild(add);
    (d.notes || []).forEach((n) => {
      const el = document.createElement('div'); el.className = 'item click';
      el.innerHTML = `<div class="t"><div>${esc(n.title || (n.text || '').split('\n')[0] || 'Empty note')}</div><small>${esc((n.text || '').replace(/\s+/g, ' ').slice(0, 90))}</small></div>`;
      el.onclick = () => { nt.edit = n; paintNotes(); }; body.appendChild(el);
    });
  } else if (nt.tab === 'tasks') {
    body.innerHTML = '<div class="row"><input id="tNew" placeholder="New task"><button class="primary" id="tAdd">Add</button></div>';
    $('tAdd').onclick = async () => { const t = $('tNew').value.trim(); if (!t) return; if (await push({ kind: 'task', title: t }, 'Task sent to the phone.')) { $('tNew').value = ''; (nt.data.tasks = nt.data.tasks || []).unshift({ id: '', title: t, done: false }); paintNotes(); } };
    (d.tasks || []).forEach((t) => {
      const el = document.createElement('div'); el.className = 'item';
      el.innerHTML = `<div class="t">${esc(t.title)}${t.due ? `<small>due ${esc(t.due)}</small>` : ''}</div>${t.id ? '<button>Done</button>' : ''}`;
      const b = el.querySelector('button'); if (b) b.onclick = async () => { if (await push({ kind: 'taskdone', id: t.id }, 'Marked done on the phone.')) { nt.data.tasks = nt.data.tasks.filter((x) => x !== t); paintNotes(); } };
      body.appendChild(el);
    });
  } else {
    body.innerHTML = '<div class="row"><input id="aTime" type="time" value="07:00"><input id="aLabel" placeholder="Label (optional)"><select id="aRep"><option value="none">Once</option><option value="daily">Every day</option><option value="weekdays">Weekdays</option></select><button class="primary" id="aAdd">Add</button></div>';
    $('aAdd').onclick = async () => { if (await push({ kind: 'alarm', time: $('aTime').value, title: $('aLabel').value.trim(), repeat: $('aRep').value }, 'Alarm sent to the phone.')) { $('aLabel').value = ''; } };
    (d.alarms || []).forEach((a) => {
      const el = document.createElement('div'); el.className = 'item';
      el.innerHTML = `<div class="t">${esc(a.time)} ${a.on ? '' : '(off)'}<small>${esc([a.label, a.repeat && a.repeat !== 'none' ? a.repeat : ''].filter(Boolean).join(' · '))}</small></div><button>Delete</button>`;
      el.querySelector('button').onclick = async () => { if (await push({ kind: 'alarmdel', id: a.id }, 'Alarm removed on the phone.')) { nt.data.alarms = nt.data.alarms.filter((x) => x !== a); paintNotes(); } };
      body.appendChild(el);
    });
  }
}
document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => { nt.tab = b.dataset.t; nt.edit = null; if (nt.data) paintNotes(); }; });
$('nRefresh').onclick = loadSnap;
$('nBack').onclick = () => { if (nt.edit) { nt.edit = null; paintNotes(); } else { $('notes').hidden = true; $('home').hidden = false; } };

// ---- Chat with the AI ----
let chatMsgs = [];
function chatPaint() {
  const log = $('cLog'); log.innerHTML = '';
  chatMsgs.forEach((m) => { const d = document.createElement('div'); d.className = 'msg ' + (m.role === 'user' ? 'u' : 'a'); d.textContent = m.content; if (m.via) { const s = document.createElement('small'); s.textContent = m.via; d.appendChild(s); } log.appendChild(d); });
  window.scrollTo(0, document.body.scrollHeight);
}
async function openChat() {
  $('home').hidden = true; $('browse').hidden = true; $('notes').hidden = true; $('chat').hidden = false;
  st = await api.state(); const k = $('cKeys');
  if (st.hasKeys) { k.hidden = true; }
  else {
    k.hidden = false;
    if (!st.phones.length) { k.textContent = 'Pair a phone first. Then Diablo can ask it for your AI keys.'; }
    else {
      k.innerHTML = '<div>To chat, this PC needs your AI keys. Diablo asks your phone, and sends nothing until you tap Allow on the phone.</div><div class="row"><button class="primary" id="kGet">Get keys from my phone</button></div><div id="kMsg" class="hint"></div>';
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
  chatPaint();
}
$('askBtn').onclick = openChat;
$('forgetKeys').onclick = async () => { if (confirm('Forget the AI keys on this PC? You can get them from the phone again.')) { st = await api.clearKeys(); render(); } };
$('cSend').onclick = chatSend;
$('cIn').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); chatSend(); } });
$('cClear').onclick = () => { chatMsgs = []; chatPaint(); };
$('cBack').onclick = () => { $('chat').hidden = true; $('home').hidden = false; };
api.onGotoChat(openChat);

$('pairBtn').onclick = async () => {
  const code = $('code').value.trim(); if (!code) return;
  $('pairMsg').textContent = 'Looking for the phone…';
  const r = await api.pair(code);
  if (r.ok) { st = r.state; $('code').value = ''; $('pairMsg').textContent = 'Paired with ' + r.name + '.'; render(); } else $('pairMsg').textContent = r.error;
};
$('chDir').onclick = async () => { st = await api.chooseReceive(); render(); };
$('openDir').onclick = () => api.openReceive();
$('sort').onchange = async (e) => { st = await api.setSort(e.target.checked); };
$('auto').onchange = async (e) => { st = await api.setAutoStart(e.target.checked); };
$('addRoot').onclick = async () => { st = await api.addRoot(); render(); };

api.onBusy((b) => {
  const bar = $('bar');
  if (b.state === 'idle') { bar.hidden = true; return; }
  bar.hidden = false;
  const verb = b.state === 'sending' ? 'Sending' : 'Receiving';
  $('barText').textContent = `${verb} ${b.name || ''}${b.total > 1 ? ` (${b.index}/${b.total})` : ''}${b.size ? ' · ' + Math.min(100, Math.round((b.done / b.size) * 100)) + '%' : ''}`;
  $('barFill').style.width = b.size ? Math.min(100, (b.done / b.size) * 100) + '%' : '30%';
});
api.onRecent(async () => { st = await api.state(); render(); });

// drag files onto the window → send to the phone you last pointed at (or the only one)
let depth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; $('drop').hidden = false; });
window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault(); depth = 0; $('drop').hidden = true;
  const pid = st.phones.length === 1 ? st.phones[0].pid : target;
  if (!pid) return;
  const files = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  if (files.length) { const r = await api.sendPaths(pid, files); const m = $('msg-' + pid); if (m) m.textContent = r.queued ? `Phone not reachable. ${r.queued} waiting.` : r.ok ? `Sent ${r.sent} file${r.sent === 1 ? '' : 's'}.` : r.error; }
});

(async () => { st = await api.state(); render(); setInterval(async () => { st = await api.state(); }, 30000); })();
