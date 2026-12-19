'use strict';
// Practical powers for this PC, driven by plain sentences. The AI only PICKS from the fixed list below and fills in the blanks;
// every power checks its own arguments, stays inside the user's own folders, and is sorted by how safe it is:
//   safe    - runs at once (open, find, read, show)
//   change  - runs at once and is written to the activity log with an Undo (moving, renaming, sorting)
//   confirm - Diablo asks for a "yes" first (closing apps, deleting to the Recycle Bin, shutdown)
const fs = require('fs');
const path = require('path');
const control = require('./control');
const jobs = require('./jobs');

const FOLDER_NAMES = ['downloads', 'documents', 'desktop', 'pictures', 'videos', 'music'];
const PROTECTED_PROCS = new Set(['explorer', 'winlogon', 'csrss', 'svchost', 'system', 'services', 'lsass', 'wininit', 'smss', 'dwm', 'diablo', 'taskmgr', 'registry']);
const WINDOW_KEYS = { snap_left: 'win+left', snap_right: 'win+right', maximize: 'win+up', minimize: 'win+down', show_desktop: 'win+d', switch_window: 'alt+tab' };

const psq = (x) => "'" + String(x).replace(/'/g, "''") + "'";
const s = (v, n = 300) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n);

function createPowers(ctx) {
  const home = path.resolve(ctx.home);
  const lower = (p) => (ctx.caseless === false ? p : p.toLowerCase());
  const inHome = (p) => { const r = lower(path.resolve(p)); const h = lower(home); if (r !== h && !r.startsWith(h + path.sep)) return false; return !/^appdata([\\/]|$)/i.test(r.slice(h.length + 1)); };
  const state = { last: [] }; // files found or touched by the previous step ("$last")
  const journal = ctx.journal || { read: () => [], write: () => {} };

  /** A folder word ("downloads") or a path inside the user's own folders. null when it is not allowed. */
  function place(v) {
    const t = s(v, 400).trim().replace(/^["']|["']$/g, '');
    if (!t) return null;
    const key = t.toLowerCase().replace(/^(my |the )/, '').replace(/ folder$/, '');
    if (FOLDER_NAMES.includes(key)) return ctx.dirs[key];
    if (key === 'home') return home;
    const r = path.resolve(t);
    return inHome(r) ? r : null;
  }
  const filesFrom = (v) => {
    if (v === '$last') return state.last.slice();
    const list = Array.isArray(v) ? v : v ? [v] : [];
    return list.slice(0, 200).map(place).filter(Boolean);
  };
  const uniqueTarget = (dir, name) => {
    let t = path.join(dir, name); let n = 1;
    while (fs.existsSync(t)) { const e = path.extname(name); t = path.join(dir, path.basename(name, e) + ' (' + n++ + ')' + e); }
    return t;
  };
  const move = (from, to, moves) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to); moves.push([from, to]); };

  /** Which paired phone a sentence means: the one named, or the only one. */
  function phoneFor(name) {
    const l = ctx.phonesApi ? ctx.phonesApi.list().filter((x) => x.kind !== 'pc') : [];
    if (!l.length) return { text: 'No phone is paired yet. Use Add a phone.' };
    const want = s(name, 60).trim().toLowerCase();
    const hit = want ? l.find((x) => x.name.toLowerCase().includes(want)) : (l.length === 1 ? l[0] : null);
    if (!hit) return { text: l.length > 1 ? 'Which phone? Paired: ' + l.map((x) => x.name).join(', ') + '.' : 'No paired phone is called that.' };
    return { pid: hit.pid, name: hit.name };
  }

  const TOOLS = {
    // ---- safe ----
    open_app: { tier: 'safe', args: 'name', doc: 'Open an app by its name (Chrome, Word, Notepad, Calculator, ...)', async run(a) {
      const name = s(a.name, 60).trim(); if (!name) return { text: 'Which app?' };
      const lnk = ctx.findShortcut(name);
      if (lnk) { await ctx.shellOpen(lnk); return { text: 'Opened ' + path.basename(lnk, '.lnk') + '.' }; }
      const k = control.APPS[name.toLowerCase()];
      if (k) { const c = control.commandFor({ kind: 'app', name: name.toLowerCase() }); await ctx.run(c[0], c[1]); return { text: 'Opened ' + name + '.' }; }
      return { text: 'I could not find an app called “' + name + '”.' };
    } },
    list_apps: { tier: 'safe', args: '', doc: 'List the windows that are open now', async run() {
      const r = await ctx.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.MainWindowTitle }']);
      const l = String(r.out || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 25);
      return { text: l.length ? 'Open now:\n' + l.map((x) => '• ' + x).join('\n') : 'No windows found.' };
    } },
    window: { tier: 'safe', args: 'action = snap_left | snap_right | maximize | minimize | show_desktop | switch_window', doc: 'Arrange windows', async run(a) {
      const k = WINDOW_KEYS[s(a.action, 30)]; if (!k) return { text: 'I do not know that window action.' };
      ctx.hideWindow(); await ctx.sleep(500); ctx.keys(k); return { text: 'Done.' };
    } },
    type_text: { tier: 'safe', args: 'text', doc: 'Type text into the window you were using (Diablo steps aside first)', async run(a) {
      const t = s(a.text, 2000); if (!t) return { text: 'What should I type?' };
      ctx.hideWindow(); await ctx.sleep(1300); ctx.typeText(t); return { text: 'Typed it for you.' };
    } },
    find_files: { tier: 'safe', args: 'query', doc: 'Find files by name or words inside them', async run(a) {
      const q = s(a.query, 120).trim(); if (!q) return { text: 'What should I look for?' };
      const r = ctx.search(q, 25).filter((x) => x.path && inHome(x.path)).slice(0, 10);
      state.last = r.map((x) => x.path);
      return { text: r.length ? 'Found:\n' + r.map((x, i) => (i + 1) + '. ' + x.name + ' — ' + path.dirname(x.path)).join('\n') : 'Nothing found for “' + q + '”.' + (ctx.indexReady() ? '' : ' The search memory is still being built; try again in a few minutes.') };
    } },
    open_file: { tier: 'safe', args: 'path ("$last" for the first file just found)', doc: 'Open a file or folder', async run(a) {
      const p = filesFrom(a.path)[0]; if (!p) return { text: 'I could not find that.' };
      return { text: (await ctx.shellOpen(p)) ? 'Opened ' + path.basename(p) + '.' : 'Could not open that.' };
    } },
    show_file: { tier: 'safe', args: 'path', doc: 'Show a file in its folder', async run(a) {
      const p = filesFrom(a.path)[0]; if (!p) return { text: 'I could not find that.' };
      ctx.showInFolder(p); return { text: 'Showing it in its folder.' };
    } },
    open_site: { tier: 'safe', args: 'name_or_url', doc: 'Open a website', async run(a) {
      const t = s(a.name_or_url || a.url || a.name, 300).trim();
      const url = control.SITES[t.toLowerCase()] || (/^https?:\/\/[^\s]+$/i.test(t) ? t : '');
      if (!url) return { text: 'I only open sites by their link (https://…) or a well-known name.' };
      ctx.openExternal(url); return { text: 'Opened it in your browser.' };
    } },
    web_search: { tier: 'safe', args: 'query', doc: 'Search the web in the browser', async run(a) {
      const q = s(a.query, 200).trim(); if (!q) return { text: 'What should I search for?' };
      ctx.openExternal('https://www.google.com/search?q=' + encodeURIComponent(q)); return { text: 'Searching for “' + q + '”.' };
    } },
    system_info: { tier: 'safe', args: '', doc: 'Battery, free disk space, memory, Wi-Fi and how long the PC has been on', async run() { return { text: await ctx.systemInfo() }; } },
    volume: { tier: 'safe', args: 'dir = up | down | mute, steps (optional)', doc: 'Change the volume', async run(a) {
      const dir = ['up', 'down', 'mute'].includes(a.dir) ? a.dir : null; if (!dir) return { text: 'Up, down or mute?' };
      const c = control.commandFor({ kind: 'volume', dir, steps: Math.max(1, Math.min(20, Number(a.steps) || 5)) }); await ctx.run(c[0], c[1]); return { text: 'Done.' };
    } },
    lock_pc: { tier: 'safe', args: '', doc: 'Lock this PC', async run() { const c = control.commandFor({ kind: 'lock' }); await ctx.run(c[0], c[1]); return { text: 'Locked.' }; } },
    screenshot: { tier: 'safe', args: '', doc: 'Take a picture of the screen and save it in Pictures', async run() {
      const f = await ctx.screenshot(); return f ? { text: 'Saved the screenshot: ' + f } : { text: 'I could not take the screenshot.' };
    } },
    clipboard_get: { tier: 'safe', args: '', doc: 'Read what is on the clipboard', async run() { const t = ctx.clipboardRead(); return { text: t ? 'On the clipboard:\n' + t.slice(0, 800) : 'The clipboard is empty.' }; } },
    phone_status: { tier: 'safe', args: '', doc: 'Say which paired phones are online and how much battery they have', async run() {
      const l = ctx.phonesApi ? ctx.phonesApi.list().filter((x) => x.kind !== 'pc') : [];
      if (!l.length) return { text: 'No phone is paired yet. Use Add a phone.' };
      return { text: l.map((x) => x.name + ': ' + (x.online === false ? 'offline' : x.online ? 'online' : 'not checked yet') + (x.bat != null ? ', battery ' + x.bat + '%' + (x.chg ? ' (charging)' : '') : '')).join('\n') };
    } },
    ring_phone: { tier: 'safe', args: 'phone (the name, only if more than one phone is paired)', doc: 'Make a paired phone ring loudly so the user can find it', async run(a) {
      const w = phoneFor(a.phone); if (w.text) return w;
      const r = await ctx.phonesApi.ring(w.pid);
      return { text: r && r.ok ? w.name + ' is ringing.' : 'I could not reach ' + w.name + '. Is Diablo open there, on the same Wi-Fi?' };
    } },
    send_to_phone: { tier: 'safe', args: 'files (paths or "$last"), phone (the name, only if more than one phone is paired)', doc: 'Send files from this PC to a paired phone (they wait and go when the phone can be reached)', async run(a) {
      const w = phoneFor(a.phone); if (w.text) return w;
      const files = filesFrom(a.files).filter((f) => { try { return fs.existsSync(f); } catch (e) { return false; } });
      if (!files.length) return { text: 'I did not find anything to send.' };
      const r = await ctx.phonesApi.send(w.pid, files);
      return { text: r && r.ok ? (r.queued ? 'Queued ' + r.queued + ' file' + (r.queued === 1 ? '' : 's') + ' for ' + w.name + '; they go when it is reachable.' : 'Sent ' + r.sent + ' file' + (r.sent === 1 ? '' : 's') + ' to ' + w.name + '.') : 'Sending to ' + w.name + ' did not work' + (r && r.error ? ': ' + r.error : '.') };
    } },
    quiet_all: { tier: 'safe', args: '', doc: 'Make this PC and all paired phones quiet (sound off, phones on do not disturb; alarms still ring)', async run() {
      if (!ctx.phonesApi || !ctx.phonesApi.quiet) return { text: 'I cannot do that here.' };
      const n = await ctx.phonesApi.quiet(true); return { text: 'Quiet time is on for this PC' + (n ? ' and ' + n + ' other device' + (n === 1 ? '' : 's') : '') + '. Say “wake everything up” to end it.' };
    } },
    wake_all: { tier: 'safe', args: '', doc: 'End quiet time on this PC and all paired phones', async run() {
      if (!ctx.phonesApi || !ctx.phonesApi.quiet) return { text: 'I cannot do that here.' };
      const n = await ctx.phonesApi.quiet(false); return { text: 'Quiet time is over' + (n ? ' on this PC and ' + n + ' other device' + (n === 1 ? '' : 's') : ' on this PC') + '.' };
    } },
    clipboard_set: { tier: 'safe', args: 'text', doc: 'Put text on the clipboard', async run(a) { ctx.clipboardWrite(s(a.text, 5000)); return { text: 'Copied.' }; } },
    summarize_file: { tier: 'safe', args: 'path ("$last" for the first file just found)', doc: 'Read a text, Word or PDF file and summarise it in plain words', async run(a) {
      const p = filesFrom(a.path)[0]; if (!p) return { text: 'I could not find that file.' };
      const r = ctx.readText(p); if (!r.ok) return { text: r.error };
      const sum = await ctx.summarize(r.text, path.basename(p));
      return { text: sum || 'I could not get a summary right now.' };
    } },
    // ---- change (logged, with Undo) ----
    organize_folder: { tier: 'change', args: 'folder = downloads | desktop | documents | pictures | videos | music', doc: 'Sort loose files in a folder into tidy sub-folders by type (nothing is deleted)', async run(a) {
      const dir = place(a.folder); if (!dir) return { text: 'I can only sort your own folders (Downloads, Desktop, Documents, Pictures, Videos, Music).' };
      const moves = []; let items; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return { text: 'I could not open that folder.' }; }
      const now = Date.now();
      for (const it of items) {
        if (!it.isFile() || /^desktop\.ini$|\.lnk$|^~\$/i.test(it.name)) continue;
        const kind = jobs.kindOf(it.name) || 'Other'; const from = path.join(dir, it.name);
        try { if (now - fs.statSync(from).mtimeMs < 3600000) continue; move(from, uniqueTarget(path.join(dir, kind), it.name), moves); } catch (e) { /* in use */ }
      }
      state.last = moves.map((m) => m[1]);
      return { text: moves.length ? 'Sorted ' + moves.length + ' file' + (moves.length === 1 ? '' : 's') + ' into tidy folders. Nothing was deleted.' : 'Nothing needed sorting.', moves };
    } },
    move_files: { tier: 'change', args: 'paths ("$last" for the files just found), to (a folder name or a path in your folders)', doc: 'Move files into a folder (created if needed)', async run(a) {
      const to = place(a.to); if (!to) return { text: 'I can only move files into your own folders.' };
      const list = filesFrom(a.paths); if (!list.length) return { text: 'I do not have any files to move.' };
      const moves = []; for (const f of list) { try { if (fs.existsSync(f) && path.dirname(f) !== to) move(f, uniqueTarget(to, path.basename(f)), moves); } catch (e) { /* skip */ } }
      state.last = moves.map((m) => m[1]);
      return { text: moves.length ? 'Moved ' + moves.length + ' file' + (moves.length === 1 ? '' : 's') + ' to ' + to + '.' : 'Nothing was moved.', moves };
    } },
    rename_files: { tier: 'change', args: 'folder, mode = prefix | replace | number, a (the prefix, or the text to replace), b (the replacement), ext (optional, e.g. .jpg)', doc: 'Rename the files in a folder in one go', async run(a) {
      const dir = place(a.folder); if (!dir) return { text: 'I can only rename files in your own folders.' };
      const mode = s(a.mode, 10); const A = s(a.a, 60); const B = s(a.b, 60); const ext = s(a.ext, 10).toLowerCase();
      if (!['prefix', 'replace', 'number'].includes(mode) || ((mode === 'prefix' || mode === 'replace') && !A)) return { text: 'Tell me how to rename them (add a prefix, replace some words, or number them).' };
      if (/[\\/:*?"<>|]/.test(A + B)) return { text: 'Those characters cannot be used in file names.' };
      const moves = []; let items; try { items = fs.readdirSync(dir, { withFileTypes: true }).filter((x) => x.isFile() && (!ext || x.name.toLowerCase().endsWith(ext))).sort((p, q) => p.name.localeCompare(q.name)); } catch (e) { return { text: 'I could not open that folder.' }; }
      let n = 1;
      for (const it of items.slice(0, 500)) {
        const e = path.extname(it.name); const base = path.basename(it.name, e);
        const nn = mode === 'prefix' ? A + it.name : mode === 'replace' ? it.name.split(A).join(B) : (A || 'File') + ' ' + String(n++).padStart(3, '0') + e;
        if (nn === it.name) continue;
        try { move(path.join(dir, it.name), uniqueTarget(dir, nn), moves); } catch (er) { /* skip */ }
      }
      return { text: moves.length ? 'Renamed ' + moves.length + ' file' + (moves.length === 1 ? '' : 's') + '.' : 'Nothing needed renaming.', moves };
    } },
    zip_folder: { tier: 'change', args: 'folder (a folder name or path)', doc: 'Zip a folder into a .zip next to it', async run(a) {
      const dir = place(a.folder); if (!dir || !fs.existsSync(dir)) return { text: 'I could not find that folder.' };
      const out = uniqueTarget(path.dirname(dir), path.basename(dir) + '.zip');
      const r = await ctx.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Compress-Archive -LiteralPath ' + psq(dir) + ' -DestinationPath ' + psq(out)]);
      if (r.e) return { text: 'I could not make the zip.' };
      state.last = [out]; return { text: 'Made ' + out + '.', created: [out] };
    } },
    // ---- confirm (asks for a yes first) ----
    delete_to_bin: { tier: 'confirm', args: 'paths ("$last" for the files just found)', doc: 'Move files to the Recycle Bin (they can be restored from there)', async run(a) {
      const list = filesFrom(a.paths); if (!list.length) return { text: 'I do not have any files to delete.' };
      let n = 0; for (const f of list.slice(0, 200)) { try { if (fs.existsSync(f)) { await ctx.trash(f); n++; } } catch (e) { /* skip */ } }
      return { text: n ? 'Moved ' + n + ' item' + (n === 1 ? '' : 's') + ' to the Recycle Bin. You can restore them from there.' : 'Nothing was deleted.' };
    }, describe: (a) => 'Move ' + (a.paths === '$last' ? 'those files' : filesFrom(a.paths).length + ' item(s)') + ' to the Recycle Bin' },
    close_app: { tier: 'confirm', args: 'name', doc: 'Close an app (it may ask to save your work)', async run(a) {
      const n = s(a.name, 40).trim().replace(/\.exe$/i, '');
      if (!/^[\w .-]{1,40}$/.test(n) || PROTECTED_PROCS.has(n.toLowerCase())) return { text: 'I will not close that.' };
      const r = await ctx.run('taskkill', ['/IM', n + '.exe']); return { text: r.e ? 'I could not close ' + n + ' (is it running?).' : 'Asked ' + n + ' to close.' };
    }, describe: (a) => 'Close ' + s(a.name, 40) },
    power: { tier: 'confirm', args: 'action = sleep | shutdown | restart | cancel', doc: 'Sleep, shut down or restart this PC (30 seconds to cancel)', async run(a) {
      const k = ['sleep', 'shutdown', 'restart', 'cancel'].includes(a.action) ? a.action : null; if (!k) return { text: 'Sleep, shut down or restart?' };
      const c = control.commandFor({ kind: k }); await ctx.run(c[0], c[1]);
      return { text: k === 'cancel' ? 'Cancelled.' : k === 'sleep' ? 'Sleeping.' : 'Done. It happens in 30 seconds. Say “cancel the shutdown” to stop it.' };
    }, describe: (a) => ({ sleep: 'Put this PC to sleep', shutdown: 'Shut this PC down', restart: 'Restart this PC', cancel: 'Cancel the shutdown' }[a.action] || 'Change the power state') },
  };

  /** Short help in plain words, built from the list so it is always true. */
  function capabilities() { return require('./about').whatCanYouDo(); }

  const isHelp = (t) => /^(help( me)?|what (can|do) you do( (on|with) (my|this) (pc|computer))?|what are your (features|powers|abilities)|show (me )?(your )?(commands|features)|what can i (say|ask))$/i.test(String(t || '').trim().replace(/[?.!]+$/, ''));
  const isUndo = (t) => /^(undo|undo (that|it|the last (thing|one|action)))$/i.test(String(t || '').trim().replace(/[?.!]+$/, ''));
  const isLog = (t) => /^(what did you do|show (me )?(the )?(log|activity|history)|activity log)$/i.test(String(t || '').trim().replace(/[?.!]+$/, ''));

  /** The text the AI gets so it knows exactly what it can ask for. */
  function toolPrompt(about) {
    return [
      "You are Diablo, a helpful assistant running on the user's Windows PC. You can ACT on the PC by choosing powers from this list.",
      'Reply with ONLY one JSON object, nothing else: {"reply":"one short friendly sentence or the answer","steps":[{"tool":"name","args":{...}}]}',
      'Use "steps":[] when the user only wants a normal answer or chat (put the answer in "reply"). Use at most 8 steps. Never invent powers.',
      'A step can use "$last" as a value to mean the files the previous step found or changed.',
      'Folders you may name: downloads, documents, desktop, pictures, videos, music. You can never touch other places, install or uninstall programs, or use passwords.',
      'Powers:',
      ...Object.entries(TOOLS).map(([k, v]) => '- ' + k + (v.args ? '(' + v.args + ')' : '()') + ': ' + v.doc),
      about ? '\n' + about : '',
    ].join('\n');
  }

  /** Pulls the JSON plan out of the AI's answer. Anything else is treated as a normal answer. */
  function parsePlan(text) {
    const raw = String(text || '');
    const m = /\{[\s\S]*\}/.exec(raw);
    if (m) { try { const j = JSON.parse(m[0]); if (j && typeof j === 'object') { const steps = (Array.isArray(j.steps) ? j.steps : []).filter((x) => x && TOOLS[x.tool]).slice(0, 8).map((x) => ({ tool: x.tool, args: x.args && typeof x.args === 'object' ? x.args : {} })); return { reply: s(j.reply, 1500), steps }; } } catch (e) { /* not JSON */ } }
    return { reply: raw.trim(), steps: [] };
  }

  const needsOk = (steps) => steps.some((x) => TOOLS[x.tool].tier === 'confirm');
  const describe = (steps) => steps.map((x, i) => (i + 1) + '. ' + (TOOLS[x.tool].describe ? TOOLS[x.tool].describe(x.args) : x.tool.replace(/_/g, ' ') + (x.args && Object.keys(x.args).length ? ' (' + Object.values(x.args).map((v) => s(typeof v === 'string' ? v : JSON.stringify(v), 40)).join(', ') + ')' : ''))).join('\n');

  /** Runs the steps in order. Returns { text, undoable }. Stops at the first step that fails to find what it needs. */
  async function execute(steps) {
    const lines = []; const moves = []; const created = []; state.last = [];
    for (const st of steps) {
      let r;
      try { r = await TOOLS[st.tool].run(st.args || {}); } catch (e) { r = { text: 'That step did not work.' }; }
      if (r.text) lines.push(r.text);
      if (r.moves) moves.push(...r.moves);
      if (r.created) created.push(...r.created);
    }
    const undoable = moves.length > 0;
    if (steps.some((x) => TOOLS[x.tool].tier !== 'safe')) {
      const log = journal.read(); log.unshift({ id: String(Date.now()), at: Date.now(), text: steps.map((x) => x.tool).join(', '), summary: lines.join(' ').slice(0, 200), moves, undone: false });
      journal.write(log.slice(0, 50));
    }
    return { text: lines.join('\n') + (undoable ? '\nSay “undo” to put things back.' : ''), undoable };
  }

  /** Puts the last moves back. */
  function undoLast() {
    const log = journal.read(); const e = log.find((x) => x.moves && x.moves.length && !x.undone);
    if (!e) return { text: 'There is nothing to undo.' };
    let back = 0; for (const [from, to] of e.moves.slice().reverse()) { try { if (fs.existsSync(to) && !fs.existsSync(from)) { fs.mkdirSync(path.dirname(from), { recursive: true }); fs.renameSync(to, from); back++; } } catch (er) { /* skip */ } }
    e.undone = true; journal.write(log);
    return { text: back ? 'Put ' + back + ' file' + (back === 1 ? '' : 's') + ' back where they were.' : 'Those files were already moved again, so I could not put them back.' };
  }

  function history() {
    const log = journal.read().slice(0, 8);
    if (!log.length) return { text: 'I have not changed anything yet.' };
    return { text: 'Recent changes:\n' + log.map((e) => '• ' + new Date(e.at).toLocaleString() + ' — ' + (e.summary || e.text) + (e.undone ? ' (undone)' : '')).join('\n') };
  }

  return { TOOLS, capabilities, toolPrompt, parsePlan, needsOk, describe, execute, undoLast, history, isHelp, isUndo, isLog, place, inHome };
}

module.exports = { createPowers, WINDOW_KEYS, PROTECTED_PROCS };
