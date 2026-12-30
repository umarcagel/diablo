import { score, tokenSet } from "./relevance";

/** Lessons: what Diablo got wrong and what was right, learned from the person's corrections. Pure logic, unit tested. */
export type Lesson = { id: string; at: number; said: string; wrong: string; right: string; n: number };

export const parseLessons = (raw: string | null | undefined): Lesson[] => {
  try { const v = JSON.parse(String(raw ?? "[]")) as unknown; return Array.isArray(v) ? v.filter((x): x is Lesson => !!x && typeof (x as Lesson).id === "string" && typeof (x as Lesson).right === "string") : []; } catch { return []; }
};

export function addLesson(list: Lesson[], l: Omit<Lesson, "n">): Lesson[] {
  const same = list.find((x) => x.said.toLowerCase() === l.said.toLowerCase() && x.right === l.right);
  if (same) return [{ ...same, at: l.at, n: same.n + 1 }, ...list.filter((x) => x !== same)];
  return [{ ...l, n: 1 }, ...list]; // lessons are part of the brain: none is ever dropped to make room
}
export const dropLesson = (list: Lesson[], id: string): Lesson[] => list.filter((x) => x.id !== id);

const ALARMISH = /\b(alarm|remind|reminder|wake|timer|snooze|set (a|an|the)|at \d)/i;

/** The lessons that fit this request best, strongest first. Nothing is thrown away: this only chooses what to send. */
export function rankLessons(list: Lesson[], text: string, n = 4): Lesson[] {
  const q = tokenSet(text);
  const scored = list
    .map((l, i) => {
      const overlap = score(q, [{ text: l.said, weight: 3 }, { text: `${l.wrong} ${l.right}`, weight: 1 }]);
      return { l, i, s: overlap > 0 ? overlap + Math.min(l.n, 5) : 0 };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.l.at - a.l.at || a.i - b.i)
    .slice(0, n)
    .map((x) => x.l);
  if (scored.length || !ALARMISH.test(text)) return scored;
  return [...list].sort((a, b) => b.at - a.at).slice(0, Math.min(2, n)); // an alarm request with no close match still hears the latest corrections
}

/** Short lines for the AI's context so it avoids repeating the mistake. A lesson said only once is marked as a weaker hint. */
export function lessonLines(list: Lesson[], text: string, n = 4): string[] {
  return rankLessons(list, text, n).map((l) => {
    const how = l.n >= 2 ? `corrected ${l.n} times` : "corrected once, so a weaker hint";
    return `[lesson] After "${l.said.slice(0, 80)}" the user corrected ${l.wrong} to ${l.right} (${how}): when they change their mind straight away, the later version is what they want.`;
  });
}
