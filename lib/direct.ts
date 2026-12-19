/**
 * Direct mode: the phone talks to the AI providers itself, using the keys saved
 * in Menu > AI providers (Android secure storage). No Diablo server is needed.
 * With no keys saved, the app falls back to a Diablo backend only if one is
 * configured (EXPO_PUBLIC_API_BASE_URL).
 */
import { API_BASE_URL } from "@/constants/oauth";
import type { AgentStepInput } from "@/server/agent/run";
import type { AgentStepResult } from "@/shared/agent-tools";
import type { ProviderId } from "@/shared/providers";
import { chatWithFailover, type SwitchInfo } from "./failover";
import { loadRuntimes } from "./providers-store";
import type { DiabloSettings } from "./settings";
import { transcribeWithFailover } from "./stt";
import { recordRequest } from "./usage";

export const HAS_BACKEND = Boolean(API_BASE_URL);

let lastProviderId: ProviderId | null = null;
/** Which provider answered most recently (Diablo's brain records who taught it what). */
export const lastProvider = (): ProviderId | null => lastProviderId;

export const NEED_KEY_MESSAGE =
  "Add an AI provider key first: open the menu, choose AI providers, paste a key and tap Save. Free keys: https://aistudio.google.com/apikey (Gemini) or https://openrouter.ai/keys (OpenRouter).";

/** Run one agent step on the phone. Returns null when no provider key is saved. */
export async function directStep(
  input: Omit<AgentStepInput, "model">,
  settings: DiabloSettings,
  onSwitch?: (info: SwitchInfo) => void,
): Promise<AgentStepResult | null> {
  const providers = await loadRuntimes(settings);
  if (providers.length === 0) return null;
  const { result, provider } = await chatWithFailover(input, {
    providers,
    defaultId: settings.defaultProvider,
    autoSwitch: settings.autoSwitch,
    onSwitch,
  });
  void recordRequest(provider);
  lastProviderId = provider;
  return result;
}

/** Transcribe a recording on the phone. Returns null when no provider key is saved. */
export async function directTranscribe(
  uri: string,
  readBase64: () => Promise<string>,
  settings: DiabloSettings,
  onSwitch?: (info: SwitchInfo) => void,
): Promise<string | null> {
  const providers = await loadRuntimes(settings);
  if (providers.length === 0) return null;
  const { text } = await transcribeWithFailover({
    providers,
    defaultId: settings.defaultProvider,
    autoSwitch: settings.autoSwitch,
    makeFilePart: () => ({ uri, name: "diablo.m4a", type: "audio/m4a" }),
    readBase64,
    onSwitch,
  });
  return text;
}

/** Send one tiny request to a single provider so the user can verify a key. */
export async function testProvider(
  id: ProviderId,
  apiKey: string,
  model?: string,
): Promise<{ ok: true; reply: string } | { ok: false; error: string }> {
  try {
    const { result, provider } = await chatWithFailover(
      { messages: [{ role: "user", content: "Reply with just the word OK." }] },
      { providers: [{ id, apiKey, model }], defaultId: id, autoSwitch: false },
    );
    return result.type === "final"
      ? { ok: true, reply: result.text.slice(0, 40) }
      : { ok: true, reply: "(tool request)" };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The test failed." };
  }
}
