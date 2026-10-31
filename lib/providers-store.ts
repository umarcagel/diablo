/** API keys live in Android secure storage, one entry per provider. Never in settings or backups. */
import * as SecureStore from "expo-secure-store";

import { PROVIDER_ORDER, type ProviderId } from "@/shared/providers";
import type { DiabloSettings } from "./settings";
import type { ProviderRuntime } from "./failover";

/** OpenRouter keeps its original storage name so keys saved by earlier builds still work. */
export function keyName(id: ProviderId): string {
  return id === "openrouter" ? "openrouter_api_key" : `diablo_key_${id}`;
}

export async function getKey(id: ProviderId): Promise<string | null> {
  try {
    const key = (await SecureStore.getItemAsync(keyName(id)))?.trim();
    return key || null;
  } catch {
    return null;
  }
}

export function validateKey(raw: string): string | null {
  const key = raw.trim();
  if (key.length < 8) return "That key looks too short.";
  if (key.length > 300) return "That key looks too long.";
  if (/\s/.test(key)) return "A key has no spaces. Paste only the key itself.";
  return null;
}

export async function saveKey(id: ProviderId, raw: string): Promise<void> {
  await SecureStore.setItemAsync(keyName(id), raw.trim());
}

export async function removeKey(id: ProviderId): Promise<void> {
  await SecureStore.deleteItemAsync(keyName(id)).catch(() => undefined);
}

export async function configuredProviders(): Promise<ProviderId[]> {
  const out: ProviderId[] = [];
  for (const id of PROVIDER_ORDER) if (await getKey(id)) out.push(id);
  return out;
}

export async function loadRuntimes(settings: DiabloSettings): Promise<ProviderRuntime[]> {
  const out: ProviderRuntime[] = [];
  for (const id of PROVIDER_ORDER) {
    const apiKey = await getKey(id);
    if (apiKey) out.push({ id, apiKey, model: settings.models[id] });
  }
  return out;
}
