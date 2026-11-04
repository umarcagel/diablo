/** Talks to the user's own Google Apps Script bridge (see shared/google-api.ts). The web address and secret live in Android secure storage. */
import * as SecureStore from "expo-secure-store";

import { buildRequest, newToken, parseResponse, type GoogleResponse } from "../shared/google-api";

const URL_KEY = "diablo.google.url";
const TOKEN_KEY = "diablo.google.token";

export type GoogleConfig = { url: string; token: string };

export async function getGoogleConfig(): Promise<GoogleConfig | null> {
  try {
    const url = (await SecureStore.getItemAsync(URL_KEY))?.trim();
    const token = (await SecureStore.getItemAsync(TOKEN_KEY))?.trim();
    return url && token ? { url, token } : null;
  } catch {
    return null;
  }
}

/** The secret is created once and kept until the user disconnects, so a pasted script keeps working. */
export async function ensureToken(): Promise<string> {
  try {
    const existing = (await SecureStore.getItemAsync(TOKEN_KEY))?.trim();
    if (existing) return existing;
  } catch {
    /* create a new one below */
  }
  const c = (globalThis as unknown as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  const token = newToken(c?.getRandomValues ? (n) => Array.from(c.getRandomValues!(new Uint8Array(n))) : undefined);
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  return token;
}

export async function saveGoogleUrl(url: string): Promise<void> {
  await SecureStore.setItemAsync(URL_KEY, url.trim());
}

export async function disconnectGoogle(): Promise<void> {
  await SecureStore.deleteItemAsync(URL_KEY).catch(() => undefined);
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
}

export async function googleCall(action: string, params: Record<string, unknown> = {}, timeoutMs = 90000): Promise<GoogleResponse> {
  const cfg = await getGoogleConfig();
  if (!cfg) return { ok: false, error: "Google is not connected yet. Open Menu → Google & backups to connect it." };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(cfg.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: buildRequest(action, params, cfg.token), signal: ctl.signal });
    return parseResponse(await res.text());
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "AbortError" ? "Google took too long to answer." : "I couldn't reach Google. Check your internet connection." };
  } finally {
    clearTimeout(timer);
  }
}
