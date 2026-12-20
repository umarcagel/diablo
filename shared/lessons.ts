/** Lessons: what Diablo got wrong and what was right, learned from the person's corrections. Pure logic, unit tested. */
export type Lesson = { id: string; at: number; said: string; wrong: string; right: string; n: number };
export const MAX_LESSONS = 40;

export const parseLessons = (raw: string | null | undefined): Lesson[] => {
  try { const v = JSON.parse(String(raw ?? "[]")) as unknown; return Array.isArray(v) ? v.filter((x): x is Lesson => !!x && typeof (x as Lesson).id === "string" && typeof (x as Lesson).right === "string") : []; } catch { return []; }
};

export function addLesson(list: Lesson[], l: Omit<Lesson, "n">): Lesson[] {
  const same = list.find((x) => x.said.toLowerCase() === l.said.toLowerCase() && x.right === l.right);
  if (same) return [{ ...same, at: l.at, n: same.n + 1 }, ...list.filter((x) => x !== same)];
  return [{ ...l, n: 1 }, ...list].slice(0, MAX_LESSONS);
}
export const dropLesson = (list: Lesson[], id: string): Lesson[] => list.filter((x) => x.id !== id);

/** Short lines for the AI's context so it avoids repeating the mistake. */
export function lessonLines(list: Lesson[], n = 4): string[] {
  const out = list.slice(0, n).map((l) => `[lesson] After "${l.said.slice(0, 80)}" the user corrected ${l.wrong} to ${l.right}: when they change their mind straight away, the later version is what they want.`);
  return out;
}
