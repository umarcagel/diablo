/** Remembers which screens are opened and when (names only). Local; part of the locked backup. */
import { cleanEvents, recordUse, usuals, usualLine, type UseEvent } from "../shared/usage";
import { brainOn } from "./brain";
import { kv } from "./storage";

export const USAGE_KEY = "diablo.usage.v1";

const load = async (): Promise<UseEvent[]> => {
  try { const raw = await kv.getItem(USAGE_KEY); const v = raw ? JSON.parse(raw) : []; return cleanEvents(v); } catch { return []; }
};

export async function noteUsed(key: string): Promise<void> {
  try {
    if (!(await brainOn())) return;
    const events = await load();
    const next = recordUse(events, key, new Date());
    if (next !== events) await kv.setItem(USAGE_KEY, JSON.stringify(next));
  } catch { /* never breaks the screen */ }
}

export async function usualLines(): Promise<string[]> {
  try { return usuals(await load()).slice(0, 4).map(usualLine); } catch { return []; }
}
