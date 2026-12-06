import { Linking, Platform } from "react-native";

import { inboxWorthy, parseConfig, tasksForScout, type ScoutConfig, type ScoutFinding } from "@/shared/scout";
import { suggestFromText } from "./devnotes";
import { hasModule, nativeJson } from "./phone-control";
import type { KV } from "./storage/store";
import { callAsync } from "./files-api";

export type ScoutStatus = ScoutConfig & { scheduled: boolean; lastRun: number; lastCount: number; pending: number; batteryUnrestricted: boolean; notificationsOn: boolean; muted: string[]; aiReady: boolean; lastDigest: number };

export const scoutAvailable = () => Platform.OS === "android" && hasModule();

export function scoutStatus(): ScoutStatus | null {
  if (!scoutAvailable()) return null;
  const res = nativeJson("scoutStatus");
  if (!res.ok || !res.data) return null;
  const r = res.data as Record<string, unknown>;
  return { ...parseConfig(r), scheduled: r.scheduled === true, lastRun: Number(r.lastRun) || 0, lastCount: Number(r.lastCount) || 0, pending: Number(r.pending) || 0, batteryUnrestricted: r.batteryUnrestricted === true, notificationsOn: r.notificationsOn === true, aiReady: r.aiReady === true, lastDigest: Number(r.lastDigest) || 0, muted: Array.isArray(r.muted) ? (r.muted as unknown[]).filter((x): x is string => typeof x === "string") : [] };
}

/** Turning Scout on needs permission to show notifications; ask for it first. */
async function allowNotifications(): Promise<boolean> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const N = require("expo-notifications");
    let cur = await N.getPermissionsAsync();
    if (!cur.granted) cur = await N.requestPermissionsAsync();
    return Boolean(cur.granted);
  } catch {
    return false;
  }
}

export async function scoutConfigure(patch: Partial<Omit<ScoutConfig, "cats">> & { cats?: Partial<ScoutConfig["cats"]> }): Promise<ScoutStatus | null> {
  if (!scoutAvailable()) return null;
  if (patch.enabled) await allowNotifications();
  nativeJson("scoutConfigure", JSON.stringify(patch));
  return scoutStatus();
}

/** Looks now, instead of waiting for the next background check. Returns how many new suggestions were found. */
export async function scoutRunNow(): Promise<number> {
  if (!scoutAvailable()) return 0;
  const r = await callAsync("scoutRunNow");
  return r.ok ? Number(r.data) || 0 : 0;
}

/** Lets the background check see open tasks (so it can warn about overdue ones). */
export async function syncScoutTasks(kv: KV): Promise<void> {
  if (!scoutAvailable()) return;
  try {
    const { listTasks } = await import("./storage/store");
    nativeJson("scoutSetTasks", JSON.stringify(tasksForScout(await listTasks(kv, "open"))));
  } catch {
    // the next foreground tries again
  }
}

export function scoutFeedback(cat: string, verdict: "yes" | "no" | "reset"): void {
  if (scoutAvailable()) nativeJson("scoutFeedback", cat, verdict);
}

/** Plays a short spoken test now, the same way the morning briefing speaks. */
export function scoutTestBrief(): { ok: boolean; error?: string } {
  if (!scoutAvailable()) return { ok: false, error: "Not available on this phone." };
  const r = nativeJson("scoutTestBrief");
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

/** What happened the last time the briefing tried to speak, in plain words. */
export function scoutVoiceReport(): string {
  if (!scoutAvailable()) return "";
  const r = nativeJson("scoutVoiceReport");
  return r.ok ? String((r.data as { report?: string } | undefined)?.report ?? "") : "";
}

export function openVoiceSettings(): void {
  void Linking.sendIntent("com.android.settings.TTS_SETTINGS").catch(() => Linking.openSettings());
}

export function openBatterySettings(): void {
  void Linking.sendIntent("android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS").catch(() => Linking.openSettings());
}

/** What the background check found while the app was closed: dates and money become questions in Tasks & inbox (nothing becomes a task by itself). */
export async function ingestScoutFindings(kv: KV): Promise<number> {
  if (!scoutAvailable()) return 0;
  const res = nativeJson("scoutTakeFindings");
  const list = res.ok ? ((res.data as { findings?: ScoutFinding[] } | undefined)?.findings ?? []) : [];
  let n = 0;
  for (const f of list) {
    if (!inboxWorthy(f)) continue;
    try {
      const out = await suggestFromText(kv, `scout-${f.id}`, f.title.replace(/^[^:]+: /, ""), f.text);
      n += out.found;
    } catch {
      // one bad finding never blocks the rest
    }
  }
  return n;
}
