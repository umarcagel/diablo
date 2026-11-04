/** At most one gentle suggestion when the app opens (storage nearly full, old downloads). It never changes anything. */
import { oldDownloads, type FileEntry } from "../shared/phone-format";
import { canShow, downloadsSuggestion, storageSuggestion } from "../shared/suggest";
import { kv } from "./storage";
import { nativeBool, nativeJson } from "./phone-control";

const ON_KEY = "diablo.suggest.on.v1";
const LAST_KEY = "diablo.suggest.last.v1";

export async function suggestionsOn(): Promise<boolean> {
  return (await kv.getItem(ON_KEY).catch(() => null)) !== "0";
}
export const setSuggestions = (on: boolean) => kv.setItem(ON_KEY, on ? "1" : "0").catch(() => undefined);

export async function maybeSuggest(): Promise<string | null> {
  try {
    if (!(await suggestionsOn())) return null;
    const last = JSON.parse((await kv.getItem(LAST_KEY).catch(() => null)) ?? "{}") as Record<string, string>;
    const now = Date.now();
    const mark = async (key: string) => {
      last[key] = new Date(now).toISOString();
      await kv.setItem(LAST_KEY, JSON.stringify(last)).catch(() => undefined);
    };
    if (canShow(last, "storage", now)) {
      const st = nativeJson("phoneStatus");
      const msg = st.ok ? storageSuggestion(Number(st.data?.storageFreeBytes), Number(st.data?.storageTotalBytes)) : null;
      if (msg) {
        await mark("storage");
        return msg;
      }
    }
    if (canShow(last, "downloads", now) && nativeBool("hasAllFiles")) {
      const r = nativeJson("listFiles", "Download", 200);
      const old = oldDownloads(r.ok ? ((r.data?.items ?? []) as FileEntry[]) : [], now);
      const msg = downloadsSuggestion(old.length, old.reduce((n, f) => n + f.size, 0));
      if (msg) {
        await mark("downloads");
        return msg;
      }
    }
  } catch {
    /* suggestions are optional */
  }
  return null;
}
