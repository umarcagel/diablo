'use strict';
// Switches the PC's sound off and on for "quiet time", exactly (not a toggle): it reads the real mute state and sets it.
const SCRIPT = (mute) => `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume { int _0(); int _1(); int _2(); int _3(); int _4(); int _5(); int _6(); int _7(); int _8(); int _9(); int _10(); int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid c); int GetMute(out bool m); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int ctx, IntPtr p, out IAudioEndpointVolume v); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int _0(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); }
[ComImport, Guid("BCDE0395-E52F-49B7-8F96-A6AD3D2B2F2E")] class MMDeviceEnumeratorComObject { }
public static class DiabloAudio {
  public static bool Set(bool mute) {
    var e = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice d; e.GetDefaultAudioEndpoint(0, 1, out d);
    var g = typeof(IAudioEndpointVolume).GUID; IAudioEndpointVolume v; d.Activate(ref g, 23, IntPtr.Zero, out v);
    var ctx = Guid.Empty; bool was; v.GetMute(out was); v.SetMute(mute, ref ctx); return was;
  }
}
'@
[void][DiabloAudio]::Set($${mute ? 'true' : 'false'})
`;
const ARGS = (mute) => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT(mute)];
module.exports = { SCRIPT, ARGS };
