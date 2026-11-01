/**
 * Alarm storage and lifecycle. The OS-level scheduling is injected (`Scheduler`),
 * so this logic is tested in Node without React Native.
 */
import { MAX_ALARMS, nextOneOff, type AlarmItem, type Repeat } from "../shared/alarms";
import { newId } from "../shared/backup";
import type { KV } from "./storage/store";

export interface Scheduler {
  /** Schedule the alarm with the OS and return the notification ids created. */
  schedule(alarm: AlarmItem): Promise<string[]>;
  cancel(ids: string[]): Promise<void>;
}

const KEY = "diablo.alarms.v1";

export async function loadAlarms(kv: KV): Promise<AlarmItem[]> {
  try {
    const raw = await kv.getItem(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter(
      (a): a is AlarmItem =>
        a && typeof a.id === "string" && Number.isInteger(a.hour) && Number.isInteger(a.minute) &&
        a.hour >= 0 && a.hour < 24 && a.minute >= 0 && a.minute < 60,
    ).map((a) => ({ ...a, notificationIds: Array.isArray(a.notificationIds) ? a.notificationIds : [] }));
  } catch {
    return [];
  }
}

export async function saveAlarms(kv: KV, alarms: AlarmItem[]): Promise<void> {
  await kv.setItem(KEY, JSON.stringify(alarms));
}

export type NewAlarm = {
  hour?: number;
  minute?: number;
  date?: string;
  minutesFromNow?: number;
  label?: string;
  repeat?: Repeat;
};

export async function createAlarm(
  kv: KV,
  sched: Scheduler,
  input: NewAlarm,
  now: Date = new Date(),
): Promise<{ ok: true; alarm: AlarmItem } | { ok: false; error: string }> {
  const alarms = await loadAlarms(kv);
  if (alarms.length >= MAX_ALARMS) return { ok: false, error: `You already have ${MAX_ALARMS} alarms. Cancel one first.` };
  const repeat: Repeat = input.repeat ?? "none";
  let hour: number;
  let minute: number;
  let at: Date | null = null;
  if (input.minutesFromNow !== undefined) {
    if (repeat !== "none") return { ok: false, error: "Timers cannot repeat. Give a clock time for repeating alarms." };
    at = new Date(now.getTime() + input.minutesFromNow * 60_000);
    at.setSeconds(0, 0);
    if (at.getTime() <= now.getTime()) at = new Date(now.getTime() + 60_000);
    hour = at.getHours();
    minute = at.getMinutes();
  } else if (input.hour !== undefined && input.minute !== undefined) {
    hour = input.hour;
    minute = input.minute;
    if (repeat === "none") {
      at = nextOneOff(hour, minute, now, input.date);
      if (!at) return { ok: false, error: "That date and time is already in the past." };
    }
  } else {
    return { ok: false, error: "Give a time (HH:MM) or minutes_from_now." };
  }
  const alarm: AlarmItem = {
    id: newId("alarm"),
    hour,
    minute,
    at: at?.toISOString(),
    repeat,
    label: input.label?.trim() || undefined,
    enabled: true,
    createdAt: now.toISOString(),
    notificationIds: [],
  };
  try {
    alarm.notificationIds = await sched.schedule(alarm);
  } catch (e) {
    return { ok: false, error: `The phone would not schedule the alarm: ${e instanceof Error ? e.message : "unknown error"}. Allow notifications and alarms for Diablo in Android settings.` };
  }
  await saveAlarms(kv, [...alarms, alarm]);
  return { ok: true, alarm };
}

export async function cancelAlarms(kv: KV, sched: Scheduler, which: string): Promise<AlarmItem[]> {
  const alarms = await loadAlarms(kv);
  const q = which.trim().toLowerCase();
  const hit = (a: AlarmItem) =>
    q === "all" || a.id === which.trim() || (a.label ? a.label.toLowerCase().includes(q) : false);
  const gone = alarms.filter(hit);
  for (const a of gone) await sched.cancel(a.notificationIds).catch(() => undefined);
  await saveAlarms(kv, alarms.filter((a) => !hit(a)));
  return gone;
}

/** After a one-off alarm has rung and been dismissed it is removed; repeating ones stay. */
export async function finishAlarm(kv: KV, sched: Scheduler, id: string): Promise<void> {
  const alarms = await loadAlarms(kv);
  const a = alarms.find((x) => x.id === id);
  if (!a) return;
  if (a.repeat === "none") {
    await sched.cancel(a.notificationIds).catch(() => undefined);
    await saveAlarms(kv, alarms.filter((x) => x.id !== id));
  }
}

/** Remove alarms whose single ring time is long gone (e.g. missed while the phone was off). */
export async function pruneOldAlarms(kv: KV, now = new Date()): Promise<void> {
  const alarms = await loadAlarms(kv);
  const keep = alarms.filter((a) => a.repeat !== "none" || !a.at || Date.parse(a.at) > now.getTime() - 6 * 3600_000);
  if (keep.length !== alarms.length) await saveAlarms(kv, keep);
}
