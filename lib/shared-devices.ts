/** Quiet time and the shared clipboard between the user's own devices (phones and PC). */
import { AppState } from "react-native";

import { ask, clipboardNow, getConfig, peerLive } from "./link";
import { nativeBool, nativeJson } from "./phone-control";
import { kv } from "./storage";
import { addClip, decideShare, parseClips, type Clip, type ClipState } from "../shared/shared-devices";
import { reportError } from "./report-error";

const CLIP_ON = "diablo.clipShare";
const CLIPS = "diablo.recentClips";
const QUIET = "diablo.quietOn";

export const loadClipShare = async (): Promise<boolean> => (await kv.getItem(CLIP_ON)) === "1";
export const setClipShare = async (on: boolean): Promise<void> => { await kv.setItem(CLIP_ON, on ? "1" : "0"); };
export const loadClips = async (): Promise<Clip[]> => parseClips(await kv.getItem(CLIPS));
export const rememberClip = async (text: string, from: string): Promise<void> => {
  try { await kv.setItem(CLIPS, JSON.stringify(addClip(await loadClips(), text, from, Date.now()))); } catch (e) { reportError("shared-devices", e); /* the list is only a help */ }
};
export const loadQuiet = async (): Promise<boolean> => (await kv.getItem(QUIET)) === "1";

let state: ClipState = { last: "", received: "" };
/** Text that arrived from another device: never sent back. */
export const noteReceivedClip = (text: string): void => { state = { ...state, received: text.trim(), last: text.trim() }; };

const targets = () => getConfig().peers.filter((p) => peerLive(p.pid)?.online !== false);

/** While Diablo is open, text copied on this phone is put on the other devices' clipboards. Returns the stop function. */
export function startClipShare(): () => void {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy || AppState.currentState !== "active") return;
    busy = true;
    try {
      if (!(await loadClipShare())) return;
      const d = decideShare(state, clipboardNow());
      state = d.state;
      if (!d.share) return;
      await Promise.all(targets().map((p) => ask(p, { op: "item", kind: "clip", title: state.last.slice(0, 40), text: state.last }).catch(() => undefined)));
    } finally { busy = false; }
  }, 2000);
  return () => clearInterval(timer);
}

/** Quiet time: this phone goes on do not disturb (alarms still ring) and every paired device is told to do the same. */
export async function quietAll(on: boolean): Promise<{ own: boolean; devices: number; total: number }> {
  let own = false;
  try {
    if (nativeBool("hasDndAccess")) own = nativeJson("setDnd", on).ok;
  } catch { /* the others still get it */ }
  const peers = getConfig().peers;
  const sent = await Promise.all(peers.map((p) => ask(p, { op: "item", kind: "quiet", title: on ? "Quiet" : "Wake", text: on ? "on" : "off" }).then((r) => r.ok).catch(() => false)));
  const devices = sent.filter(Boolean).length;
  if (own || devices) await kv.setItem(QUIET, on ? "1" : "0");
  return { own, devices, total: peers.length };
}
