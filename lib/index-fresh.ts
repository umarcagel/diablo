import { dueForRefresh, sinceSeconds } from "../shared/index-policy";
import { callAsync } from "./files-api";
import { nativeJson } from "./phone-control";

export const FRESH_KEY = "diablo.index.refreshed.v1"; // when the whole phone was last walked through
const NEW_KEY = "diablo.index.newcheck.v1"; // when Android was last asked for new files
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const store = async () => (await import("@react-native-async-storage/async-storage")).default;

/**
 * Opening Files: the saved list is shown at once, then this brings it up to date without anyone waiting.
 * 1) a quick look at what Android says is new since the last look; 2) only if the last full walk is over 6 hours old, a quiet full walk.
 * Returns true when something may have changed (so the numbers can be read again).
 */
export async function catchUp(): Promise<boolean> {
  let changed = false;
  try {
    const AS = await store();
    const now = Date.now();
    const lastNew = Number((await AS.getItem(NEW_KEY)) ?? 0);
    const lastFull = Number((await AS.getItem(FRESH_KEY)) ?? 0);
    const r = await callAsync("indexNewMedia", sinceSeconds(lastNew || lastFull, now));
    if (r.ok) {
      await AS.setItem(NEW_KEY, String(now));
      if (Number((r.data as { added?: number } | undefined)?.added ?? 0) > 0) changed = true;
    }
    if (dueForRefresh(lastFull, now)) {
      nativeJson("indexRefresh", true);
      await AS.setItem(FRESH_KEY, String(now));
      for (let i = 0; i < 100; i++) { // wait quietly, at most about a minute, for the walk to end
        await sleep(600);
        const st = nativeJson("indexStatus");
        if (!st.ok || !(st.data as { running?: boolean }).running) break;
      }
      changed = true;
    }
  } catch {
    /* the saved list stays as it is */
  }
  return changed;
}

/** The refresh button: walks the whole phone again now, and remembers when. */
export async function refreshNow(maxMs = 25000): Promise<void> {
  try {
    nativeJson("indexRefresh", false);
    (await store()).setItem(FRESH_KEY, String(Date.now())).catch(() => undefined);
    const end = Date.now() + maxMs;
    await sleep(400);
    while (Date.now() < end) {
      const st = nativeJson("indexStatus");
      if (!st.ok || !(st.data as { running?: boolean }).running) return;
      await sleep(600);
    }
  } catch {
    /* use what the index holds */
  }
}
