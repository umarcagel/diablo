/**
 * Study with the app closed. The phone's own background job asks the general questions (see Study.kt) and keeps the answers;
 * here the app hands over the questions and providers, then learns from the answers (through the same trust rules as always).
 */
import { Platform } from "react-native";
import { learn } from "../shared/brain/knowledge";
import { planStudy } from "../shared/brain/study";
import { PROVIDERS, type ProviderId } from "../shared/providers";
import { brainOn, loadFacts, loadStudy, saveFacts, saveStudy } from "./brain";
import { hasModule, nativeJson } from "./phone-control";
import { loadRuntimes } from "./providers-store";
import { loadSettings } from "./settings";
import { kv } from "./storage";

const ORDER: ProviderId[] = ["groq", "mistral", "openrouter", "gemini"];
const GEMINI_OPENAI = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

const available = (): boolean => Platform.OS === "android" && hasModule();

/** Learn from what the background job collected. Returns how many answers became knowledge. */
export async function ingestBackground(): Promise<number> {
  if (!available() || !(await brainOn())) return 0;
  const res = nativeJson("studyTake");
  const data = res.data as { results?: Array<{ q?: string; a?: string; by?: string; at?: number; k?: string }>; last?: number } | undefined;
  const list = Array.isArray(data?.results) ? data!.results! : [];
  if (!list.length) return 0;
  let facts = await loadFacts();
  let n = 0;
  let newest = 0;
  for (const r of list) {
    if (typeof r.q !== "string" || typeof r.a !== "string") continue;
    const before = facts;
    facts = learn(facts, r.q, r.a, String(r.by ?? "background"));
    if (facts !== before) n++;
    newest = Math.max(newest, Number(r.at) || 0);
  }
  await saveFacts(facts);
  const st = await loadStudy();
  await saveStudy({ ...st, last: Math.max(st.last, newest), learned: st.learned + n, asked: st.asked + list.length });
  return n;
}

/** Hand the background job tomorrow's questions and the providers it may use. */
export async function syncBackgroundPlan(): Promise<boolean> {
  if (!available() || !(await brainOn())) return false;
  const settings = await loadSettings(kv);
  const runtimes = await loadRuntimes(settings);
  const providers: Array<{ id: string; url: string; model: string; key: string }> = [];
  for (const id of ORDER) {
    const r = runtimes.find((x) => x.id === id);
    if (!r) continue;
    const info = PROVIDERS[id];
    const saved = r.model?.trim();
    const model = saved && !info.retiredModels?.includes(saved) ? saved : info.defaultModel;
    providers.push({ id, url: id === "gemini" ? GEMINI_OPENAI : info.chatUrl, model, key: r.apiKey });
  }
  if (!providers.length) return false;
  const jobs = planStudy(await loadFacts(), await loadStudy(), providers.map((p) => p.id), 24);
  const plan = jobs.map((j) => (j.kind === "verify" ? { k: "verify", q: j.q, avoid: j.avoid } : { k: "learn", q: j.q, avoid: [] }));
  const res = nativeJson("studySetup", JSON.stringify({ providers, plan }));
  return res.ok;
}
