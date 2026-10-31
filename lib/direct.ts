/**
 * Direct mode: the phone talks to OpenRouter itself using the key saved in
 * Menu > Model & API (kept in Android secure storage). No Diablo server is
 * needed, so the installed APK is fully self-contained.
 *
 * When no key is saved on the phone, the app falls back to a Diablo backend
 * if one is configured (EXPO_PUBLIC_API_BASE_URL).
 */
import * as SecureStore from "expo-secure-store";

import { API_BASE_URL } from "@/constants/oauth";
import { runAgentStep, type AgentStepInput } from "@/server/agent/run";
import type { AgentStepResult } from "@/shared/agent-tools";

export const KEY_NAME = "openrouter_api_key";
export const STT_MODEL = "openai/whisper-1";

/** True when this build has no backend to fall back to. */
export const HAS_BACKEND = Boolean(API_BASE_URL);

export const NEED_KEY_MESSAGE =
  "Add your OpenRouter key first: open the menu, choose Model & API, paste the key and tap Save.";

export async function getDeviceKey(): Promise<string | null> {
  try {
    const key = (await SecureStore.getItemAsync(KEY_NAME))?.trim();
    return key || null;
  } catch {
    return null;
  }
}

export function directAgentStep(input: AgentStepInput, apiKey: string): Promise<AgentStepResult> {
  return runAgentStep(input, { apiKey, referer: "https://diablo.app" });
}

export async function directTranscribe(base64: string, apiKey: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "Diablo",
      },
      body: JSON.stringify({
        model: STT_MODEL,
        input_audio: { data: base64, format: "m4a" },
        language: "en",
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
      const detail = body?.error?.message ? ` (${String(body.error.message).slice(0, 160)})` : "";
      if (response.status === 401 || response.status === 403) {
        throw new Error("OpenRouter rejected the API key. Open Model & API and enter it again.");
      }
      if (response.status === 402) {
        throw new Error("OpenRouter says this account has no credit left. Add credit and try again.");
      }
      throw new Error(`The transcription service failed (HTTP ${response.status})${detail}.`);
    }
    const result = (await response.json().catch(() => null)) as { text?: unknown } | null;
    if (!result || typeof result.text !== "string") {
      throw new Error("The transcription service returned an unexpected response.");
    }
    return result.text;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Transcription timed out. Check your connection and retry.");
    }
    if (error instanceof Error && /rejected|credit|transcription service/.test(error.message)) throw error;
    throw new Error("Couldn't reach OpenRouter. Check your connection and retry.");
  } finally {
    clearTimeout(timer);
  }
}
