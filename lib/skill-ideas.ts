/** Skill ideas from habits on the phone: offers one at most once a day, asks first, remembers every "no" for good. */
import { habits, type HabitEvent } from "../shared/brain/habits";
import { isNo, isYes, pickIdea, skillFromIdea, type Idea } from "../shared/skill-ideas";
import { logActivity } from "./activity";
import { brainOn } from "./brain";
import { loadSkills, saveSkills } from "./taught-skills";
import { kv } from "./storage";

const EVENTS = "diablo.habits.events.v1";
const DECLINED = "diablo.skillideas.declined.v1";
const OFFERED = "diablo.skillideas.last.v1";
let pending: { idea: Idea; t: string; at: number } | null = null;

const load = async <T,>(key: string, fallback: T): Promise<T> => { try { const raw = await kv.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; } };

/** A skill idea to say now (at most one a day), or null. */
export async function skillIdea(): Promise<string | null> {
  try {
    if (!(await brainOn())) return null;
    const today = new Date().toISOString().slice(0, 10);
    if ((await kv.getItem(OFFERED)) === today) return null;
    const events = await load<HabitEvent[]>(EVENTS, []);
    const list = habits(events);
    const idea = pickIdea(list, await loadSkills(), await load<string[]>(DECLINED, []));
    if (!idea) return null;
    const h = list.find((x) => x.ex === idea.ex);
    pending = { idea, t: h?.t ?? idea.ex, at: Date.now() };
    await kv.setItem(OFFERED, today);
    return idea.text;
  } catch { return null; }
}

/** Handles "yes" / "no" to an offered idea. Returns the reply, or null when the text is not an answer to it. */
export async function answerSkillIdea(text: string): Promise<string | null> {
  if (!pending || Date.now() - pending.at > 30 * 60_000) { pending = null; return null; }
  const { idea, t } = pending;
  if (isNo(text)) {
    pending = null;
    const d = await load<string[]>(DECLINED, []);
    await kv.setItem(DECLINED, JSON.stringify([...new Set([...d, t])]));
    void logActivity({ tool: "skill", cat: "other", summary: `Skill idea “${idea.name}” declined (never offered again)` });
    return "Okay, I will not suggest that one again.";
  }
  if (!isYes(text)) return null;
  pending = null;
  const list = await loadSkills();
  if (list.some((s) => s.id === skillFromIdea(idea).id)) return `I already have a skill called “${idea.name}”.`;
  await saveSkills([...list, skillFromIdea(idea)]);
  void logActivity({ tool: "skill", cat: "other", summary: `Made the skill “${idea.name}” from your habit` });
  return `Done. Just say “${idea.name}” and I will do what you usually ask (“${idea.ex}”). Say “delete ${idea.name}” if you change your mind.`;
}
