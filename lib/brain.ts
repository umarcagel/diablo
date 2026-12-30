/** Diablo's own knowledge on this phone: stored privately, used before any AI provider is asked (see shared/brain). */
import { feedback, learn, mergeFacts, parseFacts, prune, recall, shareable, stats, sureEnough, used, type Fact } from "../shared/brain/knowledge";
import { noteFor } from "../shared/confidence";
import { isGeneral } from "../shared/brain/private";
import { emptyStudy, type StudyState } from "../shared/brain/study";
import { kv } from "./storage";
import { reportError } from "./report-error";

const FACTS = "diablo.brain.facts.v1";
const STUDY = "diablo.brain.study.v1";
const ON = "diablo.brain.on.v1";

let cache: Fact[] | null = null;
let lastServed: { id: string; at: number } | null = null;
let lastQuestion: { q: string; at: number } | null = null;
let skipUntil = 0;
let dirty = false;

export async function loadFacts(): Promise<Fact[]> {
  if (cache) return cache;
  try { cache = parseFacts(await kv.getItem(FACTS)); } catch { cache = []; }
  return cache;
}

export async function saveFacts(list: Fact[]): Promise<void> {
  cache = list;
  dirty = true;
  try { await kv.setItem(FACTS, JSON.stringify(list)); } catch (e) { reportError("brain", e); /* best effort */ }
}

export const takeDirty = (): boolean => { const d = dirty; dirty = false; return d; };
export const markDirty = (): void => { dirty = true; };

export async function brainOn(): Promise<boolean> {
  try { return (await kv.getItem(ON)) !== "off"; } catch { return true; }
}
export async function setBrainOn(on: boolean): Promise<void> {
  try { await kv.setItem(ON, on ? "on" : "off"); } catch (e) { reportError("brain", e); /* ignore */ }
}

export async function loadStudy(): Promise<StudyState> {
  try { return { ...emptyStudy(), ...(JSON.parse((await kv.getItem(STUDY)) ?? "{}") as Partial<StudyState>) }; } catch { return emptyStudy(); }
}
export async function saveStudy(s: StudyState): Promise<void> {
  try { await kv.setItem(STUDY, JSON.stringify(s)); } catch (e) { reportError("brain", e); /* best effort */ }
}

/** Before asking an AI: answer from what Diablo already knows, when it is sure. Returns the answer or null. */
export async function brainAnswer(question: string): Promise<string | null> {
  try {
    if (!(await brainOn())) return null;
    if (skipUntil > Date.now()) { skipUntil = 0; return null; } // "check that": ask again from scratch
    const facts = await loadFacts();
    const r = recall(facts, question);
    if (!sureEnough(r)) return null;
    lastServed = { id: r.fact.id, at: Date.now() };
    lastQuestion = { q: question, at: Date.now() };
    await saveFacts(used(facts, r.fact.id));
    const note = noteFor(r.confidence);
    return note ? `${r.fact.a}\n\n${note}` : r.fact.a;
  } catch { return null; }
}

/** After an AI answered a general question with no actions: remember it (tentatively). */
export async function brainLearn(question: string, answer: string, source: string): Promise<void> {
  try {
    if (!(await brainOn())) return;
    const facts = await loadFacts();
    const next = learn(facts, question, answer, source);
    if (next !== facts) await saveFacts(next);
  } catch { /* learning must never break a turn */ }
}

const GOOD = /^(?:thanks|thank you|thx|great|perfect|nice|good|correct|that'?s (?:right|correct|good|great)|exactly|well done)\b/i;
const BAD = /^(?:no\b|wrong|incorrect|that'?s (?:wrong|not right|incorrect|false)|not (?:right|correct|true)|you'?re wrong|that is (?:wrong|not right))/i;

/** The user's next words tell Diablo how its own answer did. Only counts within ten minutes of the answer. */
export async function brainFeedback(text: string): Promise<void> {
  try {
    if (!lastServed || Date.now() - lastServed.at > 10 * 60_000) return;
    const t = String(text ?? "").trim();
    if (t.length > 60) return;
    const good = GOOD.test(t);
    if (!good && !BAD.test(t)) return;
    await saveFacts(feedback(await loadFacts(), lastServed.id, good));
    if (!good) lastServed = null;
  } catch { /* ignore */ }
}

export async function brainStats(): Promise<{ total: number; confirmed: number; tentative: number; disputed: number }> {
  return stats(await loadFacts());
}

export async function forgetBrain(): Promise<void> {
  cache = [];
  lastServed = null;
  try { await kv.removeItem?.(FACTS); } catch (e) { reportError("brain", e); /* ignore */ }
  try { await kv.setItem(FACTS, "[]"); } catch (e) { reportError("brain", e); /* ignore */ }
}

export async function mergeIncoming(incoming: unknown[]): Promise<number> {
  const facts = await loadFacts();
  const m = mergeFacts(facts, incoming as Fact[]);
  if (m.added || m.changed) { cache = prune(m.facts); try { await kv.setItem(FACTS, JSON.stringify(cache)); } catch (e) { reportError("brain", e); /* ignore */ } }
  return m.added + m.changed;
}

export const outgoing = async (limit = 80): Promise<Fact[]> => shareable(await loadFacts(), 0, limit);
export { isGeneral };

/** "Check that": the question Diablo just answered from memory, so it can be asked again with no memory. Null when there is none. */
export function takeCheckable(): string | null {
  if (!lastQuestion || Date.now() - lastQuestion.at > 10 * 60_000) return null;
  const q = lastQuestion.q;
  lastQuestion = null;
  skipUntil = Date.now() + 60_000;
  return q;
}
