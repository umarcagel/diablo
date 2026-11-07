import type { KV } from "../storage/store";
import { parseStoredOffers, serializeOffers } from "../../shared/research-persist";
import { researchStore } from "./store";

const KEY = "diablo.research.v1";

/** Brings back the prices collected before the app was closed, and keeps saving them as they change. Call once at start. */
export async function startResearchPersistence(kv: Pick<KV, "getItem" | "setItem">): Promise<void> {
  try {
    const saved = parseStoredOffers(await kv.getItem(KEY));
    if (saved.length && !researchStore.get().length) researchStore.add(saved);
  } catch {
    // Saved prices are a convenience; never block the app.
  }
  researchStore.subscribe(() => {
    void kv.setItem(KEY, serializeOffers(researchStore.get())).catch(() => {});
  });
}
