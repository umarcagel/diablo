/**
 * Skill ideas from habits: when you ask Diablo for the same thing around the same time on several days, it offers
 * (once, and only when you are not in the middle of something) to turn it into a skill with a short name you can say.
 * It always asks first. "No" means that idea is never offered again. Nothing risky is ever offered, and ideas stay on the
 * phone (a skill made this way is marked from "habit" and is not shared with other Diablos). Pure logic.
 */
import { clock, isYes, type Habit } from "./brain/habits";
import { isPrivate } from "./brain/private";
import { riskOf, skillKey, trial, type Skill } from "./taught-skills";
import { doKnown } from "./wide-share";

export const IDEA_MIN_DAYS = 5;
export const IDEA_FROM = "habit";

const STOP = new Set(["the", "a", "an", "my", "me", "please", "what", "whats", "is", "are", "can", "you", "tell", "show", "give", "to", "for", "of", "and", "now", "today", "i", "do", "how", "much", "many"]);

/** A short name for the habit: its first two or three meaningful words ("weather", "check battery"). */
export function nameFor(phrase: string): string {
  const w = phrase.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((x) => x && !STOP.has(x));
  return w.slice(0, 2).join(" ");
}

export type Idea = { name: string; say: string; ex: string; minute: number; days: number; text: string };

export const isNo = (text: string): boolean => /^(?:no|nope|nah|not now|no thanks|no thank you|don'?t|never)[.! ]*$/i.test(String(text ?? "").trim());

/**
 * The best idea right now, or null. A habit qualifies when it was asked on IDEA_MIN_DAYS different days, Diablo already
 * understands it by itself, it is free of risk, it is not private, and no skill (or earlier "no") already covers it.
 */
export function pickIdea(list: readonly Habit[], skills: readonly Skill[], declined: readonly string[]): Idea | null {
  const covered = new Set(skills.flatMap((s) => [...s.say.map((p) => p.toLowerCase()), ...JSON.stringify(s.steps).toLowerCase().split('"')]));
  for (const h of list) {
    if (h.days < IDEA_MIN_DAYS) continue;
    const ex = h.ex.trim();
    if (declined.includes(h.t) || isPrivate(ex) || !doKnown(ex)) continue;
    const name = nameFor(ex);
    if (name.length < 3) continue;
    if (covered.has(ex.toLowerCase()) || covered.has(name) || skills.some((s) => skillKey(s.name) === skillKey(name))) continue;
    const probe = { steps: [{ do: ex }] };
    if (riskOf(probe) === "ask" || trial(probe)) continue;
    return { name, say: name, ex, minute: h.minute, days: h.days, text: `Around ${clock(h.minute)} you often ask “${ex}” (${h.days} days lately). Want me to make it a skill, so you can just say “${name}”? Say yes or no.` };
  }
  return null;
}

/** The skill to save when you said yes. It does exactly what you used to type. */
export function skillFromIdea(i: Idea, now = Date.now()): Skill {
  return { id: skillKey(i.name), name: i.name, say: [i.say], steps: [{ do: i.ex }], made: "diablo", from: IDEA_FROM, for: "habit", at: now, allowed: true };
}

export { isYes };
