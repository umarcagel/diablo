/** Background log lines written by the native side while the app is closed; this turns them into activity-log entries. Pure and unit tested. */
import type { Act, Cat } from "./activity-log";

const CATS: readonly Cat[] = ["file", "note", "task", "alarm", "backup", "sync", "device", "ai", "phone", "other"];

/** Reads the JSON array the native side hands over. Bad lines are skipped, never thrown on. */
export function parseNativeLog(raw: unknown): Array<Partial<Act>> {
  let list: unknown;
  try { list = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return []; }
  if (!Array.isArray(list)) return [];
  const out: Array<Partial<Act>> = [];
  for (const e of list as Array<Record<string, unknown>>) {
    if (!e || typeof e.summary !== "string" || !e.summary.trim()) continue;
    const at = typeof e.at === "number" ? new Date(e.at).toISOString() : typeof e.at === "string" ? e.at : undefined;
    const a: Partial<Act> = { summary: e.summary, tool: typeof e.tool === "string" ? e.tool : "Diablo", where: "device", ok: e.ok !== false };
    if (at && !Number.isNaN(Date.parse(at))) a.at = at;
    if (typeof e.cat === "string" && (CATS as readonly string[]).includes(e.cat)) a.cat = e.cat as Cat;
    if (typeof e.who === "string" && e.who) a.who = e.who;
    if (typeof e.size === "number" && e.size >= 0) a.size = e.size;
    out.push(a);
  }
  return out;
}
