'use strict';
const $ = (id) => document.getElementById(id);
const api = window.diablo;
let st = null; let target = null; let browsing = { pid: '', path: '', stack: [] };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const size = (n) => (n > 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.round(n / 1024) + ' KB' : n + ' B');

function render() {
  $('ver').textContent = st.version;
  $('dir').textContent = st.receiveDir || 'Not chosen yet';
  $('sort').checked = st.sort; $('auto').checked = st.autoStart;
  const ph = $('phones');
  ph.innerHTML = st.phones.length ? '' : '<p class="hint">No phone yet. Add one below.</p>';
  st.phones.forEach((p) => {
    const d = document.createElement('div'); d.className = 'card';
    d.innerHTML = `<div><span class="dot" id="dot-${p.pid}"></span><span class="name">${esc(p.name)}</span> <span class="small" id="info-${p.pid}">checking…</span></div>${p.waiting ? `<div class="small">${p.waiting} file${p.waiting === 1 ? '' : 's'} waiting to be sent</div>` : ''}
      <div class="row"><button data-a="send">Send files</button><button data-a="folder">Send folder</button><button data-a="look">Look in its files</button><button data-a="clip">Send clipboard</button><button data-a="ring">Ring</button><button data-a="rm">Remove</button></div>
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
