/** Diablo's local understanding (see shared/intent.ts): the learned phrasings, a counter of how much it handled alone, and the nightly practice. */
import { addBlocked, addExtras, aloneLine, gradeTaught, isCorrection, judge, meaning, parseBlocked, parseExtras, parseTeach, parseVerify, SKILL_IDS, teachPrompt, understand, verifyPrompt, type Extra, type Understood } from "../shared/intent";
import { chatWithFailover } from "./failover";
import { loadRuntimes } from "./providers-store";
import { loadSettings } from "./settings";
import { kv } from "./storage";

const EXTRA = "diablo.intentphrases.v1";
const STATS = "diablo.intent.stats.v1";
const LAST = "diablo.intentstudy.last.v1";
const BLOCKED = "diablo.intent.blocked.v1";
const EVERY = 6 * 3_600_000;
let cache: Extra[] | null = null;
let blockedCache: string[] | null = null;
let lastHeard: { text: string; at: number } | null = null;
let running = false;

export type IntentStats = { aiSame?: number; fromAI?: number; disagreed?: number; corrected?: number; heard: number; byId: Record<string, number>; practised: number; right: number; learned: number; runs: number };
const none = (): IntentStats => ({ heard: 0, byId: {}, practised: 0, right: 0, learned: 0, runs: 0 });

async function extras(): Promise<Extra[]> {
  if (cache) return cache;
  try { cache = parseExtras(JSON.parse((await kv.getItem(EXTRA)) ?? "[]")); } catch { cache = []; }
  return cache;
}
async function blocked(): Promise<string[]> {
  if (blockedCache) return blockedCache;
  try { blockedCache = parseBlocked(JSON.parse((await kv.getItem(BLOCKED)) ?? "[]")); } catch { blockedCache = []; }
  return blockedCache;
}
/** What this phone learned, for sharing with its own other devices. */
export const loadLearned = async (): Promise<{ phrases: Extra[]; blocked: string[] }> => ({ phrases: await extras(), blocked: await blocked() });
/** Keep what another of our devices taught us (already merged and checked by shared/learn-pack). */
export async function saveLearned(phrases: Extra[], blockedKeys: string[]): Promise<void> {
  cache = parseExtras(phrases);
  blockedCache = parseBlocked(blockedKeys);
  await kv.setItem(EXTRA, JSON.stringify(cache));
  await kv.setItem(BLOCKED, JSON.stringify(blockedCache));
}
export async function loadIntentStats(): Promise<IntentStats> {
  try { return { ...none(), ...(JSON.parse((await kv.getItem(STATS)) ?? "{}") as Partial<IntentStats>) }; } catch { return none(); }
}
const saveStats = (s: IntentStats) => kv.setItem(STATS, JSON.stringify(s)).catch(() => undefined);

/** What Diablo understands by itself, or null. Counts it, so the weekly note can say how much it handled alone. */
export async function understandLocal(text: string): Promise<Understood | null> {
  const u = understand(text, await extras(), await blocked());
  if (u) { const s = await loadIntentStats(); s.heard++; s.byId[u.id] = (s.byId[u.id] ?? 0) + 1; await saveStats(s); lastHeard = { text, at: Date.now() }; }
  return u;
}

/** "No, not that" right after Diablo acted on its own reading: never read that sentence that way again. */
export async function noteCorrection(text: string): Promise<boolean> {
  try {
    const h = lastHeard;
    lastHeard = null;
    if (!h || Date.now() - h.at > 120_000 || !isCorrection(text)) return false;
    const key = meaning(h.text).join(" ");
    blockedCache = addBlocked(await blocked(), key);
    await kv.setItem(BLOCKED, JSON.stringify(blockedCache));
    const s = await loadIntentStats();
    await saveStats({ ...s, corrected: (s.corrected ?? 0) + 1 });
    return true;
  } catch { return false; }
}

/** After the AI finished a turn: compare with Diablo's own reading, learn what it missed, remember what it got wrong. */
export async function fuseWithAI(text: string, executed: Array<{ name: string; ok: boolean }>): Promise<string> {
  try {
    const cur = await extras();
    const v = judge(text, executed, cur, await blocked());
    if (v.outcome === "ai-only") return v.outcome;
    const s = await loadIntentStats();
    if (v.outcome === "agree") s.aiSame = (s.aiSame ?? 0) + 1;
    if (v.outcome === "disagree") s.disagreed = (s.disagreed ?? 0) + 1;
    if (v.block) { blockedCache = addBlocked(await blocked(), v.block); await kv.setItem(BLOCKED, JSON.stringify(blockedCache)); }
    if (v.learn) {
      const next = addExtras(cur, [v.learn]);
      if (next.length !== cur.length || next.some((x, i) => x !== cur[i])) { cache = next; await kv.setItem(EXTRA, JSON.stringify(next)); s.fromAI = (s.fromAI ?? 0) + 1; }
    }
    await saveStats(s);
    return v.outcome;
  } catch { return "ai-only"; }
}

/** One line for the weekly note: how much Diablo did alone. */
export async function aloneSummary(): Promise<string> {
  const s = await loadIntentStats();
  return aloneLine(s.heard, s.aiSame ?? 0, s.corrected ?? 0);
}

/** Every six hours: a provider writes varied phrasings, Diablo checks which it already understands, a second provider confirms the rest. */
export async function runIntentStudy(force = false): Promise<number> {
  if (running) return 0;
  running = true;
  try {
    const last = Number(await kv.getItem(LAST)) || 0;
    if (!force && last && Date.now() - last < EVERY) return 0;
    const runtimes = await loadRuntimes(await loadSettings(kv));
    if (!runtimes.length) return 0;
    const st = await loadIntentStats();
    const ask = async (r: (typeof runtimes)[number], prompt: string): Promise<string> => {
      const { result } = await chatWithFailover({ messages: [{ role: "user", content: prompt }], context: { timezone: undefined, allowedTools: [] } }, { providers: [r], defaultId: r.id, autoSwitch: false });
      return result.type === "final" ? result.text : "";
    };
    const start = (st.runs * 4) % SKILL_IDS.length;
    const ids = [0, 1, 2, 3].map((i) => SKILL_IDS[(start + i) % SKILL_IDS.length]);
    const teacher = runtimes[st.runs % runtimes.length];
    const taught = parseTeach(await ask(teacher, teachPrompt(ids)));
    if (!taught.length) return 0;
    const cur = await extras();
    const { right, wrong } = gradeTaught(taught, cur);
    let learned = 0;
    const second = runtimes.find((r) => r.id !== teacher.id);
    if (wrong.length && second) {
      const yes = parseVerify(await ask(second, verifyPrompt(wrong)), wrong.length);
      const keep = wrong.filter((_, i) => yes[i]);
      const next = addExtras(cur, keep);
      learned = next.length - cur.length;
      if (learned) { cache = next; await kv.setItem(EXTRA, JSON.stringify(next)); }
    }
    await kv.setItem(LAST, String(Date.now()));
    await saveStats({ ...(await loadIntentStats()), runs: st.runs + 1, practised: st.practised + taught.length, right: st.right + right.length, learned: st.learned + learned });
    return learned;
  } catch { return 0; } finally { running = false; }
}
