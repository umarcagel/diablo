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

const BANK_SIZE = 6;
const BANK_TIMEOUT_MS = 9000;

/** Six lines for the six stages of ringing: AI-written when a provider is available, otherwise built in. */
export async function buildLineBank(alarm: AlarmItem): Promise<string[]> {
  const { pickLine, personaFor, formatTime } = await import("../shared/alarms");
  const { nextAlarmLine } = await import("./alarm-ai"); // loaded lazily: it needs React Native storage
  const settings = settingsProvider();
  const fallback = (i: number) =>
    pickLine(personaFor(alarm.id, i), i, { time: formatTime(alarm.hour, alarm.minute), label: alarm.label });
  const lines = Array.from({ length: BANK_SIZE }, (_, i) => fallback(i));
  if (!settings) return lines;
  const timeout = new Promise<void>((r) => setTimeout(r, BANK_TIMEOUT_MS));
  const work = Promise.all(
    lines.map(async (_, i) => {
      try {
        const r = await nextAlarmLine(alarm, i, settings, true);
        if (r.source === "ai") lines[i] = r.text;
      } catch {
        /* keep the built-in line */
      }
    }),
  );
  await Promise.race([work, timeout]);
  return lines;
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
    const lines = await buildLineBank(alarm);
    await mod.schedule(
      JSON.stringify({
        id: alarm.id,
        at: at.getTime(),
        hour: alarm.hour,
        minute: alarm.minute,
        repeat: alarm.repeat,
        label: alarm.label ?? "",
        lines,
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
      await mod.updateLines(a.id, JSON.stringify(await buildLineBank(a)));
    } catch {
      /* try again next launch */
    }
  }
}
