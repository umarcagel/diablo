/** Remembers the alarm or reminder Diablo made last, so a correction ("no, make it 3:41") can change it. */
import type { AlarmItem } from "../shared/alarms";
import type { KV } from "./storage/store";
import { reportError } from "./report-error";

const KEY = "diablo.lastalarm.v1";
export type Snap = { hour: number; minute: number; at?: string; label?: string; repeat: AlarmItem["repeat"] };
export type Last = { id: string; at: number; said: string; snap?: Snap; before?: Snap; lessonId?: string };

let said = "";
/** The words of the request being handled now (never a correction). */
export const setSaid = (t: string): void => { said = String(t ?? "").slice(0, 160); };
export const snapOf = (a: AlarmItem): Snap => ({ hour: a.hour, minute: a.minute, at: a.at, label: a.label, repeat: a.repeat });

export async function loadLast(kv: KV): Promise<Last | null> { try { const v = JSON.parse((await kv.getItem(KEY)) ?? "null") as Last | null; return v && typeof v.id === "string" ? v : null; } catch { return null; } }
export async function saveLast(kv: KV, l: Last): Promise<void> { try { await kv.setItem(KEY, JSON.stringify(l)); } catch (e) { reportError("last-alarm", e); /* ignore */ } }
export async function markAlarm(kv: KV, a: AlarmItem): Promise<void> { await saveLast(kv, { id: a.id, at: Date.now(), said, snap: snapOf(a) }); }
