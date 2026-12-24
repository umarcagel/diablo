/** Brings what Diablo did in the background (app closed) into the activity log. Safe to call often. */
import { Platform } from "react-native";

import { healthLine, parseNativeLog } from "../shared/native-log";
import { addEntries } from "./activity";
import { kv } from "./storage";

type Nat = { activityTake?(): string; activityConfirm?(): boolean; logHealth?(): string };
let busy = false;
let merged = 0;

/** Returns how many background entries were added. The native file is only cleared after they are saved. */
export async function drainNativeLog(): Promise<number> {
  if (busy || Platform.OS !== "android") return 0;
  busy = true;
  try {
    const n = (globalThis as unknown as { expo?: { modules?: { DiabloLink?: Nat } } }).expo?.modules?.DiabloLink;
    if (!n?.activityTake) return 0;
    const list = parseNativeLog(n.activityTake());
    if (list.length) await addEntries(kv, list);
    n.activityConfirm?.();
    merged += list.length;
    return list.length;
  } catch { return 0; } finally { busy = false; }
}

/** The one-line health summary shown on the Activity screen. */
export function logHealthLine(days: number): string {
  let boot: number | undefined; let nd = days;
  try {
    const n = (globalThis as unknown as { expo?: { modules?: { DiabloLink?: Nat } } }).expo?.modules?.DiabloLink;
    const h = JSON.parse(String(n?.logHealth?.() ?? "{}")) as { boot?: number; days?: number };
    boot = h.boot; if (typeof h.days === "number") nd = h.days;
  } catch { /* older build */ }
  return healthLine({ boot, days: nd, merged });
}
