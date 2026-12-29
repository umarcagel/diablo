/** Diablo Builder on the phone: keeps the token safe and plugs the phone's storage, keys and activity log into the shared engine (shared/builder-engine.ts). */
import * as SecureStore from "expo-secure-store";

import { PROVIDERS, type ProviderId } from "../shared/providers";
import { createBuilder, validToken as validTokenShared, BRANCH_NOTE as BRANCH, type BuilderState, type NeedItem, type Outcome } from "../shared/builder-engine";
import { logActivity } from "./activity";
import { getKey } from "./providers-store";
import { kv } from "./storage";

const TOKEN = "diablo_github_token";
const STATE = "diablo.builder.v1";
const BUILD_ORDER: ProviderId[] = ["openrouter", "groq", "mistral"];

export type { BuilderState, NeedItem, Outcome };

export async function getToken(): Promise<string | null> {
  try { return (await SecureStore.getItemAsync(TOKEN))?.trim() || null; } catch { return null; }
}

const engine = createBuilder({
  fetch: fetch as never,
  getToken,
  setToken: (t) => SecureStore.setItemAsync(TOKEN, t),
  deleteToken: () => SecureStore.deleteItemAsync(TOKEN),
  loadRaw: () => kv.getItem(STATE),
  saveRaw: (s) => kv.setItem(STATE, s),
  providers: async () => {
    const out = [];
    for (const id of BUILD_ORDER) {
      const key = await getKey(id);
      if (key) out.push({ id, name: PROVIDERS[id].name, chatUrl: PROVIDERS[id].chatUrl, apiKey: key, defaultModel: PROVIDERS[id].defaultModel });
    }
    return out;
  },
  log: (summary, ok = true) => void logActivity({ tool: "builder", summary, cat: "ai", ok }),
});

export const validToken = validTokenShared;
export const loadBuilder = engine.load;
export const setModel = engine.setModel;
export const addNeed = engine.addNeed;
export const connect = engine.connect;
export const disconnect = engine.disconnect;
export const askCode = engine.askCode;
export const makePlan = engine.makePlan;
export const buildNewApp = engine.buildNewApp;
export const changeApp = engine.changeApp;
export const buildSelfChange = engine.buildSelfChange;
export const advance = engine.advance;
export const startMerge = engine.startMerge;
export const stopProject = engine.stopProject;
export const publishWeb = engine.publishWeb;
export const BRANCH_NOTE = BRANCH;
