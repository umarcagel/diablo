/** The phone's way to ask one plain question of the AI keys the user has set up (default provider first). */
import { createAsker, type AskProvider } from "../shared/ask";
import { PROVIDERS, orderProviders } from "../shared/providers";
import { isCoolingDown } from "./failover";
import { loadRuntimes } from "./providers-store";
import { loadSettings } from "./settings";
import { kv } from "./storage";

export async function askProviders(): Promise<AskProvider[]> {
  const settings = await loadSettings(kv);
  const runtimes = await loadRuntimes(settings);
  const order = orderProviders(runtimes.map((r) => r.id), settings.defaultProvider, isCoolingDown);
  const out: AskProvider[] = [];
  for (const id of order) {
    const r = runtimes.find((x) => x.id === id);
    if (!r) continue;
    const info = PROVIDERS[id];
    const saved = r.model?.trim();
    out.push({ id, name: info.name, chatUrl: info.chatUrl, apiKey: r.apiKey, model: saved && !info.retiredModels?.includes(saved) ? saved : info.defaultModel, native: info.native });
  }
  return out;
}

export const asker = createAsker({ fetch: fetch as never, providers: askProviders });
export const ask = asker.ask;
