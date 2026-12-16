'use strict';
// Understands a few plain commands for this PC. Nothing is run by name from the text: every action is picked from a fixed list.
const APPS = {
  notepad: ['notepad.exe'], calculator: ['calc.exe'], calc: ['calc.exe'], paint: ['mspaint.exe'], explorer: ['explorer.exe'], 'file explorer': ['explorer.exe'],
  'task manager': ['taskmgr.exe'], settings: ['ms-settings:'], 'control panel': ['control.exe'], wordpad: ['write.exe'],
  chrome: ['chrome'], edge: ['msedge'], firefox: ['firefox'], word: ['winword'], excel: ['excel'], powerpoint: ['powerpnt'],
};
const SITES = { youtube: 'https://www.youtube.com', google: 'https://www.google.com', gmail: 'https://mail.google.com', whatsapp: 'https://web.whatsapp.com', facebook: 'https://www.facebook.com', github: 'https://github.com', maps: 'https://maps.google.com' };
const FOLDERS = ['downloads', 'documents', 'desktop', 'pictures', 'videos', 'music'];

/** text -> { kind, label, risky, ... } or null when it is not a PC command. */
function parse(text) {
  const t = String(text || '').trim().toLowerCase().replace(/[.!?]+$/g, '').replace(/^(please|diablo|hey diablo)[, ]+/, '').replace(/\s+(please|for me)$/, '');
  if (!t) return null;
  let m;
  if (/^(lock)( (the |my )?(pc|computer|screen))?$/.test(t)) return { kind: 'lock', label: 'Lock this PC' };
  if (/^(sleep|put (the |my )?(pc|computer) to sleep)$/.test(t)) return { kind: 'sleep', label: 'Put this PC to sleep', risky: true };
  if (/^(shut ?down|turn off|power off)( (the |my )?(pc|computer))?$/.test(t)) return { kind: 'shutdown', label: 'Shut this PC down in 30 seconds', risky: true };
  if (/^(restart|reboot)( (the |my )?(pc|computer))?$/.test(t)) return { kind: 'restart', label: 'Restart this PC in 30 seconds', risky: true };
  if (/^(cancel|stop) (the )?(shut ?down|restart)$/.test(t)) return { kind: 'cancel', label: 'Cancel the shutdown' };
  if (/^(mute|unmute)( (the )?(sound|volume|pc))?$/.test(t)) return { kind: 'volume', dir: 'mute', label: 'Mute or unmute' };
  if ((m = /^(?:turn |put )?(?:the )?(?:volume |sound )?(up|down)( a (?:bit|lot))?$/.exec(t)) || (m = /^volume (up|down)( a (?:bit|lot))?$/.exec(t))) return { kind: 'volume', dir: m[1], steps: /lot/.test(m[2] || '') ? 10 : 5, label: 'Volume ' + m[1] };
  if ((m = /^(?:open|start|launch|run) (?:the |my )?(.+)$/.exec(t))) {
    const w = m[1].replace(/ (app|folder|website|site|page)$/, '').trim();
    if (FOLDERS.includes(w)) return { kind: 'folder', name: w, label: 'Open your ' + w + ' folder' };
    if (/^(received|received files|diablo files|my received files)$/.test(w)) return { kind: 'folder', name: 'received', label: 'Open the received files' };
    if (APPS[w]) return { kind: 'app', name: w, label: 'Open ' + w };
    if (SITES[w]) return { kind: 'site', name: w, url: SITES[w], label: 'Open ' + w };
  }
  if ((m = /^(?:find|search(?: for)?|where is|where's|look for) (?:my |the )?(.+)$/.exec(t))) return { kind: 'find', q: m[1], label: 'Search for ' + m[1] };
  return null;
}

/** The programs and arguments that carry out an action. Only fixed commands, never the typed text. */
function commandFor(a, dirs) {
  switch (a.kind) {
    case 'lock': return ['rundll32.exe', ['user32.dll,LockWorkStation']];
    case 'sleep': return ['rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']];
    case 'shutdown': return ['shutdown', ['/s', '/t', '30']];
    case 'restart': return ['shutdown', ['/r', '/t', '30']];
    case 'cancel': return ['shutdown', ['/a']];
    case 'volume': {
      const key = a.dir === 'up' ? 175 : a.dir === 'down' ? 174 : 173;
      const n = a.dir === 'mute' ? 1 : (a.steps || 5) / 2;
      return ['powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', `$w=New-Object -ComObject WScript.Shell; 1..${Math.max(1, Math.round(n))} | ForEach-Object { $w.SendKeys([char]${key}) }`]];
    }
    case 'app': { const x = APPS[a.name]; return ['cmd.exe', ['/c', 'start', '', x[0]]]; }
    default: return null;
  }
}

module.exports = { parse, commandFor, APPS, SITES, FOLDERS };
