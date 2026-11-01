/**
 * Bridge to the native alarm (modules/diablo-alarm). The native side rings with a calm
 * spoken line even when the app is closed and the phone is locked, so the lines are
 * written ahead of time here and handed over with the alarm.
 */
import { nextRepeatTime, type AlarmItem } from "../shared/alarms";
import type { Scheduler } from "./alarm-store";
import type { DiabloSettings } from "./settings";

type Native = {
  canScheduleExact(): boolean;
  canUseFullScreen(): boolean;
  openExactAlarmSettings(): void;
  openFullScreenSettings(): void;
  openBatterySettings(): void;
  schedule(json: string): Promise<boolean>;
  cancel(id: string): Promise<boolean>;
  updateLines(id: string, linesJson: string): Promise<boolean>;
  stopRinging(): void;
  isRinging(): boolean;
  muteBeeps(): void;
  unmuteBeeps(): void;
};

export function nativeAlarm(): Native | null {
  try {
    const m = (globalThis as unknown as { expo?: { modules?: { DiabloAlarm?: Native } } }).expo?.modules?.DiabloAlarm;
    return m ?? null;
  } catch {
    return null;
  }
}

let settingsProvider: () => DiabloSettings | null = () => null;
export function setAlarmSettingsProvider(fn: () => DiabloSettings | null) {
  settingsProvider = fn;
}

const BANK_SIZE = 10;
const BANK_TIMEOUT_MS = 9000;
/** Slots that hold a personality message (the rest are poems, songs and so on). The first few get AI-written text. */
const AI_SLOTS = [0, 2, 5];

/** Ten spoken items: longer personality messages mixed with poems, songs and other pieces the user switched on. */
export async function buildLineBank(alarm: AlarmItem): Promise<string[]> {
  return (await buildAlarmPayload(alarm)).lines;
}

/** The ring lines plus the spoken morning briefing (empty when the user switched it off). */
export async function buildAlarmPayload(alarm: AlarmItem): Promise<{ lines: string[]; briefing: string }> {
  const { formatTime } = await import("../shared/alarms");
  const { assembleBank } = await import("../shared/alarm-content");
  const { loadFlavors } = await import("./alarm-flavors");
  const { nextAlarmLine } = await import("./alarm-ai"); // loaded lazily: it needs React Native storage
  const flavors = await loadFlavors();
  const lines = assembleBank({
    alarmId: alarm.id,
    time: formatTime(alarm.hour, alarm.minute),
    label: alarm.label,
    flavors,
    size: BANK_SIZE,
  });
  const briefing = await makeBriefing(alarm);
  const settings = settingsProvider();
  if (!settings) return { lines, briefing };
  const timeout = new Promise<void>((r) => setTimeout(r, BANK_TIMEOUT_MS));
  const work = Promise.all(
    AI_SLOTS.map(async (i) => {
      try {
        const r = await nextAlarmLine(alarm, i, settings, true);
        if (r.source === "ai") lines[i] = r.text;
      } catch {
        /* keep the built-in text */
      }
    }),
  );
  await Promise.race([work, timeout]);
  return { lines, briefing };
}

async function makeBriefing(alarm: AlarmItem): Promise<string> {
  try {
    const { loadBriefingOn } = await import("./alarm-flavors");
    if (!(await loadBriefingOn())) return "";
    const { buildBriefing } = await import("../shared/briefing");
    const { kv, listTasks, selectMemoryLines } = await import("./storage");
    const tasks = (await listTasks(kv, "open")).slice(0, 3).map((t) => t.title);
    const memories = await selectMemoryLines(kv, "morning reminder today", 1).catch(() => [] as string[]);
    // Built when the alarm is set, so the time and date are the alarm's own, not "now".
    const at = alarm.at ? new Date(alarm.at) : new Date();
    const when = new Date(at.getFullYear(), at.getMonth(), at.getDate(), alarm.hour, alarm.minute);
    return buildBriefing({ now: when, label: alarm.label, tasks, memories });
  } catch {
    return "";
  }
}

async function ensureNotificationPermission(): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const N = require("expo-notifications");
    const cur = await N.getPermissionsAsync();
    if (!cur.granted) await N.requestPermissionsAsync();
  } catch {
    /* the alarm still rings; only the lock-screen card needs it */
  }
}

export const NATIVE_PREFIX = "native:";

export const nativeScheduler: Scheduler = {
  async schedule(alarm) {
    const mod = nativeAlarm();
    if (!mod) throw new Error("native alarm unavailable");
    await ensureNotificationPermission();
    if (!mod.canScheduleExact()) {
      mod.openExactAlarmSettings();
      throw new Error(
        "Android needs your permission first. I opened the “Alarms & reminders” screen: switch it on for Diablo AI, then ask me again.",
      );
    }
    const now = new Date();
    const at = alarm.repeat === "none" ? new Date(alarm.at!) : nextRepeatTime(alarm.hour, alarm.minute, alarm.repeat, now);
    const { lines, briefing } = await buildAlarmPayload(alarm);
    await mod.schedule(
      JSON.stringify({
        id: alarm.id,
        at: at.getTime(),
        hour: alarm.hour,
        minute: alarm.minute,
        repeat: alarm.repeat,
        label: alarm.label ?? "",
        lines,
        briefing,
      }),
    );
    return [`${NATIVE_PREFIX}${alarm.id}`];
  },
  async cancel(ids) {
    const mod = nativeAlarm();
    for (const id of ids) if (id.startsWith(NATIVE_PREFIX)) await mod?.cancel(id.slice(NATIVE_PREFIX.length)).catch(() => undefined);
  },
};

/** After launch: rewrite the line bank of repeating alarms so the lines stay fresh. */
export async function refreshNativeLines(alarms: AlarmItem[]): Promise<void> {
  const mod = nativeAlarm();
  if (!mod) return;
  for (const a of alarms.filter((x) => x.repeat !== "none")) {
    try {
      await mod.updateLines(a.id, JSON.stringify(await buildAlarmPayload(a)));
    } catch {
      /* try again next launch */
    }
  }
}
