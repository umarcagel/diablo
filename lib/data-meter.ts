/** Data meter on the phone: reads what the native meter counted (Wi-Fi and mobile data per day), the plan, live speed and per-app use. */
import { Platform } from "react-native";

import { answer, parseDataQuestion, parseDays, parsePlan, type Days, type Plan } from "../shared/data-meter";
import { callAsync } from "./files-api";
import { kv } from "./storage";

type Meter = {
  overlayInfo(): string; overlaySet(on: boolean, size: number, pos: number): boolean; overlayOpenSettings(): boolean;
  meterRestore(json: string): number;
  meterDetails(): boolean; meterSetDetails(on: boolean): boolean; meterTapped(): boolean;
  meterOn(): boolean; meterSet(on: boolean): boolean; meterEnsure(): boolean; meterStats(): string; meterLive(): string; meterBoot(): string;
  meterPlan(json: string): boolean; meterPlanUsed(): number; meterApps(days: number): string; meterHasUsage(): boolean;
};
const native = (): Meter | null => {
  try { return Platform.OS === "android" ? ((globalThis as unknown as { expo?: { modules?: { DiabloLink?: Meter } } }).expo?.modules?.DiabloLink ?? null) : null; } catch { return null; }
};
const json = (s: unknown): Record<string, unknown> => { try { return JSON.parse(String(s)) as Record<string, unknown>; } catch { return {}; } };

export const meterSupported = (): boolean => { const n = native(); return !!n && typeof n.meterStats === "function"; };

/** Starts the status-bar meter unless the person switched it off. On by default. Safe to call on every start. */
export function ensureMeter(): void { try { native()?.meterEnsure?.(); } catch { /* older build */ } void mirrorMeter(); }

export type MeterData = { days: Days; on: boolean; plan: Plan | null };
export async function loadMeter(): Promise<MeterData> {
  try {
    const o = json(native()?.meterStats());
    return { days: parseDays(o.days), on: o.on !== false, plan: parsePlan(o.plan) };
  } catch { return { days: {}, on: false, plan: null }; }
}
export type OverlayInfo = { on: boolean; size: number; pos: number; can: boolean };
export function overlayInfo(): OverlayInfo {
  try {
    const o = json(native()?.overlayInfo());
    return { on: o.on !== false, size: Math.min(30, Math.max(10, Number(o.size) || 16)), pos: [0, 1, 2].includes(Number(o.pos)) ? Number(o.pos) : 2, can: o.can === true };
  } catch { return { on: true, size: 16, pos: 2, can: false }; }
}
export const setOverlay = (on: boolean, size: number, pos: number): boolean => { try { return !!native()?.overlaySet(on, size, pos); } catch { return false; } };
export const openOverlaySettings = (): void => { try { native()?.overlayOpenSettings(); } catch { /* ignore */ } };
export const meterDetails = (): boolean => { try { return !!native()?.meterDetails(); } catch { return false; } };
export const setMeterDetails = (on: boolean): boolean => { try { return !!native()?.meterSetDetails(on); } catch { return false; } };
/** True once after the speed notification was tapped. */
export const meterTapped = (): boolean => { try { return !!native()?.meterTapped(); } catch { return false; } };
export const setMeterOn = (on: boolean): boolean => { try { return !!native()?.meterSet(on); } catch { return false; } };
export function savePlan(plan: Plan | null): boolean {
  try { return !!native()?.meterPlan(JSON.stringify(plan ?? { limit: 0 })); } catch { return false; }
}
/** The last 60 seconds of traffic, [received, sent] per second. */
export function liveSamples(): Array<[number, number]> {
  try {
    const v = JSON.parse(String(native()?.meterLive() ?? "[]")) as unknown;
    return Array.isArray(v) ? v.filter((x): x is [number, number] => Array.isArray(x) && x.length === 2).slice(-60) : [];
  } catch { return []; }
}
/** Since the phone last started: Wi-Fi received/sent, mobile received/sent. */
export function sinceBoot(): [number, number, number, number] {
  try { const v = JSON.parse(String(native()?.meterBoot() ?? "[]")) as number[]; return [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0]; } catch { return [0, 0, 0, 0]; }
}

export type AppUse = { n: string; p: string; w: number; m: number };
export type AppsResult = { ok: true; apps: AppUse[] } | { ok: false; error: string };
export function hasUsageAccess(): boolean { try { return !!native()?.meterHasUsage(); } catch { return false; } }
export const openUsageAccess = (): Promise<unknown> => callAsync("openUsageAccess");
export function loadApps(days: number): AppsResult {
  try {
    const o = json(native()?.meterApps(days));
    if (o.ok === true && Array.isArray(o.apps)) return { ok: true, apps: (o.apps as AppUse[]).filter((a) => a && typeof a.n === "string").slice(0, 40) };
    return { ok: false, error: o.error === "needs_usage_access" ? "needs_usage_access" : String(o.error ?? "No numbers.") };
  } catch { return { ok: false, error: "No numbers." }; }
}

/** "how much data did I use today", "how much data is left". Null for other sentences. */
export async function dataReply(text: string): Promise<string | null> {
  const q = parseDataQuestion(text);
  if (!q || !meterSupported()) return null;
  const d = await loadMeter();
  return answer(q, d.days, d.plan, new Date());
}

/** The key the data history is copied to, so it goes into every locked backup. */
export const METER_KEY = "diablo.meter.history.v1";
/** Copies the whole day-by-day history into storage (only when it changed), so a backup always has it. */
export async function mirrorMeter(): Promise<void> {
  try {
    const o = json(native()?.meterStats());
    if (!o.days || !Object.keys(o.days as object).length) return;
    const text = JSON.stringify(o.days);
    if ((await kv.getItem(METER_KEY)) !== text) await kv.setItem(METER_KEY, text);
  } catch { /* best effort */ }
}
/** Puts days from a backup back: for each day the larger number wins, so nothing shrinks. Returns how many days changed. */
export function restoreMeter(text: string): number {
  try { return Number(native()?.meterRestore(text)) || 0; } catch { return 0; }
}
