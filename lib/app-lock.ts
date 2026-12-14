import { parseUnlock, type UnlockResult } from "../shared/app-lock";
import { nativeFor } from "./phone-control";
import { kv } from "./storage";

const KEY = "diablo.applock.v1";

/** Asks for the phone's fingerprint, face or PIN. */
export async function askUnlock(title = "Unlock Diablo"): Promise<UnlockResult> {
  try {
    const n = nativeFor("unlock");
    if (!n) return "none";
    return parseUnlock(await n.fn.call(n.mod, title));
  } catch {
    return "error";
  }
}

export async function lockEnabled(): Promise<boolean> {
  try {
    return (await kv.getItem(KEY)) === "1";
  } catch {
    return false;
  }
}

export async function setLockEnabled(on: boolean): Promise<void> {
  try {
    if (on) await kv.setItem(KEY, "1");
    else await kv.removeItem(KEY);
  } catch {
    /* best effort */
  }
}
