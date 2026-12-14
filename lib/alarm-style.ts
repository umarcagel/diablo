/** Saves the alarm style (intensity and melody) and the keep-ready switch, and checks alarms when the app opens. */
import { DEFAULT_INTENSITY, exitNotice, parseStyle, type Intensity } from "../shared/alarm-style";
import { parseSnooze, type SnoozeRules, DEFAULT_SNOOZE } from "../shared/snooze";
import { nativeAlarm } from "./alarm-native";
import { nativeFor } from "./phone-control";
import { kv } from "./storage";

const KEY = "diablo.alarm.style.v1";
const EXIT_KEY = "diablo.alarm.lastexit.v1";

export type AlarmStyle = { intensity: Intensity; melody: number };

export async function loadStyle(): Promise<AlarmStyle> {
  try {
    const raw = await kv.getItem(KEY);
    if (raw) return parseStyle(`${(JSON.parse(raw) as AlarmStyle).intensity},${(JSON.parse(raw) as AlarmStyle).melody}`);
  } catch {
    /* use the native or default value */
  }
  try {
    return parseStyle(nativeAlarm()?.getAlarmStyle());
  } catch {
    return { intensity: DEFAULT_INTENSITY, melody: 0 };
  }
}

export async function saveStyle(style: AlarmStyle): Promise<void> {
  try {
    nativeAlarm()?.setAlarmStyle(style.intensity, style.melody);
  } catch {
    /* an older build: nothing to tell */
  }
  try {
    await kv.setItem(KEY, JSON.stringify(style));
  } catch {
    /* best effort */
  }
}

const SNOOZE_KEY = "diablo.alarm.snooze.v1";

export async function loadSnooze(): Promise<SnoozeRules> {
  try {
    const raw = await kv.getItem(SNOOZE_KEY);
    if (raw) return parseSnooze(raw);
  } catch {
    /* use the default */
  }
  return { ...DEFAULT_SNOOZE };
}

export async function saveSnooze(r: SnoozeRules): Promise<void> {
  try {
    nativeFor("setSnoozeRules")?.fn.call(nativeFor("setSnoozeRules")?.mod, r.minutes, r.max);
  } catch {
    /* an older build: nothing to tell */
  }
  try {
    await kv.setItem(SNOOZE_KEY, `${r.minutes},${r.max}`);
  } catch {
    /* best effort */
  }
}

/** On every launch: give the native side the saved style, put any missing alarms back, and say so if Android force-stopped the app. */
export async function alarmStartupCheck(): Promise<string | null> {
  const n = nativeAlarm();
  if (!n) return null;
  try {
    const style = await loadStyle();
    n.setAlarmStyle(style.intensity, style.melody);
  } catch {
    /* ignore */
  }
  try {
    const r = await loadSnooze();
    nativeFor("setSnoozeRules")?.fn.call(nativeFor("setSnoozeRules")?.mod, r.minutes, r.max);
  } catch {
    /* ignore */
  }
  let notice: string | null = null;
  try {
    const info = JSON.parse(n.lastExit()) as { reason?: string; ts?: number };
    const seen = Number((await kv.getItem(EXIT_KEY)) ?? 0);
    if (info.ts && info.ts > seen) {
      await kv.setItem(EXIT_KEY, String(info.ts));
      notice = exitNotice(info.reason);
    }
  } catch {
    /* unknown */
  }
  try {
    n.rearmAlarms();
  } catch {
    /* ignore */
  }
  return notice;
}
