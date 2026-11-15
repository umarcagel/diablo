/** Keeps notes in step with Google Drive: when the app starts, after a change (once things calm down), and when the app comes back to the front. */
import { AppState } from "react-native";

import { getGoogleConfig, googleCall } from "./google";
import { onNotesChanged } from "./notes-events";
import { lastNotesSync, syncNotes, type SyncResult } from "./notes-sync";
import { kv } from "./storage";

const CHANGE_DELAY_MS = 15_000;
const STALE_MS = 30 * 60_000;

export function syncNotesNow(): Promise<SyncResult> {
  return syncNotes({
    kv,
    google: (a, p) => googleCall(a, p) as ReturnType<Parameters<typeof syncNotes>[0]["google"]>,
    connected: async () => Boolean(await getGoogleConfig()),
  });
}

/** Call once when the app starts. Returns a function that stops it. */
export function startNotesAutoSync(onDone?: (r: SyncResult) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const go = () => void syncNotesNow().then((r) => onDone?.(r)).catch(() => {});
  const later = (ms: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(go, ms);
  };
  later(3000);
  const offChange = onNotesChanged(() => later(CHANGE_DELAY_MS));
  const sub = AppState.addEventListener("change", (st) => {
    if (st !== "active") return;
    void lastNotesSync(kv).then((r) => {
      if (!r || Date.now() - Date.parse(r.at) > STALE_MS) later(1500);
    });
  });
  return () => {
    if (timer) clearTimeout(timer);
    offChange();
    sub.remove();
  };
}
