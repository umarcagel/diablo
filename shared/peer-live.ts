// What the Devices list shows about each device right now: online or not, and its battery. The last battery stays
// visible when the device goes away, but is labelled with when it was seen.

export type PeerLive = { online: boolean; bat: number; chg: boolean; at: number };

export type HelloLike = { ok: boolean; bat?: unknown; chg?: unknown } | null;

/** Folds one answer (or no answer) into what we knew about a device. */
export function applyPoll(prev: PeerLive | undefined, r: HelloLike, now: number): PeerLive {
  if (r && r.ok) {
    const b = Number(r.bat);
    return { online: true, bat: Number.isFinite(b) && b >= 0 ? Math.round(b) : prev && prev.bat >= 0 ? prev.bat : -1, chg: Number.isFinite(b) && b >= 0 ? !!r.chg : !!prev?.chg, at: now };
  }
  return { online: false, bat: prev ? prev.bat : -1, chg: prev ? prev.chg : false, at: prev ? prev.at : 0 };
}

const clock = (t: number): string => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** The line under the device's name. null = nothing known yet (the normal hint stays). */
export function liveText(l: PeerLive | undefined): string | null {
  if (!l) return null;
  if (l.online) return l.bat >= 0 ? `Online · battery ${l.bat}%${l.chg ? " · charging" : ""}` : "Online";
  if (!l.at) return "Not found on this Wi-Fi";
  return `Offline${l.bat >= 0 ? ` · battery ${l.bat}% when last seen` : " · last seen"} ${clock(l.at)}`;
}
