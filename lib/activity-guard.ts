/** Watches the activity log's size and speed, tells the person when it matters, and clears it only when they say so. */
import { alertFor, clearWords, DAY_MS, type AlertState, type ClearMode } from "../shared/activity-log";
import { activitySize, clearActivityBefore, loadActivity, logActivity } from "./activity";
import { announce } from "./announce";
import { appAlert } from "./app-alert";
import { kv } from "./storage";

const STATE = "diablo.act2.alert";
const SPEED = "diablo.act2.speed";

async function lastAlert(): Promise<AlertState | null> {
  try { const s = JSON.parse((await kv.getItem(STATE)) ?? "null") as AlertState | null; return s && Number.isFinite(s.at) ? s : null; } catch { return null; }
}

/** Clears (after the person has said so), logs that it happened, and says how much went. */
export async function clearLog(mode: ClearMode): Promise<string> {
  const n = await clearActivityBefore(kv, mode);
  // The clear itself is the first line of the new log, so there is always a record of it.
  await logActivity({ tool: "activity", cat: "other", summary: `Cleared ${clearWords(mode)} from the activity log (${n} entr${n === 1 ? "y" : "ies"})` });
  return n ? `Done. I cleared ${n.toLocaleString("en-US")} old entr${n === 1 ? "y" : "ies"}${mode.keepDays ? ` and kept the last ${mode.keepDays === 1 ? "day" : mode.keepDays + " days"}` : ""}.` : "There was nothing older to clear.";
}

export function askToClear(onDone?: (text: string) => void): void {
  const pick = (mode: ClearMode) => () => {
    if (mode.keepDays > 0) { void clearLog(mode).then((t) => (onDone ?? announce)(t)); return; }
    appAlert("Clear all activity?", "Every entry will be removed. This cannot be undone.", [
      { text: "Keep it", style: "cancel" },
      { text: "Clear all", style: "destructive", onPress: () => void clearLog(mode).then((t) => (onDone ?? announce)(t)) },
    ]);
  };
  appAlert("Clear the activity log?", "Nothing is removed unless you choose.", [
    { text: "Keep the last 7 days", onPress: pick({ keepDays: 7 }) },
    { text: "Keep the last 30 days", onPress: pick({ keepDays: 30 }) },
    { text: "Clear all activity", style: "destructive", onPress: pick({ keepDays: 0 }) },
    { text: "Not now", style: "cancel" },
  ]);
}

/** Runs with the other background jobs. Speaks up (in the chat and with the choices) only when the log is big or slow. */
export async function checkActivitySize(now = Date.now()): Promise<boolean> {
  try {
    const last = await lastAlert();
    const size = await activitySize(kv);
    if (!size.entries) return false;
    // How long the last 30 days take to read is measured at most once an hour.
    let loadMs = 0;
    const sp = JSON.parse((await kv.getItem(SPEED)) ?? "{}") as { at?: number; ms?: number };
    if (sp.at && now - sp.at < DAY_MS / 24) loadMs = sp.ms ?? 0;
    else { const t0 = Date.now(); await loadActivity(kv, 30); loadMs = Date.now() - t0; await kv.setItem(SPEED, JSON.stringify({ at: now, ms: loadMs })); }
    const a = alertFor({ bytes: size.bytes, loadMs, entries: size.entries, last, now });
    if (!a) return false;
    await kv.setItem(STATE, JSON.stringify({ at: now, bytes: size.bytes } satisfies AlertState));
    announce(a.text);
    askToClear();
    return true;
  } catch { return false; }
}
