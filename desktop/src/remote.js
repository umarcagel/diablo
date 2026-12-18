'use strict';
// Lets a paired phone use this PC like a mouse, a keyboard and a media remote, and look at the screen.
// Input goes through one small PowerShell helper (Windows' own mouse and keyboard calls), so nothing extra is installed.
// Off by default; switches itself off after a few idle minutes; Ctrl+Alt+Q stops it at once.

const VK = {
  enter: 0x0D, esc: 0x1B, tab: 0x09, back: 0x08, del: 0x2E, space: 0x20, left: 0x25, up: 0x26, right: 0x27, down: 0x28,
  home: 0x24, end: 0x23, pgup: 0x21, pgdn: 0x22, f5: 0x74, win: 0x5B, ctrl: 0x11, alt: 0x12, shift: 0x10,
  a: 0x41, c: 0x43, v: 0x56, x: 0x58, z: 0x5A, y: 0x59, s: 0x53, f: 0x46, w: 0x57, t: 0x54, d: 0x44, l: 0x4C, r: 0x52, e: 0x45,
  playpause: 0xB3, next: 0xB0, prev: 0xB1, volup: 0xAF, voldown: 0xAE, mute: 0xAD,
};

const int = (v, lim) => Math.max(-lim, Math.min(lim, Math.round(Number(v) || 0)));

/** One action from the phone, as one safe line for the helper (or null when it is not a known action). */
function lineFor(a) {
  if (!a || typeof a !== 'object') return null;
  switch (a.k) {
    case 'move': return `m ${int(a.dx, 3000)} ${int(a.dy, 3000)}`;
    case 'abs': return `a ${Math.max(0, Math.min(10000, Math.round((Number(a.x) || 0) * 10000)))} ${Math.max(0, Math.min(10000, Math.round((Number(a.y) || 0) * 10000)))}`;
    case 'click': return `c ${a.b === 'r' ? 'r' : a.b === 'd' ? 'd' : 'l'}`;
    case 'down': return `d ${a.b === 'r' ? 'r' : 'l'}`;
    case 'up': return `u ${a.b === 'r' ? 'r' : 'l'}`;
    case 'scroll': return `w ${int(a.dy, 40)}`;
    case 'text': { const t = String(a.text == null ? '' : a.text).slice(0, 2000); return t ? `t ${Buffer.from(t, 'utf8').toString('base64')}` : null; }
    case 'key': {
      const names = String(a.key || '').toLowerCase().split('+').map((s) => s.trim()).filter(Boolean).slice(0, 4);
      if (!names.length || names.some((n) => !(n in VK))) return null;
      return `k ${names.map((n) => VK[n]).join(',')}`;
    }
    default: return null;
  }
}

const HELPER = String.raw`
$src = @"
using System; using System.Runtime.InteropServices;
public class DI {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint a, uint b, IntPtr c, uint d);
  [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] i, int size);
  public static void Unicode(string s) {
    foreach (char c in s) {
      INPUT[] a = new INPUT[2];
      a[0].type = 1; a[0].u.ki.wScan = c; a[0].u.ki.dwFlags = 4;
      a[1].type = 1; a[1].u.ki.wScan = c; a[1].u.ki.dwFlags = 4 | 2;
      SendInput(2, a, Marshal.SizeOf(typeof(INPUT)));
    }
  }
}
"@
Add-Type -TypeDefinition $src
[void][DI]::SetProcessDPIAware()
$W = [DI]::GetSystemMetrics(0); $H = [DI]::GetSystemMetrics(1)
$flags = @{ 'l' = @(2, 4); 'r' = @(8, 16) }
# With no mouse attached Windows hides the arrow. A one-pixel real movement and a cursor reload bring it back.
try { [DI]::mouse_event(1, 1, 0, 0, [UIntPtr]::Zero); [DI]::mouse_event(1, -1, 0, 0, [UIntPtr]::Zero); [void][DI]::SystemParametersInfo(0x57, 0, [IntPtr]::Zero, 0) } catch { }
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $p = $line.Split(' ')
  try {
    switch ($p[0]) {
      'm' { $pt = New-Object DI+POINT; [void][DI]::GetCursorPos([ref]$pt); $x = [Math]::Max(0, [Math]::Min($W - 1, $pt.X + [int]$p[1])); $y = [Math]::Max(0, [Math]::Min($H - 1, $pt.Y + [int]$p[2])); [void][DI]::SetCursorPos($x, $y) }
      'a' { [void][DI]::SetCursorPos([int]([int]$p[1] * ($W - 1) / 10000), [int]([int]$p[2] * ($H - 1) / 10000)); Start-Sleep -Milliseconds 15 }
      'c' { $b = $p[1]; if ($b -eq 'd') { $b = 'l'; $n = 2 } else { $n = 1 }; for ($i = 0; $i -lt $n; $i++) { [DI]::mouse_event($flags[$b][0], 0, 0, 0, [UIntPtr]::Zero); [DI]::mouse_event($flags[$b][1], 0, 0, 0, [UIntPtr]::Zero) } }
      'd' { [DI]::mouse_event($flags[$p[1]][0], 0, 0, 0, [UIntPtr]::Zero) }
      'u' { [DI]::mouse_event($flags[$p[1]][1], 0, 0, 0, [UIntPtr]::Zero) }
      'w' { [DI]::mouse_event(0x800, 0, 0, [int]$p[1] * 40, [UIntPtr]::Zero) }
      't' { [DI]::Unicode([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[1]))) }
      'k' { $ks = $p[1].Split(','); foreach ($k in $ks) { [DI]::keybd_event([byte][int]$k, 0, 0, [UIntPtr]::Zero) }; [array]::Reverse($ks); foreach ($k in $ks) { [DI]::keybd_event([byte][int]$k, 0, 2, [UIntPtr]::Zero) } }
    }
  } catch { }
}
`;

/**
 * deps: { spawnHelper(scriptText) -> {stdin:{write,end}, kill()}, capture(w) -> {jpeg: Buffer, w, h} | null, onActive(bool), idleMs }
 * Everything with the screen or the keyboard goes through here so it can be tested without Windows.
 */
function createRemote(deps) {
  let helper = null; let idle = null; let lastShot = { at: 0, out: null };
  const idleMs = deps.idleMs || 300000;
  const poke = () => { clearTimeout(idle); idle = setTimeout(() => stop(), idleMs); if (idle.unref) idle.unref(); };
  function start() { if (!helper) { helper = deps.spawnHelper(HELPER); if (deps.onActive) deps.onActive(true); } poke(); }
  function stop() { clearTimeout(idle); idle = null; if (helper) { try { helper.stdin.end(); } catch (e) { /* ignore */ } try { helper.kill(); } catch (e) { /* ignore */ } helper = null; if (deps.onActive) deps.onActive(false); } }

  function input(h) {
    const list = Array.isArray(h.batch) ? h.batch.slice(0, 60) : [h];
    const lines = list.map(lineFor).filter(Boolean);
    if (!lines.length) return { ok: false, error: 'Nothing to do.' };
    start();
    try { helper.stdin.write(lines.join('\n') + '\n'); } catch (e) { stop(); return { ok: false, error: 'The PC could not use its mouse and keyboard.' }; }
    return { ok: true };
  }

  async function screen(h) {
    poke();
    const now = Date.now();
    if (lastShot.out && now - lastShot.at < 200) return lastShot.out;
    const wide = Math.max(240, Math.min(1280, Number(h && h.w) || 720));
    let shot = null;
    try { shot = await deps.capture(wide); } catch (e) { shot = null; }
    if (!shot || !shot.jpeg) return { ok: false, error: 'The PC could not capture its screen.' };
    const out = { ok: true, img: shot.jpeg.toString('base64'), w: shot.w, h: shot.h };
    lastShot = { at: now, out };
    return out;
  }

  return { input, screen, stop, active: () => !!helper };
}

module.exports = { createRemote, lineFor, HELPER, VK };
