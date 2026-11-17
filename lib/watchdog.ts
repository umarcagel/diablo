import { decideNotices, emptyMemory, type Notice, type WatchMemory } from "../shared/watchdog";
import { loadAlarms } from "./alarm-store";
import { nativeAlarm } from "./alarm-native";
import { lastNotesSync } from "./notes-sync";
import { listTasks, type KV } from "./storage/store";
import { dayKey } from "../shared/reminders";

const KEY = "diablo.watchdog.v1";

/** Looks for things that are wrong and returns notices to show in the chat. Never throws. */
export async function watchdogNotices(kv: KV): Promise<Notice[]> {
  try {
    const now = new Date();
    const alarms = (await loadAlarms(kv)).filter((a) => a.enabled && (a.repeat !== "none" || !a.at || new Date(a.at).getTime() > now.getTime()));
    let exactAlarmOk = true;
    try {
      const n = nativeAlarm();
      if (n) exactAlarmOk = n.canScheduleExact();
    } catch {
      /* older native build */
    }
    const sync = await lastNotesSync(kv);
    const syncError = sync && !sync.ok && !sync.skipped && sync.error ? sync.error : null;
    const today = dayKey(now);
    const overdue = (await listTasks(kv, "open")).filter((t) => t.dueDate && t.dueDate < today).length;
    let mem: WatchMemory = emptyMemory();
    try {
      const raw = await kv.getItem(KEY);
      if (raw) mem = { ...emptyMemory(), ...JSON.parse(raw) };
    } catch {
      /* start fresh */
    }
    const { notices, memory } = decideNotices({ alarmsWaiting: alarms.length, exactAlarmOk, syncError, overdue }, now, mem);
    await kv.setItem(KEY, JSON.stringify(memory)).catch(() => undefined);
    return notices;
  } catch {
    return [];
  }
}
