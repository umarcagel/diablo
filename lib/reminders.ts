/**
 * Delivery of persistent task reminders via expo-notifications (works with the app closed).
 * The plan is a rolling window, rebuilt whenever tasks change or the app opens.
 */
import { DEFAULT_PREFS, planReminders, planWeekly, type ReminderPrefs, type ReminderTask } from "../shared/reminders";
import type { KV } from "./storage/store";
import { loadTasks } from "./storage/store";
import { nativeAlarm } from "./alarm-native";

export const REMINDER_CHANNEL = "diablo-reminders";
const IDS_KEY = "diablo.reminders.ids";
const PREFS_KEY = "diablo.reminders.prefs";

function N(): any {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("expo-notifications");
}

export async function loadPrefs(kv: KV): Promise<ReminderPrefs> {
  try {
    const raw = await kv.getItem(PREFS_KEY);
    const p = raw ? JSON.parse(raw) : {};
    const hr = (x: unknown, d: number) => (Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 23 ? (x as number) : d);
    return {
      enabled: p.enabled !== false,
      hour: hr(p.hour, DEFAULT_PREFS.hour),
      quietStart: hr(p.quietStart, DEFAULT_PREFS.quietStart),
      quietEnd: hr(p.quietEnd, DEFAULT_PREFS.quietEnd),
      hushUntil: typeof p.hushUntil === "string" && !Number.isNaN(new Date(p.hushUntil).getTime()) ? p.hushUntil : undefined,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}
export async function savePrefs(kv: KV, prefs: ReminderPrefs): Promise<void> {
  await kv.setItem(PREFS_KEY, JSON.stringify(prefs));
}

let running: Promise<number> | null = null;
let again = false;

/** Cancel the old plan and schedule a new one. Returns how many reminders are scheduled. */
export function rescheduleReminders(kv: KV): Promise<number> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let count = 0;
    try {
      do {
        again = false;
        count = await doReschedule(kv);
      } while (again);
    } catch {
      count = 0; // never break the app because reminders failed
    } finally {
      running = null;
    }
    return count;
  })();
  return running;
}

async function doReschedule(kv: KV): Promise<number> {
  const Notifications = N();
  try {
    const old: string[] = JSON.parse((await kv.getItem(IDS_KEY)) ?? "[]");
    for (const id of old) await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
  } catch {
    /* ignore */
  }
  await kv.setItem(IDS_KEY, "[]");
  const prefs = await loadPrefs(kv);
  const tasks = (await loadTasks(kv)) as ReminderTask[];
  const nowD = new Date();
  const plan = [...planReminders(tasks, prefs, nowD), ...planWeekly(prefs, nowD, tasks.filter((t) => !t.done && !t.dropped).length)];
  if (!plan.length) return 0;
  let cur = await Notifications.getPermissionsAsync();
  if (!cur.granted) cur = await Notifications.requestPermissionsAsync();
  if (!cur.granted) return 0;
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL, {
    name: "Diablo task reminders",
    importance: Notifications.AndroidImportance.HIGH,
    sound: "default",
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  const T = Notifications.SchedulableTriggerInputTypes;
  const ids: string[] = [];
  for (const r of plan) {
    try {
      ids.push(
        await Notifications.scheduleNotificationAsync({
          content: { title: `Diablo · ${r.title}`, body: r.body, sound: "default", data: { reminderTaskId: r.taskId } },
          trigger: { type: T.DATE, date: r.at, channelId: REMINDER_CHANNEL },
        }),
      );
    } catch {
      break;
    }
  }
  await kv.setItem(IDS_KEY, JSON.stringify(ids));
  return ids.length;
}

export type ReminderHealth = { ok: boolean; problems: string[] };

/** Can reminders actually reach the user right now? Plain-language problems, empty when fine. */
export async function reminderSelfCheck(): Promise<ReminderHealth> {
  const problems: string[] = [];
  try {
    const p = await N().getPermissionsAsync();
    if (!p.granted) problems.push("Notifications are turned off for Diablo, so I can't remind you. Allow them in the phone's app settings.");
  } catch {
    problems.push("I couldn't check whether notifications are allowed.");
  }
  const native = nativeAlarm();
  if (native) {
    try {
      if (!native.canScheduleExact()) problems.push("Exact alarms are not allowed, so reminders may arrive late.");
      if (!native.isIgnoringBattery()) problems.push("Battery optimisation is on for Diablo; Samsung may silence reminders. Set Diablo's battery to Unrestricted.");
    } catch {
      /* older native build */
    }
  }
  return { ok: problems.length === 0, problems };
}
