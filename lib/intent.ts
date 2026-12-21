/** Diablo's local understanding (see shared/intent.ts): the learned phrasings, a counter of how much it handled alone, and the nightly practice. */
import { addExtras, gradeTaught, parseExtras, parseTeach, parseVerify, SKILL_IDS, teachPrompt, understand, verifyPrompt, type Extra, type Understood } from "../shared/intent";
import { chatWithFailover } from "./failover";
import { loadRuntimes } from "./providers-store";
import { loadSettings } from "./settings";
import { kv } from "./storage";

const EXTRA = "diablo.intentphrases.v1";
const STATS = "diablo.intent.stats.v1";
const LAST = "diablo.intentstudy.last.v1";
const EVERY = 6 * 3_600_000;
let cache: Extra[] | null = null;
let running = false;

export type IntentStats = { heard: number; byId: Record<string, number>; practised: number; right: number; learned: number; runs: number };
const none = (): IntentStats => ({ heard: 0, byId: {}, practised: 0, right: 0, learned: 0, runs: 0 });

async function extras(): Promise<Extra[]> {
  if (cache) return cache;
  try { cache = parseExtras(JSON.parse((await kv.getItem(EXTRA)) ?? "[]")); } catch { cache = []; }
  return cache;
}
export async function loadIntentStats(): Promise<IntentStats> {
  try { return { ...none(), ...(JSON.parse((await kv.getItem(STATS)) ?? "{}") as Partial<IntentStats>) }; } catch { return none(); }
}
const saveStats = (s: IntentStats) => kv.setItem(STATS, JSON.stringify(s)).catch(() => undefined);

/** What Diablo understands by itself, or null. Counts it, so the weekly note can say how much it handled alone. */
export async function understandLocal(text: string): Promise<Understood | null> {
  const u = understand(text, await extras());
  if (u) { const s = await loadIntentStats(); s.heard++; s.byId[u.id] = (s.byId[u.id] ?? 0) + 1; await saveStats(s); }
  return u;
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
