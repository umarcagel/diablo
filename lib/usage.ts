/** A tiny local counter of AI requests per provider per day, so the user can see where credits go. */
import type { ProviderId } from "../shared/providers";
import { kv } from "./storage";

// Not "diablo.usage.v1": that key holds the screen-use list (lib/screen-use.ts). Sharing it corrupted both.
const KEY = "diablo.usage.requests.v1";
type Usage = Record<string, Record<string, number>>;

const today = () => new Date().toISOString().slice(0, 10);

async function load(): Promise<Usage> {
  try {
    const raw = await kv.getItem(KEY);
    return raw ? (JSON.parse(raw) as Usage) : {};
  } catch {
    return {};
  }
}

export async function recordRequest(provider: ProviderId): Promise<void> {
  try {
    const u = await load();
    const day = (u[today()] ??= {});
    day[provider] = (day[provider] ?? 0) + 1;
    for (const d of Object.keys(u).sort().slice(0, -14)) delete u[d];
    await kv.setItem(KEY, JSON.stringify(u));
  } catch {
    /* counting is best effort */
  }
}

export async function usageToday(): Promise<Record<string, number>> {
  return (await load())[today()] ?? {};
}

export async function usageWeekTotal(): Promise<number> {
  const u = await load();
  return Object.keys(u)
    .sort()
    .slice(-7)
    .reduce((sum, d) => sum + Object.values(u[d]).reduce((a, b) => a + b, 0), 0);
}
