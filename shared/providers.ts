/**
 * AI provider registry and ordering.
 *
 * All four providers speak the OpenAI chat-completions dialect, so one agent
 * loop serves them all. Speech-to-text is offered by OpenRouter, Groq and
 * Mistral (Gemini's OpenAI-compatible endpoint has no transcription route).
 */

import { GEMINI_MODEL, GEMINI_URL } from "./gemini";

export type ProviderId = "openrouter" | "gemini" | "groq" | "mistral";

/** Fixed fallback order after the user's chosen default. */
export const PROVIDER_ORDER: readonly ProviderId[] = ["openrouter", "gemini", "groq", "mistral"];

export type SttSpec =
  | { kind: "openrouter-json"; url: string; model: string }
  | { kind: "multipart"; url: string; model: string };

export type ProviderInfo = {
  id: ProviderId;
  name: string;
  chatUrl: string;
  defaultModel: string;
  /** Tried in order when the chosen model no longer exists. */
  fallbackModels?: string[];
  /** Models the provider has shut down; a saved override naming one is ignored. */
  retiredModels?: string[];
  /** Where the user creates a key (shown as plain text in the app). */
  keyHelp: string;
  keyPlaceholder: string;
  /** Providers with their own request format instead of the OpenAI one. */
  native?: "gemini";
  /** OpenRouter accepts extra routing fields that other providers reject. */
  openRouterExtras: boolean;
  /** Send only basic JSON-schema fields for tools (Gemini rejects some keywords). */
  simpleSchemas: boolean;
  stt?: SttSpec;
};

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    chatUrl: "https://openrouter.ai/api/v1/chat/completions",
    defaultModel: "openrouter/free",
    retiredModels: ["openrouter/auto"],
    keyHelp: "openrouter.ai/keys",
    keyPlaceholder: "sk-or-v1-...",
    openRouterExtras: true,
    simpleSchemas: false,
    stt: { kind: "openrouter-json", url: "https://openrouter.ai/api/v1/audio/transcriptions", model: "openai/whisper-1" },
  },
  gemini: {
    id: "gemini",
    name: "Gemini",
    chatUrl: GEMINI_URL,
    defaultModel: GEMINI_MODEL,
    native: "gemini",
    keyHelp: "aistudio.google.com/apikey",
    keyPlaceholder: "AIza...",
    openRouterExtras: false,
    simpleSchemas: true,
  },
  groq: {
    id: "groq",
    name: "Groq",
    chatUrl: "https://api.groq.com/openai/v1/chat/completions",
    defaultModel: "openai/gpt-oss-120b",
    fallbackModels: ["openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
    retiredModels: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "qwen/qwen3-32b"],
    keyHelp: "console.groq.com/keys",
    keyPlaceholder: "gsk_...",
    openRouterExtras: false,
    simpleSchemas: true,
    stt: { kind: "multipart", url: "https://api.groq.com/openai/v1/audio/transcriptions", model: "whisper-large-v3-turbo" },
  },
  mistral: {
    id: "mistral",
    name: "Mistral",
    chatUrl: "https://api.mistral.ai/v1/chat/completions",
    defaultModel: "mistral-small-latest",
    keyHelp: "console.mistral.ai/api-keys",
    keyPlaceholder: "Paste your Mistral key",
    openRouterExtras: false,
    simpleSchemas: true,
    stt: { kind: "multipart", url: "https://api.mistral.ai/v1/audio/transcriptions", model: "voxtral-mini-latest" },
  },
};

export function isProviderId(v: unknown): v is ProviderId {
  return typeof v === "string" && (PROVIDER_ORDER as readonly string[]).includes(v);
}

/**
 * Order the providers to try: the default first, then the rest in fixed
 * order. Providers that are cooling down after a rate limit go to the back
 * (they are still tried last, so a single provider is never locked out).
 */
export function orderProviders(
  configured: readonly ProviderId[],
  defaultId: ProviderId,
  isCoolingDown: (id: ProviderId) => boolean = () => false,
): ProviderId[] {
  const have = new Set(configured);
  const base = [defaultId, ...PROVIDER_ORDER.filter((p) => p !== defaultId)].filter((p) => have.has(p));
  return [...base.filter((p) => !isCoolingDown(p)), ...base.filter((p) => isCoolingDown(p))];
}

/** Providers that can transcribe speech, in the order they should be tried. */
export function sttProviders(ordered: readonly ProviderId[]): ProviderId[] {
  return ordered.filter((p) => PROVIDERS[p].stt);
}
