import { PROVIDERS, type ProviderId } from "@/shared/providers";
import { loadRuntimes } from "./providers-store";
import { nativeJson } from "./phone-control";
import { scoutAvailable } from "./scout";
import type { DiabloSettings } from "./settings";

/** Providers that speak the common chat format, in the order the background digest prefers them. Gemini uses its OpenAI-compatible address. */
const ORDER: ProviderId[] = ["groq", "mistral", "openrouter", "gemini"];
const GEMINI_OPENAI = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

/**
 * The background digest runs in the phone's own code, which cannot read the app's key vault. So while the switch is on, one provider's
 * key is handed over once; the phone seals it with its protected key store. Nothing else is sent anywhere.
 */
export async function syncDigestKey(settings: DiabloSettings): Promise<boolean> {
  if (!scoutAvailable()) return false;
  const runtimes = await loadRuntimes(settings);
  for (const id of ORDER) {
    const r = runtimes.find((x) => x.id === id);
    if (!r) continue;
    const info = PROVIDERS[id];
    const saved = r.model?.trim();
    const model = saved && !info.retiredModels?.includes(saved) ? saved : info.defaultModel;
    const url = id === "gemini" ? GEMINI_OPENAI : info.chatUrl;
    const res = nativeJson("scoutSetAi", JSON.stringify({ url, model, key: r.apiKey }));
    return res.ok && (res.data as { ok?: boolean } | undefined)?.ok === true;
  }
  return false;
}

export function clearDigestKey(): void {
  if (scoutAvailable()) nativeJson("scoutClearAi");
}
