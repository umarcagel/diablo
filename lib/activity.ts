/** Activity log (strategy Phase 7): what Diablo did with its tools, kept on the phone. Never stores keys or audio. */
import type { TraceEntry } from "../shared/agent-tools";
import type { KV } from "./storage/store";

export type ActivityEntry = { at: string; tool: string; where: "server" | "device"; ok: boolean; summary: string };

const KEY = "diablo.activity.v1";
const MAX = 200;

export async function loadActivity(kv: KV): Promise<ActivityEntry[]> {
  try {
    const raw = await kv.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((e) => e && typeof e.summary === "string") : [];
  } catch {
    return [];
  }
}

export async function recordActivity(kv: KV, entries: TraceEntry[], now = new Date()): Promise<void> {
  if (entries.length === 0) return;
  try {
    const cur = await loadActivity(kv);
    const add: ActivityEntry[] = entries.map((t) => ({
      at: now.toISOString(),
      tool: t.tool,
      where: t.where,
      ok: t.ok,
      summary: t.summary.slice(0, 200),
    }));
    await kv.setItem(KEY, JSON.stringify([...cur, ...add].slice(-MAX)));
  } catch {
    /* logging must never break a turn */
  }
}

export async function clearActivity(kv: KV): Promise<void> {
  await kv.removeItem(KEY);
}
