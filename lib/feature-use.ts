/** Once a month: a short note listing parts of Diablo that have not been opened for a month. Never repeats within 30 days. */
import { FEATURES } from "../shared/features";
import { MONTH, unusedFeatures, useNoteText } from "../shared/feature-use";
import { cleanEvents } from "../shared/usage";
import { logActivity } from "./activity";
import { kv } from "./storage";
import { USAGE_KEY } from "./screen-use";

const LAST = "diablo.featureuse.last.v1";

export async function monthlyUseNote(announce: (text: string) => void, now = Date.now()): Promise<boolean> {
  try {
    const last = Number(await kv.getItem(LAST).catch(() => 0)) || 0;
    if (last && now - last < MONTH) return false;
    const raw = await kv.getItem(USAGE_KEY);
    const titles = unusedFeatures(cleanEvents(raw ? JSON.parse(raw) : []), FEATURES, now);
    if (!titles.length) return false;
    await kv.setItem(LAST, String(now));
    const text = useNoteText(titles);
    void logActivity({ tool: "usage", cat: "other", summary: text });
    announce(text);
    return true;
  } catch { return false; }
}
