import { buildDigestPrompt, digestDue, parseDigest, type DigestInput, type DigestItem } from "@/shared/scout-digest";
import { directStep } from "./direct";
import { scoutAvailable } from "./scout";
import { nativeJson } from "./phone-control";
import type { DiabloSettings } from "./settings";
import type { KV } from "./storage/store";

const KEY = "diablo.scout.digest.v1";
export type DigestState = { enabled: boolean; lastRun: number; seen: string[] };

export async function loadDigest(kv: KV): Promise<DigestState> {
  try {
    const o = JSON.parse((await kv.getItem(KEY)) ?? "{}") as Partial<DigestState>;
    return { enabled: o.enabled === true, lastRun: Number(o.lastRun) || 0, seen: Array.isArray(o.seen) ? o.seen.filter((x) => typeof x === "string").slice(-100) : [] };
  } catch {
    return { enabled: false, lastRun: 0, seen: [] };
  }
}

export async function setDigestEnabled(kv: KV, enabled: boolean): Promise<void> {
  const s = await loadDigest(kv);
  await kv.setItem(KEY, JSON.stringify({ ...s, enabled }));
}

async function notify(items: DigestItem[]): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const N = require("expo-notifications");
    const perm = await N.getPermissionsAsync();
    if (!perm.granted) return;
    for (const it of items) await N.scheduleNotificationAsync({ content: { title: it.title, body: it.why ? `${it.why}${it.name ? ` (${it.name})` : ""}` : it.name || "From your files and notes" }, trigger: null });
  } catch {
    // notifications are best effort
  }
}

/**
 * Once a day (when the app is open) and only if switched on: sends a few short, non-private snippets from recent screenshots,
 * documents and notes to the person's own AI provider, and shows what it picks as notifications. One request per run.
 */
export async function runDigestIfDue(kv: KV, settings: DiabloSettings, force = false): Promise<number> {
  if (!scoutAvailable()) return 0;
  const st = await loadDigest(kv);
  const now = Date.now();
  if (!force && (!st.enabled || !digestDue(st.lastRun, now))) return 0;
  const res = nativeJson("scoutDigestInputs", Math.max(now - 3 * 86400000, st.lastRun || 0), 12);
  const rows = ((res.data as { items?: DigestInput[] } | undefined)?.items ?? []).filter((x) => x && typeof x.text === "string");
  await kv.setItem(KEY, JSON.stringify({ ...st, lastRun: now }));
  if (rows.length === 0) return 0;
  try {
    const out = await directStep({ messages: [{ role: "user", content: buildDigestPrompt(rows) }], context: { allowedTools: [] } }, settings);
    if (!out || out.type !== "final") return 0;
    const fresh = parseDigest(out.text).filter((i) => !st.seen.includes(i.title.toLowerCase()));
    if (fresh.length === 0) return 0;
    await kv.setItem(KEY, JSON.stringify({ ...st, lastRun: now, seen: [...st.seen, ...fresh.map((i) => i.title.toLowerCase())].slice(-100) }));
    await notify(fresh);
    return fresh.length;
  } catch {
    return 0;
  }
}
